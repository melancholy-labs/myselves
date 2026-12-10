/** Generate one reusable applause clip once; never called per conversation turn. */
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
const specs=[{id:'applause'}];
export function buildApplauseRequest(photo){
 if(typeof photo!=='string'||new URL(photo).protocol!=='https:')throw Error('HTTPS photo required.');
 return {model,image_url:photo,end_image_url:photo,duration:6,resolution:'480p',generate_audio:false,mode:'async',prompt:`A natural warm six-second portrait of this exact person applauding the viewer for the year. Same identity, clothing, background, camera framing and steady lighting as the reference. Begin relaxed facing the viewer, then bring both hands into the lower central frame at chest level and give three gentle natural claps with a small closed-mouth smile. Clearly show two anatomically correct hands meeting palm to palm then separating. Keep the head and torso almost still, no exaggerated movement, no cheering, no talking. During the final second lower both hands and return to the relaxed reference pose. Locked camera, no zoom, no camera movement. Silent video, no subtitles or text.`};
}
export function validateApplauseEstimate(quote){
 const usd=Number(quote?.usd);
 if(quote?.currency!=='USD'||!Number.isFinite(usd)||usd<=0||usd>2)throw Error('Applause estimate must be positive and no more than $2.');
 return usd;
}
async function api(path,{body,key=process.env.SUME_API_KEY,idempotency,signal}={}){
 const response=await fetch('https://api.sume.com'+path,{method:body?'POST':'GET',redirect:'error',headers:{...(key?{Authorization:`Bearer ${key}`} : {}),...(body?{'Content-Type':'application/json'}:{}),...(idempotency?{'Idempotency-Key':idempotency}:{})},body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});
 const envelope=await response.json().catch(()=>null);
 if(!response.ok)throw Error(`Sume HTTP ${response.status}; generation is never automatically resubmitted.`);
 if(!envelope?.data)throw Error('Invalid Sume data envelope.');return envelope.data;
}
export async function prepareApplause({submit=false,signal,onStatus=()=>{}}={}){
 const dir=resolve(process.env.IDLE_AVATAR_DIR||'.data/avatar');await mkdir(dir,{recursive:true,mode:0o700});
 const photo=JSON.parse(await readFile(process.env.AVATAR_PHOTO_RECEIPT,'utf8')).data?.public_url;
 if(!photo||new URL(photo).protocol!=='https:')throw Error('Existing uploaded photo receipt required.');
 const rows=[];
 for(const spec of specs){
  const body=buildApplauseRequest(photo);
  const quoteFile=join(dir,`${spec.id}-estimate.json`);
  const quote=await exists(quoteFile)?JSON.parse(await readFile(quoteFile,'utf8')):await api('/v1/open/estimate',{body,signal});
  validateApplauseEstimate(quote);
  await save(quoteFile,quote);rows.push({...spec,body,estimatedUsd:Number(quote.usd)});
 }
 const total=rows.reduce((sum,r)=>sum+r.estimatedUsd,0);onStatus({phase:'estimate',model,resolution:'480p',durationEach:6,totalUsd:total});
 if(total>2)throw Error('Applause clip exceeds $2; nothing submitted.');
 if(!submit)return {generated:false,model,totalUsd:total};
 if(!process.env.SUME_API_KEY)throw Error('Sume key required.');
 // The quote is known before the single paid request. The durable receipt prevents resubmission.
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
    if(!v||v.width!==360||duration<5||duration>7||p.streams.some(s=>s.codec_type==='audio'))throw Error('Applause media validation failed.');
    await exec('ffmpeg',['-hide_banner','-loglevel','error','-i',tmp,'-f','null','-'],{signal});await rename(tmp,target);
    const evidence={id:row.id,status:'ready',file:`${row.id}.mp4`,source:`${row.id}-source.mp4`,model,generationResolution:'480p',width:v.width,height:v.height,duration,bytes:Number(p.format.size),silent:true,lipSynced:false,realtime:false,estimatedUsd:row.estimatedUsd,usage:result.job?.usage_summary||null};
    await save(verified,evidence);return evidence;
   }
   if(state.terminal||['FAILED','CANCELED'].includes(state.status)){await save(join(dir,`${row.id}-terminal.json`),state);throw Error(`Applause job ${state.status}; no repeat generation.`);}
   await pause(Math.min(30,Math.max(5,state.next_poll_after_seconds||10))*1000,undefined,{signal});
  }
  throw Error('Polling limit reached; resume saved job.');
 }));
 const clips=results.map((r,i)=>r.status==='fulfilled'?r.value:{id:rows[i].id,status:'unavailable',fallback:'idle.mp4'});
 const manifest={kind:'prerecorded-applause',lipSynced:false,realtime:false,voiceProvider:'qwen',fallback:'idle.mp4',estimatedTotalUsd:total,clips};
 await save(join(dir,'applause-manifest.json'),manifest);
 if(results.some(r=>r.status==='rejected')){onStatus({phase:'incomplete',clips});throw Error('Applause is unavailable; retain idle fallback and inspect receipts.');}
 return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))prepareApplause({submit:process.argv.includes('--submit'),onStatus:console.log}).then(console.log).catch(e=>{console.error(e instanceof TypeError?'Applause network operation failed; inspect saved receipts.':e.message);process.exitCode=1;});
