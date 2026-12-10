// Static portrait: never play an unrelated prerecorded clip over a new answer.
export function installAvatar({notice,onStart=()=>{},getAutoSend=()=>false}) {
  const input=document.querySelector('#message'),send=document.querySelector('#send');
  const mic=document.createElement('button');mic.type='button';mic.className='quiet avatar-mic';mic.textContent='음성 입력';mic.setAttribute('aria-pressed','false');document.querySelector('#stop').before(mic);
  let recorder=null,stream=null,request=null,active=false,discard=false,timer=null,chunks=[],bytes=0,generation=0;
  const limit=6*1024*1024;
  const bridge=window.webkit?.messageHandlers?.dictation;
  let nativeActive=false,nativeFinishing=false,nativeText='';
  let startingDraft='',draftEdited=false,autoSendRequested=false;
  input.addEventListener?.('input',()=>{if(active)draftEdited=true;});
  function acceptTranscript(text,provider='qwen') {
    if(typeof text!=='string'||!text.trim()){notice('인식된 문장이 없어요.',true);return;}
    const combined=[input.value.trimEnd(),text.trim()].filter(Boolean).join('\n');
    if(combined.length>input.maxLength){notice('전사 내용이 입력 한도를 넘었어요. 기존 입력을 줄인 후 다시 녹음해 주세요.',true);return;}
    const autoSend=autoSendRequested&&getAutoSend()&&!startingDraft.trim()&&!draftEdited&&input.value===startingDraft;
    input.value=combined;input.focus();notice(`${provider} 전사 완료 · 내용을 확인하고 보내세요.`);
    if(autoSend){
      const turn=generation;
      queueMicrotask(()=>{
        if(turn!==generation||active||send.disabled||draftEdited||input.value!==combined||!getAutoSend())return;
        const form=input.form||document.querySelector('#chat-form');
        if(typeof form?.requestSubmit==='function'){notice('');form.requestSubmit();}
      });
    }
  }
  window.addEventListener('myselves-dictation',({detail})=>{
    if(!nativeActive||!active||!detail)return;
    if(detail.error){notice(String(detail.error),true);finish();return;}
    if(typeof detail.text==='string')nativeText=detail.text;
    if(detail.done){acceptTranscript(nativeText,detail.provider||'qwen');finish();}
  });
  function release(){stream?.getTracks().forEach(track=>track.stop());stream=null;if(timer)clearTimeout(timer);timer=null;}
  function finish(){release();nativeActive=false;nativeFinishing=false;nativeText='';active=false;recorder=null;mic.textContent='음성 입력';mic.setAttribute('aria-pressed','false');mic.disabled=send.disabled;}
  function cancel(){if(nativeActive){try{bridge.postMessage('cancel');}catch{}}generation++;discard=true;request?.abort();request=null;if(recorder&&recorder.state!=='inactive')recorder.stop();finish();}
  mic.addEventListener('click',async()=>{
    if(active&&nativeActive){if(nativeFinishing){cancel();notice('음성 입력을 취소했어요.');}else{nativeFinishing=true;mic.textContent='전사 중단';notice('Qwen으로 전사 중이에요. 완료되면 입력창에서 확인해 주세요.');try{bridge.postMessage('finish');}catch{cancel();notice('음성 입력을 마치지 못했어요. 다시 시도해 주세요.',true);}}return;}
    if(active){if(recorder?.state==='recording'){mic.textContent='전사 중단';recorder.stop();}else{cancel();notice('음성 입력을 취소했어요.');}return;}
    if(send.disabled)return;
    onStart();
    startingDraft=input.value;draftEdited=false;autoSendRequested=!!getAutoSend();
    if(bridge){
      generation++;
      active=true;nativeActive=true;nativeFinishing=false;nativeText='';mic.textContent='녹음 마치기';mic.setAttribute('aria-pressed','true');
      notice('녹음 중 · 마치면 Qwen 전사 결과를 검토할 수 있어요.');
      try{bridge.postMessage('start');}catch{finish();notice('네이티브 녹음을 시작하지 못했어요. 텍스트로 입력해 주세요.',true);}return;
    }
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){notice('이 환경에서 녹음을 지원하지 않아요. 텍스트를 입력해 주세요.',true);return;}
    const mime=['audio/webm','audio/ogg','audio/wav','audio/mpeg'].find(type=>MediaRecorder.isTypeSupported(type));
    if(!mime){notice('서버가 지원하는 녹음 형식을 사용할 수 없어요. 텍스트를 입력해 주세요.',true);return;}
    const current=++generation;active=true;discard=false;mic.textContent='녹음 취소';mic.setAttribute('aria-pressed','true');
    try{
      const media=await navigator.mediaDevices.getUserMedia({audio:true});
      if(current!==generation){media.getTracks().forEach(track=>track.stop());return;}
      stream=media;chunks=[];bytes=0;const session=recorder=new MediaRecorder(media,{mimeType:mime});
      session.ondataavailable=event=>{if(current!==generation)return;bytes+=event.data.size;if(bytes>limit){discard=true;notice('녹음이 6MiB를 넘었어요. 더 짧게 다시 녹음해 주세요.',true);if(session.state!=='inactive')session.stop();return;}if(event.data.size)chunks.push(event.data);};
      session.onerror=()=>{if(current===generation){cancel();notice('녹음에 실패했어요. 마이크 권한을 확인해 주세요.',true);}};
      session.onstop=async()=>{
        if(current!==generation)return;release();if(discard){finish();return;}mic.textContent='전사 중단';notice('녹음을 전사하고 있어요. 결과를 확인한 뒤 직접 보내주세요.');
        const blob=new Blob(chunks,{type:mime});if(!blob.size){finish();notice('녹음된 소리가 없어요.',true);return;}
        request=new AbortController();
        try{const response=await fetch('/api/transcribe',{method:'POST',headers:{'Content-Type':mime},body:blob,signal:request.signal});const data=await response.json();if(!response.ok)throw Error(data.error||'음성 전사에 실패했어요.');if(current!==generation)return;if(typeof data.text!=='string'||!data.text.trim())throw Error('인식된 문장이 없어요.');
          acceptTranscript(data.text,data.provider||'음성');
        }catch(error){if(current===generation&&error.name!=='AbortError')notice(error.message,true);}finally{if(current===generation){request=null;finish();}}
      };
      session.start(250);mic.textContent='녹음 마치기';notice('녹음 중 · 최대 2분, 6MiB. 마치면 전사 내용을 검토할 수 있어요.');timer=setTimeout(()=>{if(session.state==='recording')session.stop();},120000);
    }catch(error){if(current===generation){finish();notice(error.name==='NotAllowedError'?'마이크 권한을 허용한 뒤 다시 시도해 주세요.':'마이크를 시작하지 못했어요. 텍스트를 입력해 주세요.',true);}}
  });
  new MutationObserver(()=>{if(send.disabled)cancel();mic.disabled=send.disabled;}).observe(send,{attributes:true,attributeFilter:['disabled']});
  window.addEventListener('pagehide',cancel);document.querySelector('#reset')?.addEventListener('click',cancel);document.querySelector('#reset-onboarding')?.addEventListener('click',cancel);
  return {cancel};
}
