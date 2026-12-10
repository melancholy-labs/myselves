/** One explicitly requested idle asset. Importing this module never generates media. */
import {readFile,writeFile,mkdir,access,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
const execute=promisify(execFile);
const directory=()=>resolve(process.env.IDLE_AVATAR_DIR||'.data/avatar');
const exists=async p=>{try{await access(p);return true;}catch{return false;}};
const write=async(p,value)=>writeFile(p,JSON.stringify(value,null,2),{mode:0o600});
const fail=message=>Object.assign(new Error(message),{code:'IDLE_AVATAR_ERROR'});
async function call(path,{body,signal,idempotency}={}){
 if(!process.env.SUME_API_KEY)throw fail('Sume API key is not configured.');
 const response=await fetch('https://api.sume.com'+path,{method:body?'POST':'GET',redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000),headers:{Authorization:`Bearer ${process.env.SUME_API_KEY}`,...(body?{'Content-Type':'application/json'}:{}),...(idempotency?{'Idempotency-Key':idempotency}:{})},body:body?JSON.stringify(body):undefined});
 const result=await response.json().catch(()=>null);
 if(!response.ok)throw fail(`Sume HTTP ${response.status}; inspect existing receipt before resubmitting.`);
 if(!result?.data)throw fail('Sume returned no data.');return result.data;
}
export async function getIdleAvatarStatus(){
 const path=join(directory(),'idle.mp4');
 return {available:await exists(path),path,kind:'generated-idle-video',silent:true,realtime:false};
}
export async function generateIdleAvatar({submit=false,signal,onStatus=()=>{}}={}){
 const dir=directory(),receipt=join(dir,'idle-receipt.json'),target=join(dir,'idle.mp4');
 if(await exists(target))return getIdleAvatarStatus();
 await mkdir(dir,{recursive:true,mode:0o700});
 let state;
 if(await exists(receipt))state=JSON.parse(await readFile(receipt,'utf8'));
 else{
  if(!submit)throw fail('Explicit --submit is required for the one-time idle asset.');
  if(!process.env.AVATAR_PHOTO_RECEIPT)throw fail('Existing uploaded photo receipt is required.');
  const photo=JSON.parse(await readFile(process.env.AVATAR_PHOTO_RECEIPT,'utf8')).data?.public_url;
  if(!photo||new URL(photo).protocol!=='https:')throw fail('Uploaded photo must have an HTTPS URL.');
  const body={model:'kling-3',image_url:photo,end_image_url:photo,duration:8,resolution:'480p',generate_audio:false,mode:'async',prompt:'A seamless quiet listening portrait loop of this exact person, maintaining identity, clothing, background and original framing. The person faces the viewer with warm attentive eye contact. Lips stay gently closed throughout; no speaking or lip movement. One or two soft natural blinks, subtle breathing in the shoulders, tiny relaxed head adjustments, a very slight closed-mouth smile. Calm still listening, not frozen. Locked camera, consistent lighting. Begin and end in the exact same relaxed pose with eyes open and lips closed, so the loop reconnects naturally. No audio.',model_params:{negative_prompt:'talking, speaking, lip sync, open mouth, teeth, chewing, exaggerated expression, big nodding, head turn, looking away, camera movement, zoom, cuts, scene change, face distortion, flicker, subtitles'}};
  const catalog=await call('/v1/video-router/models',{signal});
  const model=catalog.models?.find(row=>row.id==='kling-3');
  if(!model?.capabilities?.image_to_video||!model.capabilities.end_frame)throw fail('Selected model does not confirm first/end image support.');
  await write(join(dir,'idle-model.json'),model);
  const estimate=await call('/v1/open/estimate',{body,signal});
  const price=Number(estimate.usd);
  if(estimate.currency!=='USD'||!Number.isFinite(price)||price<=0||price>2)throw fail('Idle video exceeds $2 budget.');
  await write(join(dir,'idle-estimate.json'),estimate);
  state={idempotency:randomUUID(),status:'submission_started',estimatedUsd:price,body};
  await writeFile(receipt,JSON.stringify(state,null,2),{flag:'wx',mode:0o600});
  const result=await call('/v1/video-router/generate',{body,idempotency:state.idempotency,signal});
  state.jobId=result.job?.id||result.request_id;
  if(!/^job_[A-Za-z0-9_-]+$/.test(state.jobId||''))throw fail('No job ID; reconcile existing receipt.');
  state.status=result.job?.status||'queued';await write(receipt,state);
 }
 if(!state.jobId)throw fail('Uncertain submission; reconcile original idempotency key. Do not create a new job.');
 onStatus({status:state.status,estimatedUsd:state.estimatedUsd});
 let previous;
 for(let attempt=0;attempt<180;attempt++){
  signal?.throwIfAborted();
  let status;
  try{status=await call(`/v1/jobs/${state.jobId}/status`,{signal});}
  catch(e){if(attempt>=179||signal?.aborted)throw e;await delay(10000,undefined,{signal});continue;}
  if(previous!==status.status){onStatus({status:status.status});previous=status.status;}
  if(status.status==='COMPLETED'&&status.result_ready){
   const result=await call(`/v1/jobs/${state.jobId}/result`,{signal});await write(join(dir,'idle-result.json'),result);
   const url=result.result?.artifacts?.find(a=>a.type==='video')?.url;
   if(!url||new URL(url).protocol!=='https:')throw fail('Completed job has no video artifact.');
   const source=join(dir,'idle-source.mp4');
   if(!await exists(source)){
    const media=await fetch(url,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(180000)]):AbortSignal.timeout(180000)});
    if(!media.ok)throw fail(`Video download failed (HTTP ${media.status}).`);
    const bytes=Buffer.from(await media.arrayBuffer());if(!bytes.length)throw fail('Empty video.');
    await writeFile(source,bytes,{flag:'wx',mode:0o600});
   }
   const candidate=join(dir,`idle-${randomUUID()}.partial.mp4`);
   // Keep source intact; serve a narrow portrait encode without a sound track.
   await execute('ffmpeg',['-hide_banner','-loglevel','error','-n','-i',source,'-map','0:v:0','-an','-vf','scale=360:-2','-c:v','libx264','-preset','medium','-crf','21','-pix_fmt','yuv420p','-movflags','+faststart',candidate],{signal});
   const {stdout}=await execute('ffprobe',['-v','error','-show_format','-show_streams','-of','json',candidate],{signal});
   const probe=JSON.parse(stdout),duration=Number(probe.format.duration);
   if(duration<6||duration>10||!probe.streams.some(s=>s.codec_type==='video')||probe.streams.some(s=>s.codec_type==='audio'))throw fail('Idle media is not silent 6–10 second video.');
   await execute('ffmpeg',['-hide_banner','-loglevel','error','-i',candidate,'-f','null','-'],{signal});
   await write(join(dir,'idle-verification.json'),{duration,bytes:Number(probe.format.size),streams:probe.streams.map(({codec_type,codec_name,width,height})=>({codec_type,codec_name,width,height})),estimatedUsd:state.estimatedUsd,kind:'silent-generated-listening-loop',realtime:false});
   await rename(candidate,target);
   state.status='completed';await write(receipt,state);return getIdleAvatarStatus();
  }
  if(status.terminal||['FAILED','CANCELED'].includes(status.status)){await write(join(dir,'idle-terminal.json'),status);throw fail(`Idle generation ended ${status.status}; no repeat generation.`);}
  await delay(Math.min(30,Math.max(5,status.next_poll_after_seconds||10))*1000,undefined,{signal});
 }
 throw fail('Polling limit reached; resume the same receipt.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 generateIdleAvatar({submit:process.argv.includes('--submit'),onStatus:console.log}).then(console.log).catch(e=>{console.error(e.code==='IDLE_AVATAR_ERROR'?e.message:'Idle request failed; resume existing receipt without generating again.');process.exitCode=1;});
}
