import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
const MODEL='kling-avatar-2.0';
const error=(code,message)=>Object.assign(new Error(message),{code});
export function createAvatarVideoClient({env=process.env,fetchImpl=fetch}={}){
 const directory=()=>resolve(env.AVATAR_STATE_DIR||'.data/avatar');
 const file=id=>{if(!/^[A-Za-z0-9_-]{1,100}$/.test(id||''))throw error('AVATAR_INVALID_TURN','A safe turn ID is required.');return join(directory(),id+'.json');};
 const read=async id=>JSON.parse(await readFile(file(id),'utf8'));
 const save=async(id,r)=>{const p=file(id),tmp=p+'.'+randomUUID();await writeFile(tmp,JSON.stringify(r),{mode:0o600});await rename(tmp,p);};
 async function request(path,{body,signal,idempotency,raw,type}={}){
  if(!env.SUME_API_KEY)throw error('AVATAR_NOT_CONFIGURED','Sume key is not configured.');
  try{
   const headers={Authorization:`Bearer ${env.SUME_API_KEY}`};
   if(body!==undefined)headers['Content-Type']=raw?type:'application/json';
   if(raw)headers['Content-Length']=String(body.length);
   if(idempotency)headers['Idempotency-Key']=idempotency;
   const r=await fetchImpl('https://api.sume.com'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:raw?body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000),redirect:'error'});
   if(!r.ok){const j=await r.json().catch(()=>null);const e=error('AVATAR_PROVIDER_ERROR',`Sume request failed (HTTP ${r.status}).`);const id=j?.error?.details?.job?.id||j?.error?.details?.request_id;if(/^job_[A-Za-z0-9_-]+$/.test(id||''))e.jobId=id;throw e;}
   const j=await r.json();if(!j.data)throw error('AVATAR_INVALID_RESPONSE','Sume response has no data.');return j.data;
  }catch(e){if(signal?.aborted)throw error('AVATAR_ABORTED','Local request canceled; remote generation may still continue.');if(e.code?.startsWith('AVATAR_'))throw e;throw error('AVATAR_NETWORK_ERROR','Sume request failed; reconcile this turn before retrying.');}
 }
 const view=r=>({turnId:r.turnId,jobId:r.jobId||null,status:r.status,provider:'sume',model:MODEL,realtime:false,estimatedUsd:r.estimatedUsd??null});
 async function generateAvatarVideo({turnId,audio,contentType='audio/wav',durationSeconds,userRequested=false,maxUsd=2,signal}={}){
  if(userRequested!==true)throw error('AVATAR_EXPLICIT_REQUEST_REQUIRED','Video generation requires an explicit user action.');
  file(turnId);
  if(!Buffer.isBuffer(audio)||!audio.length||audio.length>24*1024*1024||!['audio/wav','audio/mpeg'].includes(contentType)||!Number.isFinite(maxUsd)||maxUsd<=0||maxUsd>2)throw error('AVATAR_INVALID_INPUT','Invalid audio, duration or budget (maximum $2).');
  if(contentType!=='audio/wav'||audio.toString('ascii',0,4)!=='RIFF'||audio.toString('ascii',8,12)!=='WAVE')throw error('AVATAR_INVALID_INPUT','Only measured PCM WAV reply audio is supported.');
  audio=Buffer.from(audio);
  audio.writeUInt32LE(audio.length-8,4);
  let byteRate=0,dataBytes=0;
  for(let pos=12;pos+8<=audio.length;){const size=audio.readUInt32LE(pos+4),end=pos+8+size;const kind=audio.toString('ascii',pos,pos+4);if(end>audio.length&&kind!=='data')throw error('AVATAR_INVALID_INPUT','Truncated WAV.');if(kind==='fmt '&&size>=16){if(audio.readUInt16LE(pos+8)!==1)throw error('AVATAR_INVALID_INPUT','PCM WAV required.');byteRate=audio.readUInt32LE(pos+16);}if(kind==='data'){const physical=Math.min(size,audio.length-pos-8);dataBytes+=physical;audio.writeUInt32LE(physical,pos+4);}pos=end+(size%2);}
  const measured=dataBytes/byteRate;if(!Number.isFinite(measured)||measured<2||measured>35)throw error('AVATAR_INVALID_INPUT','WAV duration must be 2–35 seconds.');
  durationSeconds=measured;
  signal?.throwIfAborted();
  const hash=createHash('sha256').update(audio).update(contentType+durationSeconds).digest('hex');
  try{const old=await read(turnId);if(old.hash!==hash)throw error('AVATAR_TURN_CONFLICT','This turn already belongs to different audio.');if(!old.jobId)throw error('AVATAR_RECONCILE_REQUIRED','Submission is incomplete; inspect the durable receipt before retrying.');return view(old);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(!env.AVATAR_PHOTO_RECEIPT)throw error('AVATAR_NOT_CONFIGURED','Configure the existing photo upload receipt.');
  const photo=JSON.parse(await readFile(env.AVATAR_PHOTO_RECEIPT,'utf8'))?.data?.public_url;
  if(!photo||new URL(photo).protocol!=='https:')throw error('AVATAR_INVALID_PHOTO','Photo receipt must contain an HTTPS URL.');
  const duration=Math.ceil(durationSeconds);
  const quote=await request('/v1/open/estimate',{body:{model:MODEL,image_url:photo,audio_url:photo,duration},signal});
  const usd=Number(quote.usd);if(!Number.isFinite(usd)||usd<=0||usd>maxUsd||quote.currency!=='USD')throw error('AVATAR_BUDGET_EXCEEDED','Video quote exceeds the allowed budget.');
  await mkdir(directory(),{recursive:true,mode:0o700});
  const r={turnId,hash,status:'upload_started',estimatedUsd:usd,uploadKey:randomUUID(),generationKey:randomUUID()};
  try{await writeFile(file(turnId),JSON.stringify(r),{flag:'wx',mode:0o600});}catch(e){if(e.code==='EEXIST')throw error('AVATAR_TURN_BUSY','This turn is already being submitted.');throw e;}
  const uploaded=await request('/v1/files/upload?filename=reply.wav',{body:audio,raw:true,type:contentType,signal,idempotency:r.uploadKey});
  if(!uploaded.public_url||new URL(uploaded.public_url).protocol!=='https:')throw error('AVATAR_INVALID_RESPONSE','Audio upload returned no HTTPS URL.');
  r.body={model:MODEL,image_url:photo,audio_url:uploaded.public_url,duration,mode:'async',prompt:'The person speaks warmly to the camera with subtle natural expression and small head movements. Keep the face and framing consistent.'};r.status='submission_started';await save(turnId,r);
  let job;try{job=await request('/v1/video-router/generate',{body:r.body,signal,idempotency:r.generationKey});}catch(e){if(e.jobId){r.jobId=e.jobId;r.status='failed';await save(turnId,r);}throw e;}
  r.jobId=job.job?.id||job.request_id;
  if(!/^job_[A-Za-z0-9_-]+$/.test(r.jobId||''))throw error('AVATAR_INVALID_RESPONSE','No valid job ID; reconcile saved submission.');
  r.status=job.job?.status||'queued';await save(turnId,r);return view(r);
 }
 async function getAvatarVideo({turnId,signal}={}){
  const r=await read(turnId);if(!r.jobId)throw error('AVATAR_RECONCILE_REQUIRED','Submission requires reconciliation.');
  const s=await request(`/v1/jobs/${r.jobId}/status`,{signal});r.status=s.status;await save(turnId,r);
  const result={...view(r),cancelable:s.cancelable===true,resultReady:s.result_ready===true};
  if(s.status==='COMPLETED'&&s.result_ready){const done=await request(`/v1/jobs/${r.jobId}/result`,{signal});const url=done.result?.artifacts?.find(a=>a.type==='video')?.url||done.result?.video_url;if(done.status!=='COMPLETED'||!url||new URL(url).protocol!=='https:')throw error('AVATAR_INVALID_RESPONSE','Completed job has no HTTPS video.');result.videoUrl=url;}
  return result;
 }
 async function cancelAvatarVideo({turnId,signal}={}){
  const s=await getAvatarVideo({turnId,signal});if(!s.cancelable)return {...s,remoteCanceled:false,message:'Generation has started or ended; local playback can stop but remote cancellation is unavailable.'};
  await request(`/v1/jobs/${s.jobId}/cancel`,{body:{},signal});const next=await getAvatarVideo({turnId,signal});return {...next,remoteCanceled:['CANCELED','canceled'].includes(next.status)};
 }
 return {generateAvatarVideo,getAvatarVideo,cancelAvatarVideo};
}
export const {generateAvatarVideo,getAvatarVideo,cancelAvatarVideo}=createAvatarVideoClient();
