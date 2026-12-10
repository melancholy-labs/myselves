export function evidenceFallback(evidence){
 const citations=(evidence?.citations||[]).filter(c=>typeof c.excerpt==='string'&&c.excerpt.trim()).slice(0,2);
 if(!citations.length)return null;
 const excerpts=citations.map(c=>{const text=c.excerpt.trim();return `${c.date||c.title||'기록'}: “${[...text].slice(0,170).join('')}${[...text].length>170?'…':''}”`;});
 return {answer:'지금은 답변 연결이 잠시 늦어지고 있어. 확인된 기록은 아래 근거에서 볼 수 있어.',speechText:'잠깐 연결이 늦어지고 있어.',sourceExcerpts:excerpts,keywords:[],model:null,replyCacheHit:false,generationFallback:true,warning:'Qwen 답변을 생성하지 못해 원문 발췌를 표시합니다.'};
}
export function createResilientReply({compose,timeoutMs=40000,allowEvidenceFallback=true}){
 return async options=>{
  options.signal?.throwIfAborted();
  const timeout=AbortSignal.timeout(timeoutMs);
  try{return await compose({...options,signal:options.signal?AbortSignal.any([options.signal,timeout]):timeout});}
  catch(error){
   if(options.signal?.aborted)throw error;
   if(!allowEvidenceFallback){
    if(timeout.aborted)throw Object.assign(new Error('답변 생성 시간이 초과됐어요. 다시 시도해 주세요.'),{code:'QWEN_GENERATION_TIMEOUT'});
    throw error;
   }
   const recoverable=timeout.aborted||['QWEN_CONNECTION_TIMEOUT','QWEN_UNAVAILABLE','QWEN_REQUEST_FAILED','QWEN_EMPTY'].includes(error.code)||error.name==='TypeError';
   const fallback=recoverable&&evidenceFallback(options.evidence);
   if(!fallback)throw error;
   options.onEvent?.({type:'trace',stage:'qwen',message:'모델 연결 지연으로 확인된 원문을 표시합니다. 새 답변 생성은 완료되지 않았습니다.'});
   return fallback;
  }
 };
}
