const terminal=new Set(['FAILED','ERROR','CANCELED','CANCELLED']);
export function createVideoJob({turnId,text,fetchImpl=fetch,onState=()=>{},intervalMs=5000,maxMs=600000,now=()=>Date.now(),schedule=setTimeout,unschedule=clearTimeout}) {
  let submitted=false,stopped=false,timer=null,request=null,started=0;
  const emit=state=>onState({...state,turnId});
  async function json(url,options={}){const response=await fetchImpl(url,options);const data=await response.json();if(!response.ok)throw new Error(data.error||`영상 요청 오류 (${response.status})`);return data;}
  function clear(){if(timer!==null)unschedule(timer);timer=null;}
  function process(data){
    if(stopped)return;
    if(data.videoUrl){const url=new URL(data.videoUrl);if(url.protocol!=='https:')throw new Error('안전한 영상 주소를 받지 못했어요.');emit({...data,phase:'ready'});return;}
    if(terminal.has(String(data.status).toUpperCase())){emit({...data,phase:'failed',message:'영상 생성이 종료됐어요. 같은 답변을 다시 생성하지 않습니다.'});return;}
    if(now()-started>=maxMs){stopped=true;emit({phase:'timeout',message:'10분간 조회를 마쳤어요. 원격 생성은 계속될 수 있어요. 중단을 눌러 취소 가능 여부를 확인할 수 있어요.'});return;}
    emit({...data,phase:'pending'});timer=schedule(poll,intervalMs);
  }
  async function poll(){clear();if(stopped)return;request=new AbortController();try{const data=await json(`/api/avatar-video?turnId=${encodeURIComponent(turnId)}`,{signal:request.signal});process(data);}catch(error){if(!stopped)emit({phase:'failed',message:`조회 실패: ${error.message} 원격 생성은 계속될 수 있어요.`});}}
  return {
    async start(){if(submitted)return;submitted=true;started=now();emit({phase:'submitting'});request=new AbortController();
      try{const data=await json('/api/avatar-video',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({turnId,text,userRequested:true,maxUsd:2}),signal:request.signal});process(data);}
      catch(error){if(!stopped)emit({phase:'failed',message:`${error.message} 중복 생성을 막기 위해 다시 제출하지 않아요.`});}
    },
    async cancel(){stopped=true;clear();request?.abort();emit({phase:'canceling'});try{const data=await json('/api/avatar-video/cancel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({turnId})});emit({phase:'canceled',message:data.remoteCanceled?'원격 영상 생성을 취소했어요.':'로컬 조회·재생을 중단했어요. 원격 취소는 확인되지 않아 생성과 과금이 계속될 수 있어요.'});}catch(error){emit({phase:'canceled',message:`조회·재생을 중단했지만 원격 취소는 확인하지 못했어요. ${error.message}`});}},
    dispose(){stopped=true;clear();request?.abort();}
  };
}
export function installAvatarVideo({notice,beforePlayback,canPlay}) {
  const presence=document.querySelector('.presence');const video=document.createElement('video');video.className='reply-video';video.controls=true;video.playsInline=true;video.preload='none';video.hidden=true;presence.append(video);
  let activeTurn=null;const jobs=new Set();
  const stopPlayback=()=>{video.pause();video.removeAttribute('src');video.load();video.hidden=true;presence.classList.remove('showing-reply-video');activeTurn=null;};
  video.addEventListener('play',()=>{if(!canPlay()){video.pause();notice('답변 생성을 마친 뒤 영상을 재생해 주세요.');return;}beforePlayback();});
  video.addEventListener('error',()=>{notice('영상을 재생하지 못했어요. 답변의 영상 보기 버튼으로 다시 시도해 주세요.',true);stopPlayback();});
  function attach(parent,text){
    const turnId=crypto.randomUUID();const section=document.createElement('details');section.className='video-actions';const summary=document.createElement('summary');summary.textContent='답변 영상';section.append(summary);
    const info=document.createElement('p');info.className='yr-note';info.textContent='요청할 때만 유료 생성 · 답변당 최대 $2 · 음성 최대 35초 · 수분 소요';
    const status=document.createElement('p');status.className='yr-note';status.setAttribute('role','status');
    const generate=document.createElement('button');generate.type='button';generate.className='quiet';generate.textContent='이 답변을 아바타 영상으로';
    const cancel=document.createElement('button');cancel.type='button';cancel.className='quiet';cancel.textContent='영상 생성 중단';cancel.hidden=true;
    const play=document.createElement('button');play.type='button';play.className='quiet';play.textContent='이 답변 영상 보기';play.hidden=true;
    const close=document.createElement('button');close.type='button';close.className='quiet';close.textContent='영상 닫기';close.hidden=true;
    let url=null;
    const job=createVideoJob({turnId,text,onState:state=>{
      generate.disabled=true;cancel.hidden=['ready','canceled'].includes(state.phase);
      if(state.phase==='submitting')status.textContent='이 답변의 영상 생성을 요청하고 있어요…';
      if(state.phase==='pending')status.textContent=`영상 생성 상태: ${state.status||'대기'}${Number.isFinite(state.estimatedUsd)?` · 예상 $${state.estimatedUsd.toFixed(2)}`:''}. 5초마다 확인해요.`;
      if(state.phase==='ready'){url=state.videoUrl;status.textContent='이 답변의 영상이 준비됐어요. 영상 보기를 눌러 확인하세요.';play.hidden=false;}
      if(state.message)status.textContent=state.message;
      if(state.phase==='canceling')status.textContent='원격 취소 가능 여부를 확인하고 있어요…';
      cancel.disabled=state.phase==='canceling';
    }});jobs.add(job);
    generate.addEventListener('click',()=>job.start());cancel.addEventListener('click',()=>{if(activeTurn===turnId)stopPlayback();job.cancel();});
    play.addEventListener('click',()=>{if(!canPlay()){notice('답변 생성을 마친 뒤 영상을 열어주세요.');return;}beforePlayback();stopPlayback();activeTurn=turnId;video.src=url;video.hidden=false;presence.classList.add('showing-reply-video');close.hidden=false;video.play().catch(()=>notice('영상의 재생 버튼을 눌러주세요.'));});
    close.addEventListener('click',()=>{if(activeTurn===turnId)stopPlayback();close.hidden=true;});
    section.append(info,generate,cancel,play,close,status);parent.append(section);
  }
  window.addEventListener('pagehide',()=>{stopPlayback();jobs.forEach(job=>job.dispose());});
  return {attach,stopPlayback};
}
