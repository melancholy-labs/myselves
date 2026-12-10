export function watchRetrieval(jobId,{onReady,onError,onProgress=()=>{},onState=()=>{},fetchImpl=fetch,intervalMs=3000,maxMs=180000,schedule=setTimeout,unschedule=clearTimeout}={}) {
  let stopped=false,timer=null;const controller=new AbortController();
  const finish=()=>{stopped=true;if(timer!==null)unschedule(timer);unschedule(deadline);controller.abort();};
  const deadline=schedule(()=>{if(stopped)return;finish();onError('시간이 조금 더 필요해요. 나중에 다시 질문하거나 다른 이야기를 이어가세요.');},maxMs);
  async function poll(){if(stopped)return;try{
    const response=await fetchImpl(`/api/retrieval?jobId=${encodeURIComponent(jobId)}`,{signal:controller.signal});const data=await response.json();if(stopped)return;
    if(!response.ok||data.status==='error'){finish();onError('기록을 가져오지 못했어요. 다시 시도하거나 다른 질문을 해주세요.');return;}
    if(data.status==='pending'||data.status==='ready')onState(data);
    if(Array.isArray(data.trace))onProgress(data.trace);
    if(data.status==='ready'){if(typeof data.answer!=='string'||!data.answer.trim())throw Error('empty');finish();onReady(data);return;}
    if(data.status!=='pending')throw Error('invalid status');timer=schedule(poll,intervalMs);
  }catch(error){if(stopped)return;finish();onError('연결이 끊겼어요. 답변을 다시 요청해 주세요.');}}
  timer=schedule(poll,intervalMs);return {cancel:finish};
}
export function createAcknowledgement({fetchImpl=fetch,AudioImpl=Audio,onPlaying=()=>{}}={}) {
  let controller=null,audio=null,url=null,version=0;
  function stop(){version++;controller?.abort();controller=null;if(audio){audio.pause();audio.removeAttribute('src');audio.load();audio=null;}if(url)URL.revokeObjectURL(url);url=null;onPlaying(false);}
  return {stop,async play(text){stop();const current=version;controller=new AbortController();try{
    const response=await fetchImpl('/api/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text}),signal:controller.signal});if(!response.ok)return;const blob=await response.blob();if(current!==version)return;url=URL.createObjectURL(blob);audio=new AudioImpl(url);audio.onended=()=>{if(current===version)stop();};audio.onerror=()=>{if(current===version)stop();};await audio.play();if(current===version)onPlaying(true);
  }catch{} }};
}
