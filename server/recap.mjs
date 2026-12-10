import {readFile} from 'node:fs/promises';
import {resolve,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const lab=resolve(process.env.AUTORAG_LAB_PATH || fileURLToPath(new URL('../../playground/autorag/',import.meta.url)));
const sourceLabel='기존 기록으로 정리한 2026 회고 · 새 동기화 결과가 아닙니다';
const sectionNames={overview:'올해의 나',family:'가족과 생활',people:'올해 만난 사람들',events:'올해의 장면들',life:'나의 인생 그래프'};
const money=/(?:[₩$€¥]\s*\d[\d,.]*|\d[\d,.]*(?:\s*[천만억])?\s*(?:원|달러|불)(?:\b|(?=[\s.,!?가-힣])))/u;
const excluded=/서로\s*케어|seorocare/i;
const stableId=(type,value)=>`${type}-${createHash('sha256').update(String(value)).digest('hex').slice(0,12)}`;

/** Text-only cards: remove excluded topic and money sentences, contact details and filesystem paths. */
export function cleanText(value,max=1600){
 return String(value??'').replace(/<[^>]*>/g,'').split(/\n|(?<=[.!?])\s+/u).filter(s=>!excluded.test(s)&&!money.test(s)).join(' ')
  .replace(/(?:\/Users\/|\/home\/)[^\s"<>]+/g,'[로컬 기록]')
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[이메일 생략]')
  .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g,'[연락처 생략]').trim().slice(0,max);
}
function safeUrl(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.href:null;}catch{return null;}}
function evidence(items=[]){return items.slice(0,4).map(e=>({source:cleanText(e.source && !String(e.source).startsWith('/')?e.source:'기존 기록',80),title:cleanText(basename(e.path||e.source||'기록'),140),quote:cleanText(e.quote,700),url:safeUrl(e.url),line:Number.isInteger(e.line)?e.line:null})).filter(e=>e.quote);}
function eventItem(e){
 if(excluded.test(`${e.title||''} ${e.summary||''}`))return null;
 const title=cleanText(e.title,180),summary=cleanText(e.summary,1000);
 if(!title||!summary)return null;
 return {id:stableId('event',`${e.date}|${e.title}`),title,summary,date:/^2026-\d{2}-\d{2}$/.test(e.date)?e.date:null,dateLabel:cleanText(e.date_label||e.date,100),categories:(e.categories||[e.category]).map(x=>cleanText(x,60)).filter(Boolean),evidence:evidence(e.evidence),certainty:cleanText(e.certainty||'recorded',60)};
}
function peopleItems(people){
 const family=new Set(people.family_labels||[]);
 return Object.entries(people.confirmed||{}).map(([name,records])=>{
  const clean=records.filter(r=>!excluded.test(`${r.quote||''} ${r.note||''}`)&&cleanText(r.quote));
  if(!clean.length)return null;
  const dates=[...new Set(clean.map(r=>r.date).filter(d=>/^2026-\d{2}-\d{2}$/.test(d)))].sort();
  const ev=evidence(clean);
  return {id:stableId('person',name),name:cleanText(name,100),title:cleanText(name,100),summary:ev[0]?.quote||'기록에서 확인한 만남',context:ev.map(e=>e.quote).join(' · ').slice(0,1200),date:dates.at(-1)||null,dateLabel:dates.length?`${dates[0]}${dates.length>1?' ~ '+dates.at(-1):''}`:'날짜 확인 필요',dates,recordCount:clean.length,recordedDays:dates.length,isFamily:family.has(name),categories:[family.has(name)?'일상과 가족':'사람과 만남'],evidence:ev,contact:null};
 }).filter(Boolean).sort((a,b)=>b.recordedDays-a.recordedDays||a.name.localeCompare(b.name,'ko')).slice(0,160);
}

/** Pure conversion; synthetic fixtures can verify all privacy and display rules. */
export function buildRecap(section,{events:document,people,points}){
 section=({familyLife:'family','family-life':'family','life-curve':'life',graph:'life'})[section]||section;
 if(!sectionNames[section])throw Object.assign(new Error('지원하지 않는 회고 주제입니다.'),{code:'RECAP_INVALID_SECTION'});
 const events=(document.events||[]).map(eventItem).filter(Boolean).slice(0,320);
 const persons=peopleItems(people);
 const counts={};for(const e of events)for(const c of e.categories)counts[c]=(counts[c]||0)+1;
 const cutoff=/^2026-\d{2}-\d{2}$/.test(document.cutoff)?document.cutoff:'2026-12-08';
 const stats={eventCount:events.length,personLabels:persons.length,personCountIsExact:false,categoryCounts:counts,cutoff};
 const provenance={kind:'curated-existing-records',year:2026,cutoff,sourceFiles:['year-recap-2026/events.json','people-2026/consolidated.json','life-curve-2026/points.json'],coverage:'기록에서 확인해 선별한 장면입니다. 모든 사건이나 실제 만남을 빠짐없이 센 결과는 아닙니다.',freshSync:false};
 const result={section,title:sectionNames[section],summary:'',items:[],sourceLabel,provenance,stats};
 if(section==='overview'){
  const categories=document.categories||Object.keys(counts);
  result.items=categories.map(category=>{const matches=events.filter(e=>e.categories.includes(category));if(!matches.length)return null;return {id:stableId('category',category),title:cleanText(category,60),summary:`기록에 남은 ${matches.length}개의 장면`,categories:[category],highlights:[matches[0],matches[Math.floor(matches.length/2)],matches.at(-1)].filter((e,i,a)=>a.findIndex(x=>x.id===e.id)===i),evidence:matches[0].evidence};}).filter(Boolean);
  result.summary=`올해의 기록을 가족과 생활, 사람들과의 만남, 일과 여행, 취미와 문화생활로 펼쳐봤어. ${cutoff.slice(5).replace('-','월 ')}일까지 정리된 ${events.length}개의 장면이 있어. 한 가지로 평가하기보다는, 각 장면을 함께 보면서 네게 어떤 의미였는지 이야기해보자.`;
 }else if(section==='family'){
  result.items=events.filter(e=>e.categories.includes('일상과 가족'));
  result.summary=`가족과 생활에 연결된 ${result.items.length}개의 장면을 모았어. 함께 떠난 여행과 평범한 하루, 오래 기억하고 싶은 순간을 날짜순으로 돌아볼 수 있어.`;
 }else if(section==='people'){
  result.items=persons;
  result.summary=`올해 만났다고 확인된 사람들의 기록을 모았어. 이름과 호칭이 ${persons.length}개 있지만, 이것을 정확한 사람 수나 만남 횟수로 세지는 않았어. 한 사람을 골라 함께했던 장면을 보고 감사 인사를 써볼까?`;
 }else if(section==='events'){
  result.items=events;
  result.summary=`올해의 ${events.length}개 장면을 날짜순으로 펼쳤어. 가족, 여행, 일, 만남, 취미와 문화생활이 어떻게 이어졌는지 살펴보자. 날짜가 불분명한 회고는 표시된 범위로 읽어줘.`;
 }else{
  result.items=(points||[]).map(p=>{const e=eventItem(p);return e&&Number.isFinite(p.score)?{...e,score:Math.max(-5,Math.min(5,p.score)),reason:cleanText(p.reason,1000)}:null;}).filter(Boolean).slice(0,80);
  result.chart={min:-5,max:5,zero:0,interpretation:'기존 사건을 바탕으로 만든 주관적인 회고 해석입니다. 실제 감정 측정이나 정신건강 진단이 아닙니다. 점수에 동의하지 않으면 다르게 이야기해주세요.',points:result.items.map(({id,date,dateLabel,title,score,reason})=>({id,date,dateLabel,title,score,reason}))};
  result.summary='좋았던 순간과 힘들었던 순간을 가운데 0을 기준으로 그려봤어. 이 높낮이는 기록을 읽고 붙인 해석이야. 점을 누르면 왜 그렇게 읽었는지 함께 보고, 네 느낌과 다르면 이야기해줘.';
 }
 return result;
}
export async function getRecap(section='overview'){
 try{
  const paths=['year-recap-2026/events.json','people-2026/consolidated.json','life-curve-2026/points.json'];
  const [events,people,points]=await Promise.all(paths.map(p=>readFile(resolve(lab,'results',p),'utf8').then(JSON.parse)));
  return buildRecap(section,{events,people,points});
 }catch(error){if(error.code==='RECAP_INVALID_SECTION')throw error;throw Object.assign(new Error('기존 회고 자료를 찾지 못했습니다. 로컬 자료 경로를 확인해주세요.'),{code:'RECAP_DATA_UNAVAILABLE'});}
}
