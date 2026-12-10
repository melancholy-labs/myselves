export function preparedNotice(result){
 if(result.replyCacheHit)return '저장해 둔 답변을 불러왔어. 하나씩 보여줄게.';
 if(result.evidenceMode==='snapshot')return '미리 정리한 올해 기록을 불러왔어. 하나씩 보여줄게.';
 if(['local-index','tagged-index','prepared','agent-cache'].includes(result.evidenceMode))return '저장된 기록을 불러왔어. 하나씩 보여줄게.';
 return null;
}
export async function revealPrepared({text,onText,onCard=()=>{},cards=[],isCurrent=()=>true,reducedMotion=false,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const chars=Array.from(text||'');const size=Math.max(24,Math.ceil(chars.length/10));
 if(!reducedMotion)await wait(550);
 if(!isCurrent())return false;
 if(reducedMotion)onText(text);
 else for(let end=size;end<chars.length+size;end+=size){if(!isCurrent())return false;onText(chars.slice(0,end).join(''));if(end<chars.length)await wait(120);}
 for(const card of cards){if(!reducedMotion)await wait(240);if(!isCurrent())return false;onCard(card);}
 return true;
}
