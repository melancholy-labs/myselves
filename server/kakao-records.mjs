import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

const hash=value=>createHash('sha256').update(String(value)).digest('hex');
const acknowledgement=/^(?:[ㅋㅎㅠㅜㅇ]+|네|넵|넹|예|응|웅|ㅇㅋ|ㅇㅇ|오케이|ok|okay|yes|yep|yup)[.!?~\s]*$/iu;
const sampled=(items,count)=>items.length<=count?items:Array.from({length:count},(_,i)=>items[Math.round(i*(items.length-1)/(count-1))]);
const shortened=(text,limit)=>text.length<=limit?text:`${text.slice(0,Math.max(1,Math.floor((limit-3)*.65)))} … ${text.slice(-Math.max(1,Math.floor((limit-3)*.35)))}`.slice(0,limit);
const safeName=(text,sanitize)=>String(sanitize(String(text||''))).replace(/[\r\n]+/g,' ').slice(0,120);
function begin(row){
 const day=row.day_key||null;
 return {key:hash(JSON.stringify([row.account_hash,row.chat_id,day])),day,name:row.chat_name,chunkCount:0,messageCount:0,omittedRepeated:0,omittedShort:0,omittedEmpty:0,contentTruncated:false,dedupLimited:false,seen:new Set(),snippets:[],referenceIds:[],startedAt:null,endedAt:null};
}
function collect(group,row,sanitize){
 group.chunkCount++;group.messageCount+=Number.isSafeInteger(Number(row.message_count))&&Number(row.message_count)>0?Number(row.message_count):1;
 group.startedAt??=row.started_at||null;group.endedAt=row.ended_at||row.started_at||group.endedAt;
 if(group.referenceIds.length<8)group.referenceIds.push(hash(String(row.chunk_id)).slice(0,24));
 const meaningful=[];
 for(const raw of String(row.text||'').split(/\r?\n/)){
  if(!raw.trim())continue;
  if(acknowledgement.test(raw.trim())){group.omittedShort++;continue;}
  const text=String(sanitize(raw)).trim();
  if(!text){group.omittedEmpty++;continue;}
  const key=hash(text.normalize('NFKC').replace(/\s+/g,' ').trim());
  if(group.seen.has(key)){group.omittedRepeated++;continue;}
  if(group.seen.size<10000)group.seen.add(key);else group.dedupLimited=true;
  meaningful.push(text);
 }
 if(!meaningful.length)return;
 const sender=safeName(row.sender_nickname,sanitize),time=String(row.started_at||'').match(/[T ](\d{2}:\d{2})/)?.[1];
 const prefix=[time,sender].filter(Boolean).join(' · ');
 const text=(prefix?`${prefix}: `:'')+meaningful.join(' ');
 if(text.length>1600)group.contentTruncated=true;
 group.snippets.push(shortened(text,1600));
 // Bounded temporal samples retain the first and latest meaningful excerpts.
 if(group.snippets.length>192){group.snippets=sampled(group.snippets,96);group.contentTruncated=true;}
}
function finish(group,sanitize,maxChars){
 let snippets=group.snippets;
 if(snippets.reduce((sum,text)=>sum+text.length+2,0)>maxChars){
  snippets=sampled(snippets,Math.min(24,snippets.length));
  const budget=Math.max(1,Math.floor((maxChars-2*Math.max(0,snippets.length-1))/snippets.length));
  snippets=snippets.map(text=>shortened(text,budget));group.contentTruncated=true;
 }
 const name=safeName(group.name,sanitize)||'카카오톡 대화방';
 const excerpt=snippets.length?snippets.join('\n\n').slice(0,maxChars):'짧은 응답·반복 표현 또는 표시에서 제외된 내용만 있는 대화 묶음입니다.';
 const sourceReference={groupKey:group.key,kind:'account-room-day',date:group.day};
 return {id:`kakao-group-${group.key.slice(0,24)}`,source:'KakaoTalk',date:group.day,title:`${name} · ${group.day||'기간 불명'} 대화`,excerpt,categories:[],people:[],tagging:'대화방·날짜별 원문 발췌 묶음 · 개별 메시지 분류 없음',conversationGroup:{kind:'structural-excerpts',messageCount:group.messageCount,chunkCount:group.chunkCount,omittedRepeated:group.omittedRepeated,omittedShort:group.omittedShort,omittedEmpty:group.omittedEmpty,contentTruncated:group.contentTruncated,dedupLimited:group.dedupLimited,sourceReference,sourceReferenceIds:group.referenceIds,referenceSamplesOnly:group.chunkCount>group.referenceIds.length,dateUncertain:!group.day}};
}
/** Read-only room/day grouping. No per-message classification, model call, or source mutation. */
export async function readKakaoGroups(databasePath,{sanitize=value=>String(value??''),maxChars=8000}={}){
 maxChars=Math.max(500,Math.min(24000,Math.floor(Number(maxChars)||8000)));
 const db=new DatabaseSync(databasePath,{readOnly:true});const records=[],coverage={sourceChunks:0,sourceMessages:0,skippedUnidentifiableChunks:0,groups:0};let current;
 try{
  const rows=db.prepare(`SELECT chunk_id,account_hash,chat_id,chat_name,sender_nickname,started_at,ended_at,text,message_count,
   CASE WHEN length(started_at)>=10 AND date(substr(started_at,1,10))=substr(started_at,1,10) THEN substr(started_at,1,10) ELSE '' END AS day_key
   FROM chunks ORDER BY account_hash,chat_id,day_key,started_at,chunk_id`).iterate();
  for(const row of rows){
   coverage.sourceChunks++;coverage.sourceMessages+=Number.isSafeInteger(Number(row.message_count))&&Number(row.message_count)>0?Number(row.message_count):1;
   if(row.account_hash==null||String(row.account_hash)===''||row.chat_id==null||String(row.chat_id)===''){coverage.skippedUnidentifiableChunks++;continue;}
   const key=hash(JSON.stringify([row.account_hash,row.chat_id,row.day_key||null]));
   if(current?.key!==key){if(current)records.push(finish(current,sanitize,maxChars));current=begin(row);}
   collect(current,row,sanitize);
  }
  if(current)records.push(finish(current,sanitize,maxChars));
 }finally{db.close();}
 records.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||a.id.localeCompare(b.id));coverage.groups=records.length;
 Object.defineProperty(records,'coverage',{value:coverage,enumerable:false});return records;
}
