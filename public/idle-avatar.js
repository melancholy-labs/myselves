/** Ambient prerecorded expression, never lip-synchronization or live generation. */
export function installIdleAvatar() {
  const presence=document.querySelector('.presence'),motion=matchMedia('(prefers-reduced-motion: reduce)');
  const clips=new Map();let requested='idle',active=null;
  const allowed=()=>!document.hidden&&!motion.matches&&!presence.classList.contains('showing-reply-video')&&!document.querySelector('#app-main').hidden;
  function pauseAll(){clips.forEach(({video})=>{video.pause();video.classList.remove('visible');});active=null;}
  function fallback(name){const clip=clips.get(name);if(clip)clip.failed=true;if(requested!==name)return;requested='idle';if(name==='idle'){pauseAll();return;}sync();}
  function getClip(name){
    if(clips.has(name))return clips.get(name);
    const video=document.createElement('video');video.className='idle-avatar';video.src=name==='idle'?'/api/avatar-idle.mp4':`/api/avatar-idle.mp4?expression=${name}`;video.muted=true;video.defaultMuted=true;video.autoplay=false;video.loop=true;video.playsInline=true;video.preload='auto';
    for(const attr of ['muted','loop','playsinline','webkit-playsinline'])video.setAttribute(attr,'');video.setAttribute('aria-hidden','true');presence.querySelector('#portrait').after(video);
    const clip={video,failed:false};clips.set(name,clip);
    video.addEventListener('playing',()=>{
      if(!allowed()||requested!==name){video.pause();video.classList.remove('visible');return;}
      // Keep the prior frame until the requested clip actually starts playing.
      clips.forEach(({video:other})=>{if(other!==video){other.pause();other.classList.remove('visible');}});video.classList.add('visible');active=name;
    });
    video.addEventListener('error',()=>fallback(name));video.addEventListener('loadeddata',()=>{if(requested===name)sync();});
    return clip;
  }
  function sync(){
    if(!allowed()){pauseAll();return;}
    const clip=getClip(requested);if(clip.failed){if(requested!=='idle'){requested='idle';sync();}return;}
    if(active===requested&&!clip.video.paused)return;
    const name=requested;clip.video.play().catch(()=>{if(requested===name)fallback(name);});
  }
  function setExpression(value){const next=['idle','talking'].includes(value)?value:'idle';if(requested===next){sync();return;}requested=next;sync();}
  document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);
  const observer=new MutationObserver(sync);observer.observe(presence,{attributes:true,attributeFilter:['class']});observer.observe(document.querySelector('#app-main'),{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('pagehide',pauseAll);getClip('idle');sync();
  return {setExpression};
}
