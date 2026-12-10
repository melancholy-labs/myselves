import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const defaultFile=fileURLToPath(new URL('../.data/prepared-memories.json',import.meta.url));
const desire=/진짜\s*로?\s*원하|뭘\s*(?:원하|하고\s*싶)|무엇을?\s*(?:원하|하고\s*싶)|어떻게\s*살|원하는\s*삶|삶의\s*(?:방향|의미)|행복한\s*삶/;
const learning=/철학|독서|읽(?:은|었|었던|고)|책|쇼펜하우어|스피노자|코스모스|현명한\s*투자자|군주론|칸트|니체|하이데거/;

// The fixture seam keeps personal excerpts out of tracked tests and source files.
export function createPreparedMemoryReader({file=defaultFile,read=readFile,inspect=stat}={}){
 let cached=null,version=null;
 return async function getPreparedMemory({message='',year,mode}={}){
  const isDesire=desire.test(message),isLearning=learning.test(message);
  if(!isDesire&&!isLearning)return null;
  if(year!=null&&(!Number.isInteger(Number(year))||Number(year)<2015||Number(year)>2026))return null;
  let document;
  try{
   const meta=await inspect(file);const next=`${meta.mtimeMs}:${meta.size}`;
   if(next!==version){cached=JSON.parse(await read(file,'utf8'));version=next;}
   document=cached;
  }catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return null;throw error;}
  if(document?.schemaVersion!==1||!Array.isArray(document.facts))return null;
  const explicitYears=[...message.matchAll(/\b(20(?:1[5-9]|2[0-6]))\s*년?/g)].map(m=>Number(m[1]));
  if(!explicitYears.length&&year!=null)explicitYears.push(Number(year));
  // A current-year reading question is narrower than a life-direction discussion.
  if(!explicitYears.length&&!isDesire&&isLearning&&/올해|올\s*한\s*해/.test(message))explicitYears.push(2026);
  const ceiling=year==null?2026:Number(year);
  const topics=isDesire?new Set(['desire','philosophy','reading','relationships','uncertainty']):new Set(['philosophy','reading']);
  const facts=document.facts.filter(f=>{
   const factYear=Number(String(f.date).slice(0,4));
   return Number.isInteger(factYear)&&factYear<=ceiling&&(!explicitYears.length||explicitYears.includes(factYear))&&
    Array.isArray(f.topics)&&f.topics.some(t=>topics.has(t))&&typeof f.excerpt==='string'&&f.excerpt&&typeof f.id==='string';
  }).slice(0,18);
  if(!facts.length)return null;
  const ids=new Set(facts.map(f=>f.id));
  const interpretations=(document.interpretations||[]).filter(i=>Array.isArray(i.evidenceIds)&&i.evidenceIds.length&&i.evidenceIds.every(id=>ids.has(id))).map(i=>({...i,status:'tentative-interpretation'}));
  return {
   answer:'아래 날짜별 원문 발췌를 근거로 답한다. 반복된 관심사와 해석을 구분하고, 타인의 말을 본인의 결심으로 바꾸거나 과거 계획을 성취로 단정하지 않는다. 삶의 목적이 확정됐다는 결론보다 사용자가 확인할 수 있는 후보를 제안한다.',
   evidenceMode:'prepared',agentVerified:false,verification:'original-record-verified',sourceLabel:'미리 확인한 원문 기록',preparedAt:document.preparedAt,
   citations:facts.map(f=>({id:f.id,title:f.title,date:f.date,excerpt:f.excerpt,source:f.source,...(f.url?{url:f.url}:{}),attribution:f.attribution||'사용자의 기록',context:f.context||''})),
   interpretations,
   scope:{selectedYear:year==null?null:ceiling,explicitYears,topics:[...topics]},
   caveats:['이 자료는 원문을 직접 확인한 발췌이며, 완료된 AutoRAG Agent 검색 결과라고 표시하지 않는다.','월간 회고의 반복 문구만으로 관심이 매달 더 깊어졌다고 단정하지 않는다.','캐시에 없는 독서량이나 완독 여부를 추정하지 않는다.']
  };
 };
}
export const getPreparedMemory=createPreparedMemoryReader();
