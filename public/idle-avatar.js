/** Ambient prerecorded expression, never lip-synchronization or live generation. */
export function installIdleAvatar() {
  const presence=document.querySelector('.presence'),motion=matchMedia('(prefers-reduced-motion: reduce)');
  const clips=new Map();let requested='idle',active=null,oneShot=null,epoch=0;
  const allowed=()=>!document.hidden&&!motion.matches&&!presence.classList.contains('showing-reply-video')&&!document.querySelector('#app-main').hidden;
  function settleOnce(success){
    const shot=oneShot;if(!shot)return;oneShot=null;clearTimeout(shot.timer);shot.signal?.removeEventListener('abort',shot.abort);
    if(requested==='applause')requested='idle';shot.resolve(success);
  }
  function pauseAll(){settleOnce(false);epoch++;clips.forEach(({video})=>{video.pause();video.classList.remove('visible');});active=null;}
  function fallback(name,permanent=true){const clip=clips.get(name);if(clip){clip.failed=permanent;clip.video.classList.remove('visible');clip.video.pause();}if(requested!==name)return;settleOnce(false);requested='idle';if(name==='idle'){pauseAll();return;}sync();}
  function getClip(name){
    if(clips.has(name))return clips.get(name);
    const video=document.createElement('video');video.className='idle-avatar';video.src=name==='idle'?'/api/avatar-idle.mp4':`/api/avatar-idle.mp4?expression=${name}`;video.muted=true;video.defaultMuted=true;video.autoplay=false;video.loop=true;video.playsInline=true;video.preload='auto';
    for(const attr of ['muted','loop','playsinline','webkit-playsinline'])video.setAttribute(attr,'');
    if(name==='applause'){video.loop=false;video.removeAttribute('loop');}
    video.setAttribute('aria-hidden','true');presence.querySelector('#portrait').after(video);
    const clip={video,failed:false};clips.set(name,clip);
    video.addEventListener('playing',()=>{
      if(!allowed()||requested!==name){video.pause();video.classList.remove('visible');return;}
      // Keep the prior frame until the requested clip actually starts playing.
      clips.forEach(({video:other})=>{if(other!==video){other.pause();other.classList.remove('visible');}});video.classList.add('visible');active=name;
      if(name==='applause'&&oneShot)oneShot.started=true;
    });
    video.addEventListener('ended',()=>{if(name==='applause'&&requested===name&&oneShot?.started){settleOnce(true);sync();}});
    video.addEventListener('error',()=>fallback(name));video.addEventListener('loadeddata',()=>{if(requested===name)sync();});
    return clip;
  }
  function sync(){
    if(!allowed()){pauseAll();return;}
    const clip=getClip(requested);if(clip.failed){const name=requested;settleOnce(false);if(name!=='idle'){requested='idle';sync();}else pauseAll();return;}
    if(active===requested&&!clip.video.paused){clip.video.classList.add('visible');return;}
    // Present the target before asking WebKit to start playback.
    // Make the target visible before play(), rather than waiting for playing.
    clips.forEach(({video})=>{if(video!==clip.video)video.classList.remove('visible');});
    clip.video.classList.add('visible');
    const name=requested,attempt=epoch;
    clip.video.play().catch(()=>{if(attempt===epoch&&requested===name)fallback(name,false);});
  }
  function syncIdle(){requested='idle';sync();}
  function setExpression(value){settleOnce(false);epoch++;const next=['idle','talking'].includes(value)?value:'idle';if(requested===next){sync();return;}requested=next;sync();}
  function playOnce(name,{signal}={}){
    if(name!=='applause'||signal?.aborted||!allowed())return Promise.resolve(false);
    settleOnce(false);epoch++;const clip=getClip(name);if(clip.failed){syncIdle();return Promise.resolve(false);}
    requested=name;try{clip.video.currentTime=0;}catch{}
    return new Promise(resolve=>{
      const shot={resolve,signal,started:false,timer:null,abort:null};
      shot.abort=()=>{if(oneShot!==shot)return;settleOnce(false);epoch++;sync();};
      shot.timer=setTimeout(shot.abort,9000);oneShot=shot;signal?.addEventListener('abort',shot.abort,{once:true});sync();
    });
  }
  // Unlock reusable clips in the user's send/click gesture, before asynchronous TTS arrives.
  function prime(){
    if(!allowed())return;
    for(const name of ['idle','talking','applause']){
      const clip=getClip(name);if(clip.failed||clip.unlocked)continue;
      clip.video.play().then(()=>{clip.unlocked=true;if(requested!==name)clip.video.pause();}).catch(()=>{});
    }
    sync();
  }
  document.addEventListener('pointerdown',prime);document.addEventListener('keydown',prime);
  document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);
  const observer=new MutationObserver(sync);observer.observe(presence,{attributes:true,attributeFilter:['class']});observer.observe(document.querySelector('#app-main'),{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('pagehide',pauseAll);getClip('idle');sync();
  return {setExpression,playOnce};
}
