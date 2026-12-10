import {composeGratitudeDrafts,models} from './qwen.mjs';
const invalid=message=>Object.assign(new Error(message),{code:'THANKS_INVALID_REQUEST',status:400});
const text=value=>typeof value==='string'?value.trim():'';

export function createThanksBuilder({compose=composeGratitudeDrafts,timeoutMs=20000}={}){
 return async function buildThanks({person,channel='message',instruction='',signal,model=process.env.QWEN_MODEL||'qwen3.8-flash'}={}){
  signal?.throwIfAborted();
  if(!person||!text(person.id)||!text(person.name))throw invalid('기록에서 확인한 사람을 선택해주세요.');
  if(!['message','email'].includes(channel))throw invalid('메시지 또는 이메일 형식을 선택해주세요.');
  const chosenModel=models.some(m=>m.id===model)?model:'qwen3.8-flash';
  const base={recipient:{id:person.id,name:person.name,contact:null},channel,delivery:'draft-only'};
  const timeout=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  try{
   const generated=await compose({people:[person],channel,note:String(instruction||'').slice(0,400),model:chosenModel,signal:combined});
   signal?.throwIfAborted();combined.throwIfAborted();
   const item=Array.isArray(generated)?generated.find(d=>d?.name===person.name):null;
   const draft=text(item?.body),subject=text(item?.subject);
   if(draft&&draft.length<=6000&&(channel!=='email'||(subject&&subject.length<=200&&!/[\r\n]/.test(subject)))){
    return {...base,draft,...(channel==='email'?{subject}:{}),model:chosenModel,source:'qwen'};
   }
  }catch(error){if(signal?.aborted)throw signal.reason||error;}
  signal?.throwIfAborted();
  return {...base,
   draft:`${person.name}님, 올 한 해 감사한 마음을 전하고 싶어 연락드립니다. 남은 연말 잘 보내시고, 새해에도 건강하고 좋은 일 가득하시길 바랍니다.`,
   ...(channel==='email'?{subject:'올 한 해 감사한 마음을 전합니다'}:{}),
   model:null,source:'template',warning:'기본 감사 초안입니다. Qwen 생성이 완료되지 않아 제공하는 일반 문구이며, 직접 수정한 뒤 사용하세요. 자동으로 발송되지 않습니다.'};
 };
}
export const buildThanks=createThanksBuilder();
