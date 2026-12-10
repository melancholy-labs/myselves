import {readEvents,speechChunks} from './stream.js';
export function speechForAnswer(result){
 if(result.generationFallback===true)return typeof result.speechText==='string'&&result.speechText.trim()?result.speechText.trim():'지금 답변 연결이 어려워. 확인된 기록은 근거에서 볼 수 있어.';
 return typeof result.speechText==='string'&&result.speechText.trim()?result.speechText.trim():result.answer;
}
export function decodePCM16(base64){
 const raw=atob(base64);if(raw.length%2)throw Error('잘못된 PCM 데이터입니다.');
 const samples=new Float32Array(raw.length/2);
 for(let i=0;i<samples.length;i++){let value=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);if(value>=32768)value-=65536;samples[i]=value/32768;}
 return samples;
}
// Source ended means rendering finished, not that the device played its output queue.
export function outputDrainMs(context){
 const valid=value=>Number.isFinite(value)&&value>=0?value:0;
 return Math.min(2000,Math.max(250,(valid(context.baseLatency)+valid(context.outputLatency))*1000+100));
}
export function waitForOutputDrain(context,signal){
 signal?.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const finish=()=>{signal?.removeEventListener('abort',abort);resolve();};
  const timer=setTimeout(finish,outputDrainMs(context));
  const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(new DOMException('음성 중단','AbortError'));};
  signal?.addEventListener('abort',abort,{once:true});
 });
}
export async function playPCMStream(text,{signal,onPlaying=()=>{},fetchImpl=fetch,Context=globalThis.AudioContext||globalThis.webkitAudioContext,waitForDrain=waitForOutputDrain}={}){
 signal?.throwIfAborted();
 if(!Context)throw Error('이 환경은 스트리밍 음성 재생을 지원하지 않아요.');
 const chunks=speechChunks(text);if(!chunks.length)throw Error('읽을 답변이 없어요.');
 const requestController=new AbortController();
 const requestSignal=signal?AbortSignal.any([signal,requestController.signal]):requestController.signal;
 const context=new Context();const sources=new Set();let closed=false,nextTime=0,received=false,lastEnd=Promise.resolve();
 const cleanup=()=>{if(closed)return;closed=true;requestController.abort();for(const source of sources){try{source.stop();}catch{}source.disconnect();}sources.clear();context.close().catch(()=>{});};
 signal?.addEventListener('abort',cleanup,{once:true});
 try{
  await context.resume();if(context.state!=='running')throw Object.assign(Error('음성 듣기 버튼을 눌러 재생해 주세요.'),{name:'NotAllowedError'});
  // Keep one playback queue; request the next segment as soon as this stream finishes,
  // while already-scheduled buffers continue playing. Only one request is live.
  for(const textChunk of chunks){
  requestSignal.throwIfAborted();let rate=null,ended=false,segmentReceived=false;
  const response=await fetchImpl('/api/tts/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:textChunk}),signal:requestSignal});
  if(!received&&[404,405,501].includes(response.status))throw Object.assign(Error('서버가 스트리밍 음성을 지원하지 않아요.'),{code:'STREAM_UNSUPPORTED'});
  if(!response.ok)throw Error('음성 연결에 실패했어요. 다시 눌러주세요.');
  await readEvents(response.body,event=>{
   requestSignal.throwIfAborted();if(ended)throw Error('종료 이후 음성 데이터가 도착했어요.');
   if(event.type==='start'){if(rate!==null||event.format!=='pcm16'||event.sampleRate!==24000)throw Error('지원하지 않는 음성 형식입니다.');rate=event.sampleRate;return;}
   if(event.type==='error')throw Error('음성 재생이 중단됐어요. 텍스트로 확인해 주세요.');
   if(event.type==='end'){ended=true;return;}
   if(event.type!=='audio')return;
   if(!rate||typeof event.data!=='string')throw Error('음성 시작 정보를 받지 못했어요.');
   const samples=decodePCM16(event.data);if(!samples.length)return;segmentReceived=true;
   const buffer=context.createBuffer(1,samples.length,rate);buffer.copyToChannel(samples,0);
   const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);sources.add(source);
   nextTime=Math.max(nextTime,context.currentTime+(received?0.01:0.08));
   lastEnd=new Promise(resolve=>{source.onended=()=>{sources.delete(source);source.disconnect();resolve();};});
   source.start(nextTime);nextTime+=buffer.duration;
   if(!received){received=true;onPlaying();}
  });
  if(!ended||!segmentReceived)throw Error('음성 스트림이 완료되지 않았어요.');
  }
  await new Promise((resolve,reject)=>{
   const abort=()=>{signal?.removeEventListener('abort',abort);reject(new DOMException('음성 중단','AbortError'));};
   if(signal?.aborted){abort();return;}signal?.addEventListener('abort',abort,{once:true});lastEnd.then(()=>{signal?.removeEventListener('abort',abort);resolve();});
  });
  await waitForDrain(context,requestSignal);
 }finally{signal?.removeEventListener('abort',cleanup);cleanup();}
}
