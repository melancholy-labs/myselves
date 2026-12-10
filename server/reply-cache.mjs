import {createHash,randomUUID} from 'node:crypto';
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
export function createReplyCache({compose,dir=fileURLToPath(new URL('../.data/reply-cache/',import.meta.url))}){
 return async options=>{
  options.signal?.throwIfAborted();
  const {signal,onEvent,message,history=[],evidence,mode=null,year=null,model,section=null,goals=[]}=options;
  const context={message,history,evidence,mode,year,model,section,goals};
  const key=createHash('sha256').update(JSON.stringify(stable({version:10,...context}))).digest('hex');
  const file=join(dir,key+'.json');
  try{const saved=JSON.parse(await readFile(file,'utf8'));if(Date.now()-saved.createdAt<86400000&&typeof saved.reply?.answer==='string'){
   signal?.throwIfAborted();onEvent?.({type:'trace',stage:'qwen',message:'같은 대화 조건에서 미리 생성한 Qwen 답변을 사용합니다.'});return {...saved.reply,replyCacheHit:true};
  }}catch(e){if(signal?.aborted)throw e;}
  const reply=await compose(options);signal?.throwIfAborted();
  if(typeof reply?.answer==='string'&&reply.answer.trim()){
   try{await mkdir(dir,{recursive:true,mode:0o700});const tmp=file+'.'+randomUUID();await writeFile(tmp,JSON.stringify({createdAt:Date.now(),reply}),{mode:0o600});await rename(tmp,file);}catch{}
  }
  return {...reply,replyCacheHit:false};
 };
}
