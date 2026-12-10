import {readFile,writeFile,mkdir,rename,readdir,stat} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {runAgent as actualAgent} from './autorag.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const lab=resolve(process.env.AUTORAG_LAB_PATH||resolve(root,'../playground/autorag'));
const hash=value=>createHash('sha256').update(value).digest('hex');
const safeClone=value=>structuredClone(value);
const error=(code,message)=>Object.assign(new Error(message),{code});
const roots=['data/historical/search/workflowy-daily','data/historical/search/notion-daily','data/notion-monthly/search','data/daylines/documents/daily','results/year-recap-2026/events.json','results/people-2026/consolidated.json','results/life-curve-2026/points.json'];

/** Metadata fingerprint changes on source additions, edits or deletions. No source text leaves this function. */
export async function getSourceVersion(){
 const entries=[];
 async function visit(relative){
  const file=resolve(lab,relative);
  try{const info=await stat(file);if(info.isDirectory()){
   const children=await readdir(file,{withFileTypes:true});
   for(const child of children.sort((a,b)=>a.name.localeCompare(b.name)))if(!child.isSymbolicLink())await visit(join(relative,child.name));
  }else if(info.isFile())entries.push([relative,info.size,info.mtimeMs]);
  }catch(e){if(e.code==='ENOENT')entries.push([relative,'missing']);else throw e;}
 }
 await Promise.all(roots.map(visit));
 return hash(JSON.stringify(entries.sort((a,b)=>a[0].localeCompare(b[0]))));
}
function context(options){
 return {message:String(options.message||'').normalize('NFC').trim(),history:(options.history||[]).map(h=>({role:h.role,content:String(h.content||'').normalize('NFC')})),year:options.year==null?null:Number(options.year),mode:options.mode||'conversation',recapSection:options.recapSection||null,model:options.model||process.env.QWEN_MODEL||'qwen3.7-plus',sources:options.sources?[...new Set(options.sources)].sort():null};
}
function sanitizedError(e){
 const known={AUTORAG_TIMEOUT:'기록 확인 시간이 길어졌어요. 잠시 후 다시 확인해주세요.',AUTORAG_SOURCE_OUT_OF_SCOPE:'선택한 기록 범위에서 근거를 확인하지 못했어요.',AUTORAG_PROVIDER_UNREACHABLE:'기록 검색 서버 연결을 확인하지 못했어요.',AUTORAG_AUTH_MISSING:'기록 검색 인증 설정을 확인해주세요.'};
 return {code:Object.hasOwn(known,e?.code)?e.code:'AUTORAG_FAILED',message:known[e?.code]||'기록을 확인하지 못했어요. 다시 시도해주세요.'};
}

/** All pending work is independent of any one HTTP request. One Agent at a time per server. */
export function createMemoryCache({runAgent=actualAgent,cacheDir=join(root,'.data/memory-cache'),getVersion=getSourceVersion,ttlMs=24*60*60*1000,maxQueued=4,timeoutMs=180000,now=Date.now}={}){
 const jobs=new Map(),pending=new Map(),ready=new Map(),queue=[];
 let running=false,gate=Promise.resolve();
 const serialized=fn=>{const p=gate.then(fn);gate=p.catch(()=>{});return p;};
 const valid=r=>r?.format===1&&typeof r.createdAt==='number'&&now()-r.createdAt>=0&&now()-r.createdAt<ttlMs&&typeof r.evidence?.answer==='string'&&Array.isArray(r.evidence?.citations);
 function trim(){for(const [id,j] of jobs)if(j.status!=='pending'&&now()-j.finishedAt>ttlMs)jobs.delete(id);while(ready.size>100)ready.delete(ready.keys().next().value);}
 function pump(){
  if(running||!queue.length)return;
  running=true;const job=queue.shift();job.startedAt=now();
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);timer.unref?.();
  (async()=>{
   try{
    const evidence=await runAgent({...job.options,signal:controller.signal,onEvent:event=>{if(event?.type==='trace'){job.trace.push({type:'trace',stage:String(event.stage||'autorag'),message:String(event.message||'')});if(job.trace.length>30)job.trace.shift();}}});
    if(controller.signal.aborted)throw error('AUTORAG_TIMEOUT','timeout');
    if(typeof evidence?.answer!=='string'||!Array.isArray(evidence.citations))throw error('AUTORAG_FAILED','invalid evidence');
    const record={format:1,createdAt:now(),evidence};
    ready.set(job.key,record);
    // A persistence failure must not discard an otherwise verified Agent result.
    try{await mkdir(cacheDir,{recursive:true,mode:0o700});const dest=join(cacheDir,job.key+'.json'),temp=dest+'.'+randomUUID();await writeFile(temp,JSON.stringify(record),{mode:0o600});await rename(temp,dest);}catch{}
    job.status='ready';job.evidence=evidence;
   }catch(e){job.status='error';job.error=sanitizedError(controller.signal.aborted?{code:'AUTORAG_TIMEOUT'}:e);}
   finally{clearTimeout(timer);job.finishedAt=now();delete job.options;pending.delete(job.key);running=false;trim();pump();}
  })();
 }
 async function lookup(options={}, {fresh=false}={}){
  const optionsCopy=context(options);
  if(!optionsCopy.message)throw error('INVALID_MESSAGE','질문을 입력해주세요.');
  const version=await getVersion();
  const key=hash(JSON.stringify({format:1,version,...optionsCopy,...(fresh?{fresh:randomUUID()}:{})}));
  return serialized(async()=>{
   trim();const memory=ready.get(key);
   if(valid(memory))return {status:'ready',evidence:safeClone(memory.evidence),cacheHit:true};
   if(pending.has(key))return {status:'pending',jobId:pending.get(key)};
   try{const disk=JSON.parse(await readFile(join(cacheDir,key+'.json'),'utf8'));if(valid(disk)){ready.set(key,disk);return {status:'ready',evidence:safeClone(disk.evidence),cacheHit:true};}}catch{}
   if(running&&queue.length>=maxQueued)throw error('AUTORAG_BUSY','다른 기록을 확인 중이에요. 잠시 후 다시 질문해주세요.');
   const job={id:randomUUID(),key,options:optionsCopy,status:'pending',createdAt:now(),trace:[]};jobs.set(job.id,job);pending.set(key,job.id);queue.push(job);pump();return {status:'pending',jobId:job.id};
  });
 }
 function getJob(jobId){
  const job=jobs.get(jobId);
  if(!job)return {status:'error',error:{code:'JOB_NOT_FOUND',message:'이 기록 확인 작업을 찾지 못했어요. 다시 질문해주세요.'}};
  if(job.status==='pending')return {status:'pending',jobId,queued:queue.includes(job),stage:queue.includes(job)?'다른 요청이 끝나기를 기다리고 있습니다.':job.trace.at(-1)?.message||'Agent 검색을 준비하고 있습니다.',elapsedSeconds:Math.floor((now()-job.createdAt)/1000),trace:safeClone(job.trace)};
  if(job.status==='ready')return {status:'ready',evidence:safeClone(job.evidence),cacheHit:false,trace:safeClone(job.trace)};
  return {status:'error',error:{...job.error}};
 }
 return {lookup,getJob};
}
export const memoryCache=createMemoryCache();
