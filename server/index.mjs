import http from 'node:http';
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {models,composeReply as generateReply} from './qwen.mjs';
import {createReplyCache} from './reply-cache.mjs';
import {createResilientReply} from './resilient-reply.mjs';
import {getAgentStatus,warmAgent,closeAgent} from './autorag.mjs';
import {getTtsStatus} from './tts.mjs';
import {getRecap} from './recap.mjs';
import {getSources,connectSources} from './sources.mjs';
import {memoryCache} from './memory-cache.mjs';
import {snapshotSection,makeSnapshotEvidence,buildAllSnapshotEvidence,isAnnualReview} from './conversation.mjs';
import {getTopicSnapshot} from './topic-snapshot.mjs';
import {queryRecords,lookupTaggedRecords,getLabeledRecap} from './records-index.mjs';
import {annualReviewer} from './annual-review.mjs';
import {getLabelConfig,saveLabelConfig,startLabelJob,getLabelJob,cancelLabelJob} from './label-jobs.mjs';
import {resolveYear} from '../public/routing.js';
import {buildThanks} from './thanks.mjs';
import {getGoalEvidence} from './goal-evidence.mjs';
import {getPreparedMemory} from './prepared-memories.mjs';
import {withEvidenceThemes} from './evidence-themes.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
for(const name of ['qwen','sume']) { const p=path.join(os.homedir(),'.config/autorag-hackathon',name+'.env'); if(existsSync(p))process.loadEnvFile(p); }
const publicDir=path.join(root,'public');
const active = new Set();
const speechCache = new Map();
const retrievalReplies=new Map();
export function registerAnnualTurn(options,review){const id='annual-turn-'+randomUUID();retrievalReplies.set(id,{options:structuredClone(options),annualJobId:review.jobId});while(retrievalReplies.size>100)retrievalReplies.delete(retrievalReplies.keys().next().value);return id;}
export const getRetrievalTurn=id=>retrievalReplies.get(id);
const composeGrounded=options=>generateReply({...options,evidence:withEvidenceThemes(options.evidence)});
const composeReply=createResilientReply({compose:createReplyCache({compose:composeGrounded}),timeoutMs:40000,allowEvidenceFallback:false});
const composeLiveReply=createResilientReply({compose:composeGrounded,timeoutMs:40000,allowEvidenceFallback:false});
async function speech(text,signal){
 signal?.throwIfAborted();
 const status=getTtsStatus();const key=createHash('sha256').update(JSON.stringify({text,model:status.model,voice:status.voice})).digest('hex');
 if(speechCache.has(key))return speechCache.get(key);
 const dir=path.join(root,'.data/speech-cache'),file=path.join(dir,key+'.json');
 let result;
 try{const saved=JSON.parse(await readFile(file,'utf8'));if(saved.contentType==='audio/wav'&&saved.provider==='qwen'&&typeof saved.audio==='string')result={...saved,audio:Buffer.from(saved.audio,'base64')};}catch{}
 if(!result){const {synthesize}=await import('./tts.mjs');result=await synthesize({text,signal});try{await mkdir(dir,{recursive:true,mode:0o700});const tmp=file+'.tmp';await writeFile(tmp,JSON.stringify({...result,audio:result.audio.toString('base64')}),{mode:0o600});await rename(tmp,file);}catch{}}
 signal?.throwIfAborted();if(speechCache.size>=12)speechCache.delete(speechCache.keys().next().value);speechCache.set(key,result);return result;
}
process.env.AVATAR_PHOTO_RECEIPT ||= path.resolve(root,'../prototypes/twin/avatar/private/photo-upload.json');
process.env.AVATAR_STATE_DIR ||= path.join(root,'.data/avatar');

const VALID_SECTIONS = new Set(['overview','family','people','events','curve','gratitude']);


const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};

async function body(req){let text='';for await(const b of req){text+=b;if(Buffer.byteLength(text)>64000)throw Object.assign(new Error('요청이 너무 큽니다.'),{status:413});}try{return JSON.parse(text);}catch{throw Object.assign(new Error('JSON 요청이 필요합니다.'),{status:400});}}

