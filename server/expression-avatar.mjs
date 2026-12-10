/** Pre-generate two reusable expression assets; never called per conversation turn. */
import {readFile,writeFile,mkdir,access,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile), model='seedance-2-fast';
const exists=async p=>{try{await access(p);return true;}catch{return false;}};
const save=async(p,v)=>writeFile(p,JSON.stringify(v,null,2),{mode:0o600});
const specs=[{id:'smile',expression:'a clearly visible gentle warm closed-mouth smile, softened cheeks and bright friendly eyes'},{id:'serious',expression:'a thoughtful focused listening expression, a relaxed but attentive brow and neutral closed lips, not angry or sad'}];
async function api(path,{body,key=process.env.SUME_API_KEY,idempotency,signal}={}){
 const response=await fetch('https://api.sume.com'+path,{method:body?'POST':'GET',redirect:'error',headers:{...(key?{Authorization:`Bearer ${key}`} : {}),...(body?{'Content-Type':'application/json'}:{}),...(idempotency?{'Idempotency-Key':idempotency}:{})},body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});
 const envelope=await response.json().catch(()=>null);
 if(!response.ok)throw Error(`Sume HTTP ${response.status}; generation is never automatically resubmitted.`);
 if(!envelope?.data)throw Error('Invalid Sume data envelope.');return envelope.data;
}
export async function prepareExpressions({submit=false,signal,onStatus=()=>{}}={}){
 const dir=resolve(process.env.IDLE_AVATAR_DIR||'.data/avatar');await mkdir(dir,{recursive:true,mode:0o700});
 const photo=JSON.parse(await readFile(process.env.AVATAR_PHOTO_RECEIPT,'utf8')).data?.public_url;
 if(!photo||new URL(photo).protocol!=='https:')throw Error('Existing uploaded photo receipt required.');
 const rows=[];
 for(const spec of specs){
  const body={model,image_url:photo,end_image_url:photo,duration:6,resolution:'480p',generate_audio:false,mode:'async',prompt:`Quiet seamless portrait loop of this exact person with ${spec.expression}. Natural blinking, subtle breathing, tiny head movement while facing the viewer. Lips remain gently closed throughout, absolutely no speaking, no lip sync, no teeth, no mouth opening. Keep the person's identity, clothing, background and original framing. Locked camera, constant lighting. Begin and end in the same relaxed closed-mouth pose as the reference image. Silent. No subtitles.`};
  const quoteFile=join(dir,`${spec.id}-estimate.json`);
  const quote=await exists(quoteFile)?JSON.parse(await readFile(quoteFile,'utf8')):await api('/v1/open/estimate',{body,signal});
  if(quote.currency!=='USD'||!Number.isFinite(Number(quote.usd))||Number(quote.usd)<=0)throw Error('No valid dollar estimate.');
  await save(quoteFile,quote);rows.push({...spec,body,estimatedUsd:Number(quote.usd)});
 }
 const total=rows.reduce((sum,r)=>sum+r.estimatedUsd,0);onStatus({phase:'estimate',model,resolution:'480p',durationEach:6,totalUsd:total});
 if(total>2)throw Error('Two expression clips exceed $2; nothing submitted.');
 if(!submit)return {generated:false,model,totalUsd:total};
 if(!process.env.SUME_API_KEY)throw Error('Sume key required.');
 // Both quotes are known before either paid request. Each request has one durable key.
 for(const row of rows){
  const path=join(dir,`${row.id}-receipt.json`);
  if(await exists(path)){row.receipt=JSON.parse(await readFile(path,'utf8'));continue;}
  const receipt={id:row.id,status:'submission_started',idempotency:randomUUID(),body:row.body,estimatedUsd:row.estimatedUsd};
  await writeFile(path,JSON.stringify(receipt,null,2),{flag:'wx',mode:0o600});
  const result=await api('/v1/video-router/generate',{body:row.body,idempotency:receipt.idempotency,signal});
  receipt.jobId=result.job?.id||result.request_id;
  if(!/^job_[A-Za-z0-9_-]+$/.test(receipt.jobId||''))throw Error('Submission response uncertain; reconcile existing receipt.');
  receipt.status=result.job?.status||'queued';await save(path,receipt);row.receipt=receipt;onStatus({id:row.id,status:receipt.status});
 }
 const results=await Promise.allSettled(rows.map(async row=>{
  const jobId=row.receipt.jobId;if(!/^job_[A-Za-z0-9_-]+$/.test(jobId||''))throw Error('Missing saved job ID; do not submit again.');
  const target=join(dir,`${row.id}.mp4`),verified=join(dir,`${row.id}-verification.json`);
  if(await exists(target)&&await exists(verified))return JSON.parse(await readFile(verified,'utf8'));
  let prior;
  for(let i=0;i<180;i++){
   signal?.throwIfAborted();let state;
   try{state=await api(`/v1/jobs/${jobId}/status`,{signal});}catch(e){if(signal?.aborted||i===179)throw e;await pause(10000,undefined,{signal});continue;}
   if(state.status!==prior){onStatus({id:row.id,status:state.status});prior=state.status;}
   if(state.status==='COMPLETED'&&state.result_ready){
    const result=await api(`/v1/jobs/${jobId}/result`,{signal});await save(join(dir,`${row.id}-result.json`),result);
    const url=result.result?.artifacts?.find(a=>a.type==='video')?.url;
    if(result.status!=='COMPLETED'||!url||new URL(url).protocol!=='https:')throw Error('Completed result has no video.');
    const source=join(dir,`${row.id}-source.mp4`);
    if(!await exists(source)){
     const response=await fetch(url,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(180000)]):AbortSignal.timeout(180000)});
     if(!response.ok)throw Error(`Download HTTP ${response.status}`);
     const data=Buffer.from(await response.arrayBuffer());if(!data.length)throw Error('Empty video');await writeFile(source,data,{flag:'wx',mode:0o600});
    }
    const tmp=join(dir,`${row.id}-${randomUUID()}.partial.mp4`);
    await exec('ffmpeg',['-hide_banner','-loglevel','error','-n','-i',source,'-map','0:v:0','-an','-vf','scale=360:-2','-c:v','libx264','-preset','medium','-crf','21','-pix_fmt','yuv420p','-movflags','+faststart',tmp],{signal});
    const {stdout}=await exec('ffprobe',['-v','error','-show_format','-show_streams','-of','json',tmp],{signal});const p=JSON.parse(stdout),duration=Number(p.format.duration),v=p.streams.find(s=>s.codec_type==='video');
    if(!v||v.width!==360||duration<5||duration>7||p.streams.some(s=>s.codec_type==='audio'))throw Error('Expression media validation failed.');
    await exec('ffmpeg',['-hide_banner','-loglevel','error','-i',tmp,'-f','null','-'],{signal});await rename(tmp,target);
    const evidence={id:row.id,status:'ready',file:`${row.id}.mp4`,source:`${row.id}-source.mp4`,model,generationResolution:'480p',width:v.width,height:v.height,duration,bytes:Number(p.format.size),silent:true,lipSynced:false,realtime:false,estimatedUsd:row.estimatedUsd,usage:result.job?.usage_summary||null};
    await save(verified,evidence);return evidence;
   }
   if(state.terminal||['FAILED','CANCELED'].includes(state.status)){await save(join(dir,`${row.id}-terminal.json`),state);throw Error(`Expression job ${state.status}; no repeat generation.`);}
   await pause(Math.min(30,Math.max(5,state.next_poll_after_seconds||10))*1000,undefined,{signal});
  }
  throw Error('Polling limit reached; resume saved job.');
 }));
 const clips=results.map((r,i)=>r.status==='fulfilled'?r.value:{id:rows[i].id,status:'unavailable',fallback:'idle.mp4'});
 const manifest={kind:'prerecorded-expression-library',lipSynced:false,realtime:false,voiceProvider:'qwen',fallback:'idle.mp4',estimatedTotalUsd:total,clips};
 await save(join(dir,'expression-manifest.json'),manifest);
 if(results.some(r=>r.status==='rejected')){onStatus({phase:'incomplete',clips});throw Error('Some expressions are unavailable; retain idle fallback and inspect receipts.');}
 return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))prepareExpressions({submit:process.argv.includes('--submit'),onStatus:console.log}).then(console.log).catch(e=>{console.error(e instanceof TypeError?'Expression network operation failed; inspect saved receipts.':e.message);process.exitCode=1;});