export function validateChat(b){
  if(typeof b.message!=='string'||!b.message.trim()||b.message.length>4000)throw new Error('질문은 1~4000자로 입력해주세요.');
  if(b.history!==undefined&&(!Array.isArray(b.history)||b.history.length>30||b.history.some(x=>!['user','assistant'].includes(x.role)||typeof x.content!=='string'||x.content.length>6000)))throw new Error('대화 기록 형식이 올바르지 않습니다.');
  if(b.mode&&!['conversation','review','keywords','goals'].includes(b.mode))throw new Error('지원하지 않는 대화 모드입니다.');
  if(b.year!=null&&(!Number.isInteger(Number(b.year))||Number(b.year)<2015||Number(b.year)>2026))throw new Error('연도는 2015~2026 사이여야 합니다.');
  if(b.goals!==undefined&&(!Array.isArray(b.goals)||b.goals.length>8||b.goals.some(g=>typeof g!=='string'||g.length>300)))throw new Error('목표 정보 형식이 올바르지 않습니다.');
  if(b.liveSearch!==undefined&&typeof b.liveSearch!=='boolean')throw new Error('검색 요청 형식이 올바르지 않습니다.');
  if(b.recapSection!=null&&!['overview','family','people','events','life'].includes(b.recapSection))throw new Error('지원하지 않는 회고 주제입니다.');
  if(b.section!=null&&!VALID_SECTIONS.has(b.section))throw new Error('지원하지 않는 섹션입니다.');
  if(!models.some(x=>x.id===(b.model||process.env.QWEN_MODEL||'qwen3.7-plus')))throw new Error('지원하지 않는 모델입니다.');
  return {...b,message:b.message.trim(),year:resolveYear(b.message,{year:b.year===undefined?2026:b.year,currentYear:2026}),model:b.model||process.env.QWEN_MODEL||'qwen3.7-plus'};
}

export function recordFilters(params){
 const raw=params.get('year');const year=raw==='all'?null:raw===null?2026:Number(raw);
 if(year!==null&&(!Number.isInteger(year)||year<2015||year>2026))throw Error('연도는 2015~2026 또는 전체를 선택해주세요.');
 const offset=Number(params.get('offset')||0),limit=Number(params.get('limit')||50);
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>100)throw Error('조회 범위가 올바르지 않습니다.');
 const filters={year,offset,limit};for(const name of ['source','category','person','label','recordType','q']){const value=params.get(name)||'';if(value.length>300)throw Error('검색어가 너무 깁니다.');filters[name]=value;}return filters;
}

export const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  const actualPort=server.address()?.port||port;const origin=req.headers.origin;if(origin&&!['http://127.0.0.1:'+actualPort,'http://localhost:'+actualPort].includes(origin))return json(res,403,{error:'허용되지 않는 요청입니다.'});
  const url=new URL(req.url,'http://localhost');
  try{
    if(req.method==='GET'&&url.pathname==='/api/avatar-idle.mp4'){
      const expression=['smile','serious','talking','applause'].includes(url.searchParams.get('expression'))?url.searchParams.get('expression'):'idle';
      const selected=path.join(root,'.data/avatar',expression+'.mp4');
      const available=existsSync(selected);
      const bytes=await readFile(available?selected:path.join(root,'.data/avatar/idle.mp4'));
      const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':available?'private, max-age=3600':'no-store'};
      if(req.headers.range){
        const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        if(!range||(!range[1]&&!range[2])){res.writeHead(416,{'Content-Range':`bytes */${bytes.length}`});return res.end();}
        const start=range[1]?Number(range[1]):Math.max(0,bytes.length-Number(range[2]));
        const end=range[1]&&range[2]?Math.min(Number(range[2]),bytes.length-1):bytes.length-1;
        if(start>end||start>=bytes.length){res.writeHead(416,{'Content-Range':`bytes */${bytes.length}`});return res.end();}
        res.writeHead(206,{...headers,'Content-Range':`bytes ${start}-${end}/${bytes.length}`,'Content-Length':end-start+1});return res.end(bytes.subarray(start,end+1));
      }
      res.writeHead(200,{...headers,'Content-Length':bytes.length});return res.end(bytes);
    }
    if(req.method==='GET'&&url.pathname==='/api/status'){const tts=getTtsStatus();return json(res,200,{agent:await getAgentStatus(),qwen:{configured:!!(process.env.QWEN_API_KEY&&process.env.QWEN_BASE_URL),ttsConfigured:tts.configured},tts,models,year:2026});}
    if(url.pathname==='/api/labels'||url.pathname==='/api/indexing'||url.pathname==='/api/indexing/cancel'){
      try{
        if(url.pathname==='/api/labels'&&req.method==='GET')return json(res,200,await getLabelConfig());
        if(url.pathname==='/api/labels'&&req.method==='PUT')return json(res,200,await saveLabelConfig(await body(req)));
        if(url.pathname==='/api/indexing'&&req.method==='GET')return json(res,200,await getLabelJob());
        if(url.pathname==='/api/indexing'&&req.method==='POST'){const b=await body(req);const year=b.year===undefined?2026:b.year;if(year!==null&&(!Number.isInteger(year)||year<2015||year>2026))return json(res,400,{error:'유효한 연도를 선택해주세요.'});return json(res,202,await startLabelJob({year}));}
        if(url.pathname==='/api/indexing/cancel'&&req.method==='POST')return json(res,200,await cancelLabelJob());
        return json(res,405,{error:'지원하지 않는 요청입니다.'});
      }catch(e){return json(res,e.status||e.statusCode||(e.code==='LABEL_JOB_BUSY'?409:400),{error:e.message||'라벨 작업을 처리하지 못했어요.',code:e.code});}
    }
    if(req.method==='GET'&&url.pathname==='/api/records'){let filters;try{filters=recordFilters(url.searchParams);}catch(e){return json(res,400,{error:e.message});}return json(res,200,await queryRecords(filters));}
    if(req.method==='GET'&&url.pathname==='/api/goals'){const year=Number(url.searchParams.get('year')||2026);if(!Number.isInteger(year)||year<2015||year>2026)return json(res,400,{error:'유효한 연도를 선택해주세요.'});return json(res,200,await getGoalEvidence({year}));}
    if(req.method==='GET'&&url.pathname==='/api/sources')return json(res,200,getSources());
    if(req.method==='POST'&&url.pathname==='/api/connect'){try{return json(res,200,connectSources((await body(req)).sources));}catch(e){return json(res,400,{error:e.message});}}
    if(req.method==='GET'&&url.pathname==='/api/recap'){const section=url.searchParams.get('section')||'overview';if(!['overview','family','people','events','life'].includes(section))return json(res,400,{error:'지원하지 않는 회고 주제입니다.'});return json(res,200,await getRecap(section));}
    if(req.method==='POST'&&url.pathname==='/api/thanks'){
      const b=await body(req);const people=await getRecap('people');const person=people.items.find(p=>p.id===b.personId);
      if(!person)return json(res,400,{error:'기록에서 확인한 사람을 선택해주세요.'});
      const controller=new AbortController();active.add(controller);const timer=setTimeout(()=>controller.abort(),60000);res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      try{return json(res,200,await buildThanks({person,channel:b.channel==='email'?'email':'message',instruction:b.instruction,signal:controller.signal}));}finally{clearTimeout(timer);active.delete(controller);}
    }
    if(url.pathname==='/api/avatar-video'||url.pathname==='/api/avatar-video/cancel'){
      const {generateAvatarVideo,getAvatarVideo,cancelAvatarVideo}=await import('./avatar-video.mjs');
      const controller=new AbortController();active.add(controller);const timer=setTimeout(()=>controller.abort(),120000);res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      try{
        if(req.method==='GET'&&url.pathname==='/api/avatar-video')return json(res,200,await getAvatarVideo({turnId:url.searchParams.get('turnId'),signal:controller.signal}));
        if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
        const b=await body(req);
        if(url.pathname.endsWith('/cancel'))return json(res,200,await cancelAvatarVideo({turnId:b.turnId,signal:controller.signal}));
        if(b.userRequested!==true||typeof b.text!=='string'||!b.text.trim()||[...b.text].length>600||!Number.isFinite(b.maxUsd)||b.maxUsd<=0||b.maxUsd>2||!/^[A-Za-z0-9_-]{1,100}$/.test(b.turnId||''))return json(res,400,{error:'영상은 600자 이하 답변과 명시적 요청, 최대 $2 예산이 필요해요.'});
        const audio=await speech(b.text,controller.signal);
        return json(res,200,await generateAvatarVideo({turnId:b.turnId,audio:audio.audio,contentType:audio.contentType,durationSeconds:2,userRequested:true,maxUsd:b.maxUsd,signal:controller.signal}));
      }finally{clearTimeout(timer);active.delete(controller);}
    }
    if(req.method==='POST'&&url.pathname==='/api/transcribe'){
      const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>6*1024*1024)return json(res,413,{error:'녹음은 6MiB 이내여야 해요.'});chunks.push(chunk);}
      const controller=new AbortController();active.add(controller);const timer=setTimeout(()=>controller.abort(),90000);res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      try{const {transcribe}=await import('./voice.mjs');return json(res,200,await transcribe({audio:Buffer.concat(chunks),contentType:req.headers['content-type'],signal:controller.signal}));}finally{clearTimeout(timer);active.delete(controller);}
    }
    if(req.method==='GET'&&url.pathname==='/api/archive'){
      return json(res,200,await getRecap('overview'));
    }
    if(req.method==='POST'&&url.pathname==='/api/sync')return json(res,410,{error:'기존 인덱스 연결은 /api/connect를 사용해주세요. 새 수집은 이 데모에서 실행하지 않습니다.'});
    if(req.method==='POST'&&url.pathname==='/api/gratitude/draft')return json(res,410,{error:'감사 초안은 /api/thanks를 사용해주세요.'});
    if(req.method==='GET'&&url.pathname==='/api/retrieval'){
      const id=url.searchParams.get('jobId');const turn=retrievalReplies.get(id);const isAnnual=!!turn?.annualJobId;const job=isAnnual?annualReviewer.getJob(turn.annualJobId):memoryCache.getJob(id);
      if(!job||!turn)return json(res,404,{status:'error',error:{message:'이 대화의 기록 검색을 다시 시작해주세요.'}});
      if(job.status!=='ready')return json(res,200,job.status==='error'?{status:'error',error:job.error}:{status:'pending',trace:job.trace||[],queued:job.queued,stage:job.stage,elapsedSeconds:job.elapsedSeconds,processed:job.processed,total:job.total,batch:job.batch,batches:job.batches});
      if(!turn.promise)turn.promise=(turn.options.liveSearch?composeLiveReply:composeReply)({...turn.options,evidence:job.evidence,signal:AbortSignal.timeout(45000)}).then(reply=>({status:'ready',...reply,citations:job.evidence.citations||[],evidenceMode:isAnnual?'annual-review':'agent-live',reviewedRecords:job.evidence.annualReview?.processedRecords,trace:job.trace||[]})).catch(()=>({status:'error',error:{message:'기록은 찾았지만 답변을 만들지 못했어. 다시 물어봐줄래?'}}));
      return json(res,200,await turn.promise);
    }
    if(req.method==='POST'&&url.pathname==='/api/chat'){
      let b;try{b=validateChat(await body(req));}catch(e){return json(res,400,{error:e.message});}
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store'});
      const controller=new AbortController();active.add(controller);const timer=setTimeout(()=>controller.abort(),45000);res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      const emit=x=>{if(!res.destroyed)res.write(JSON.stringify(x)+'\n');};
      try{
        const annual=isAnnualReview(b)||(!b.liveSearch&&b.mode==='goals'&&b.year===2026);
        if(annual){
          const recap=await getLabeledRecap(await getRecap('events'),b);
          const all=buildAllSnapshotEvidence(recap,b);
          if(all.curatedRecap.items.length>100){
            const review=await annualReviewer.lookup(b,all);
            if(review.status==='pending'){const turnId=registerAnnualTurn(b,review);emit({type:'pending',jobId:turnId,message:review.message,total:review.total,processed:review.processed,reviewKind:'annual'});return;}
            const reply=await composeReply({...b,evidence:review.evidence,signal:controller.signal,onEvent:emit});emit({type:'answer',...reply,citations:review.evidence.citations,evidenceMode:'annual-review',reviewedRecords:review.evidence.annualReview.processedRecords,trace:review.trace});return;
          }
          const reply=await composeReply({...b,evidence:all,signal:controller.signal,onEvent:emit});emit({type:'answer',...reply,citations:all.citations,evidenceMode:'snapshot'});return;
        }
        const preparedTopic=b.liveSearch?null:await getTopicSnapshot(b);
        const cultural=preparedTopic&&['movies','books'].includes(preparedTopic.evidence.topic);
        const tagged=b.liveSearch||cultural?null:await lookupTaggedRecords(b);
        const topic=tagged||preparedTopic;
        if(topic){
          emit({type:'trace',stage:'local-index',message:tagged?`태깅된 기록 ${tagged.matchedCount}건에서 바로 찾았습니다.`:'구조화된 로컬 기록에서 조회했습니다.'});
          let reply;try{reply=await composeReply({...b,evidence:topic.evidence,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),onEvent:emit});}catch(error){if(controller.signal.aborted)throw error;reply={answer:topic.answer,model:null};}
          emit({type:'answer',...reply,speechText:reply.answer,keywords:[],citations:topic.evidence.citations||[],card:topic.card,evidenceMode:tagged?'tagged-index':'local-index',matchedCount:tagged?.matchedCount});return;
        }
        const prepared=b.liveSearch?null:await getPreparedMemory(b);
        if(prepared){
          emit({type:'trace',stage:'prepared',message:'미리 확인한 원문 기록으로 답변합니다.'});
          const reply=await composeReply({...b,evidence:prepared,signal:controller.signal,onEvent:emit});
          emit({type:'answer',...reply,citations:prepared.citations,evidenceMode:'prepared'});return;
        }
        const deep=/왜|이유|의미|원하는|진짜|고민|어떻게\s*살|반복|변화/.test(b.message);
        const section=b.liveSearch?null:(b.recapSection||(!deep?snapshotSection(b):null));
        let evidence,evidenceMode,card=null;
        if(section){
          evidence=makeSnapshotEvidence(await getRecap(section),b);evidenceMode='snapshot';card={type:section};
          emit({type:'trace',stage:'memory',message:'준비된 회고 기록으로 답변합니다.'});
        }else{
          if(b.liveSearch)emit({type:'trace',stage:'autorag-request',message:'AutoRAG Agent 원문 검색을 요청했습니다. 캐시를 사용하지 않습니다.'});
          const found=await memoryCache.lookup(b,{fresh:b.liveSearch===true});
          if(found.status==='pending'){
            if(!retrievalReplies.has(found.jobId))retrievalReplies.set(found.jobId,{options:b});
            while(retrievalReplies.size>100)retrievalReplies.delete(retrievalReplies.keys().next().value);
            emit({type:'pending',jobId:found.jobId,message:'잠깐만, 예전에 네가 뭐라고 했는지 살펴볼게.'});
            return;
          }
          evidence=found.evidence;evidenceMode='agent-cache';
          emit({type:'trace',stage:'memory',message:'AutoRAG Agent가 확인해 둔 기록을 사용합니다.'});
        }
        const reply=await composeReply({...b,evidence,section,signal:controller.signal,onEvent:emit});
        emit({type:'answer',...reply,citations:evidence.citations||[],card,evidenceMode,trace:[]});
      }
      catch(e){console.error('chat failure',e.code||e.name,e.cause?.code||'');emit({type:'error',code:e.code||'CHAT_FAILED',error:controller.signal.aborted?'대화 처리가 중단되었어요. 다시 시도해주세요.':(e.code?e.message:'대화 연결에 실패했어요. 서버 설정을 확인해주세요.')});}
      finally{clearTimeout(timer);active.delete(controller);res.end();}return;
    }
    if(req.method==='POST'&&url.pathname==='/api/tts/stream'){
      const b=await body(req);if(typeof b.text!=='string'||!b.text.trim()||[...b.text].length>600)return json(res,400,{error:'음성으로 읽을 문장을 확인해주세요.'});
      const controller=new AbortController();active.add(controller);const timer=setTimeout(()=>controller.abort(),90000);res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      try{const {synthesizeStream,getTtsStatus}=await import('./tts.mjs');if(!synthesizeStream)return json(res,501,{error:'스트리밍 음성이 준비되지 않았습니다.'});const {streamSpeechResponse}=await import('./tts-stream-route.mjs');await streamSpeechResponse({res,text:b.text,signal:controller.signal,synthesizeStream,status:getTtsStatus(),cacheDir:path.join(root,'.data/pcm-cache')});}finally{clearTimeout(timer);active.delete(controller);}return;
    }
    if(req.method==='POST'&&url.pathname==='/api/tts'){
      const b=await body(req);if(typeof b.text!=='string'||!b.text.trim()||b.text.length>600)return json(res,400,{error:'음성으로 읽을 문장을 확인해주세요.'});
      const controller=new AbortController();active.add(controller);const timer=setTimeout(()=>controller.abort(),120000);res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      try{const result=await speech(b.text,controller.signal);res.writeHead(200,{'Content-Type':result.contentType||'audio/mpeg','Cache-Control':'no-store','X-Voice-Provider':result.provider||'unknown'});res.end(result.audio);}finally{clearTimeout(timer);active.delete(controller);}return;
    }
    if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
    let file;if(url.pathname==='/api/avatar')file=path.resolve(root,'../prototypes/twin/avatar/private/user-photo-upright.jpg');else{const route=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname).replace(/^\//,'');file=path.resolve(publicDir,route);if(!file.startsWith(publicDir+path.sep))return json(res,403,{error:'Forbidden'});}
    const bytes=await readFile(file);res.writeHead(200,{'Content-Type':({'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.jpg':'image/jpeg','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
  }catch(e){if(!res.headersSent)json(res,e.code==='ENOENT'?404:(e.code==='TTS_INVALID_TEXT'||e.code?.startsWith('AVATAR_INVALID')||e.code==='AVATAR_BUDGET_EXCEEDED')?400:500,{error:(e.code?.startsWith('TTS_')||e.code?.startsWith('AVATAR_')||e.code?.startsWith('VOICE_'))?e.message:'요청을 처리하지 못했어요.',code:e.code||'SERVER_ERROR'});else res.end();}
});
const port=Number(process.env.PORT||8870);
if(process.argv[1]===fileURLToPath(import.meta.url))server.listen(port,'127.0.0.1',()=>{console.log(`myselves: http://127.0.0.1:${port}`);warmAgent().catch(()=>console.error('AutoRAG 초기화 실패: 다음 검색에서 재시도합니다.'));getTopicSnapshot({message:'영화 목록',year:2026}).catch(()=>{});queryRecords({year:2026,limit:1}).catch(()=>console.error('원본 기록 인덱스 준비 실패: 조회 시 재시도합니다.'));});

function shutdown(){for(const c of active)c.abort();closeAgent();server.close();setTimeout(()=>process.exit(0),2500).unref();}
if(process.argv[1]===fileURLToPath(import.meta.url)){process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);}
