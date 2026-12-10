/** Deterministic goal-to-record links. These are evidence labels, not achievement judgments. */
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {loadRecordsIndex,mergeLabelOverlay} from './records-index.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const stateDir=resolve(process.env.MYSELVES_DATA_DIR||join(root,'.data'));
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const VERSION=4;
const allowed=new Set(['Notion','Daylines']);
const labels={declaration:'목표',effort:'목표를 위한 노력',planned:'계획',ambiguous:'확인 필요'};
const declarations=/목표|잘하고\s*싶|잘하기|되고\s*싶|되기|하고\s*싶|벌어\s*보|벌고\s*싶|키우고\s*싶|싶(?:다|어|었)|지향/;
const plans=/할\s*일|해야\s*할|해야\s*한|할\s*예정|할\s*계획|예정|계획|해보자|해보기|가기(?:\s|$)|챙기기|늘리기|개선하기|만들기|연습하기|공부하기|요청드리기|올리기|제공해드려야|드려야|할 장표/;
const negations=/못\s*(?:했|하|갔|가|해)|하지\s*못|안\s*(?:했|하|갔|해)|쉬었|취소|미뤘|미루|그만|중단|실패|탈락|아쉽|부족|어렵|힘들|싶지\s*않/;
const actions=/했(?:다|음|고|어)|했다|해봤|갔다|다녀|완료|연습했|훈련했|배웠|배우고|읽었|썼|올렸|게시했|발행했|출시|배포|개발\s*진행|구현|해결|운동|수영|농구|러닝|산책|등반|여행|함께\s*(?:먹|보냈|놀)|만들었|진행했|촬영했|강연했|발표했/;
const quotedActor=/아들|딸|아이(?:가|는|의)|친구(?:가|는|의)|직원(?:이|은|의)|아내(?:가|는|의)|와이프(?:가|는|의)|어머니(?:가|는|의)|엄마(?:가|는|의)|아버지(?:가|는|의)|그(?:가|는)|누나(?:가|는|의)/;
const plain=value=>String(value??'').replace(/(?:sk-[\w.-]{12,}|sume_live_[\w-]+|Bearer\s+[\w.-]+)/g,'[비밀값 생략]').replace(/\s+/g,' ').trim();
function strings(value){return Array.isArray(value)?[...new Set(value.filter(x=>typeof x==='string').map(x=>x.trim()).filter(x=>x&&x.length<=100))].slice(0,80):[];}
export function normalizeGoalProfile(profile){
 if(profile?.schemaVersion!==1||!Array.isArray(profile.goals))return {schemaVersion:1,goals:[]};
 const seen=new Set();return {schemaVersion:1,goals:profile.goals.slice(0,30).flatMap(goal=>{
  if(!goal||!/^[-a-z0-9_]{1,80}$/i.test(goal.id||'')||seen.has(goal.id)||typeof goal.title!=='string'||!goal.title.trim())return [];
  const matchAny=strings(goal.matchAny),matchAll=Array.isArray(goal.matchAll)?goal.matchAll.slice(0,5).map(strings).filter(g=>g.length):[];
  if(!matchAny.length&&!matchAll.length)return [];seen.add(goal.id);
  return [{id:goal.id,title:plain(goal.title).slice(0,200),description:plain(goal.description).slice(0,400),year:Number.isInteger(goal.year)?goal.year:null,matchAny,matchAll,effortTerms:strings(goal.effortTerms),excludeTerms:strings(goal.excludeTerms),familyGoal:goal.familyGoal===true}];
 })};
}
function inYear(record,year){return /^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/.test(record.date||'')&&Number(record.date.slice(0,4))===year;}
function eligible(record,year){return allowed.has(record.source)&&inYear(record,year)&&!/^#?\s*Daylines conversation:|^#?\s*(?:AI|assistant)\s*(?:conversation|대화)/i.test(record.excerpt||'');}
function windows(text,terms){
 const indexes=[];for(const term of terms){let from=0;while(from<text.length){const at=text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase(),from);if(at<0)break;indexes.push(at);from=at+Math.max(1,term.length);}}
 indexes.sort((a,b)=>a-b);const result=[];let priorEnd=-1;
 for(const at of indexes){
  if(at<priorEnd)continue;
  let start=Math.max(0,at-95),end=Math.min(text.length,at+185);
  const before=text.slice(start,at),after=text.slice(at,end);
  const boundaries=[...before.matchAll(/(?:[.!?]\s+|\s[-•]\s+|\s\d+\.\s+)/g)];
  if(boundaries.length){const last=boundaries.at(-1);start+=last.index+last[0].length;}
  const next=/(?:[.!?](?:\s|$)|\s[-•]\s+)/.exec(after);if(next)end=at+next.index+(after[next.index]===' '?0:1);
  if(end<=at)end=Math.min(text.length,at+100);
  const excerpt=text.slice(start,end).trim();if(excerpt){result.push({excerpt,offset:at});priorEnd=end;}
 }
 return result;
}
function classify(excerpt,goal,record){
 if(negations.test(excerpt))return 'ambiguous';
 if(!goal.familyGoal&&quotedActor.test(excerpt)&&!/나(?:는|의|도|랑)|내가|직접|함께|같이/.test(excerpt))return 'ambiguous';
 if(declarations.test(excerpt))return 'declaration';
 if(plans.test(excerpt)&&!/완료|했다|했음|다녀왔다|연습했다|출시했다/.test(excerpt))return 'planned';
 if(/고민중|생각중|해야한다|해야 한다|만들어야|할까/.test(excerpt))return 'planned';
 if(goal.effortTerms.length?goal.effortTerms.some(t=>excerpt.includes(t)):actions.test(excerpt))return 'effort';
 return 'ambiguous';
}
export function buildGoalEvidence(index,profile,{year=2026}={}){
 if(!Number.isInteger(year)||year<1900||year>2200)throw new Error('유효한 연도를 선택해주세요.');
 const normalized=normalizeGoalProfile(profile),records=Array.isArray(index?.records)?index.records:[];
 const eligibleRecords=records.filter(r=>eligible(r,year)),matchedRecords=new Set();
 const goals=normalized.goals.filter(g=>g.year===null||g.year===year).map(goal=>{
  const evidence=[];const dedup=new Set();
  const terms=[...new Set([...goal.matchAny,...goal.matchAll.flat()])];
  for(const record of eligibleRecords){
   const text=plain(record.excerpt);if(!text)continue;
   for(const found of windows(text,terms)){
    const excerpt=found.excerpt,lower=excerpt.toLocaleLowerCase();
    if(goal.excludeTerms.some(t=>lower.includes(t.toLocaleLowerCase())))continue;
    if(goal.matchAny.length&&!goal.matchAny.some(t=>lower.includes(t.toLocaleLowerCase())))continue;
    if(goal.matchAll.some(group=>!group.some(t=>lower.includes(t.toLocaleLowerCase()))))continue;
    const kind=classify(excerpt,goal,record),key=hash([record.source,record.date,excerpt,kind]);if(dedup.has(key))continue;dedup.add(key);matchedRecords.add(record.id);
    evidence.push({id:hash([goal.id,record.id,found.offset]).slice(0,24),recordId:record.id,date:record.date,source:record.source,title:plain(record.title).slice(0,160),excerpt,kind,label:labels[kind],matchedTerms:terms.filter(t=>lower.includes(t.toLocaleLowerCase())),sourceValues:strings(record.sourceValues),people:strings(record.people).filter(name=>excerpt.includes(name)),recordLabels:(record.labels||[]).map(l=>({id:l.id,name:l.name})).filter(l=>l.id&&l.name),assessment:'not_assessed'});
   }
  }
  evidence.sort((a,b)=>b.date.localeCompare(a.date)||a.recordId.localeCompare(b.recordId)||a.id.localeCompare(b.id));
  const counts={declaration:0,effort:0,planned:0,ambiguous:0,total:evidence.length};for(const item of evidence)counts[item.kind]++;
  return {id:goal.id,title:goal.title,description:goal.description,counts,evidence,assessment:'not_assessed'};
 });
 return {year,configured:goals.length>0,goals,coverage:{scannedRecords:records.length,eligibleRecords:eligibleRecords.length,matchedRecords:matchedRecords.size,sourceCounts:eligibleRecords.reduce((a,r)=>(a[r.source]=(a[r.source]||0)+1,a),{}),includedSources:['Daylines','Notion'],excludedSources:['KakaoTalk','Slack','Git','WorkFlowy','AI conversations'],unmatchedGoalIds:goals.filter(g=>!g.evidence.length).map(g=>g.id)},notice:'목표와 연결될 수 있는 개인 기록을 모았습니다. 기록 수는 활동 횟수나 목표 달성률이 아니며, 계획·부정·타인 관련 표현은 별도로 표시합니다.'};
}
export function createGoalEvidenceReader({profilePath=join(stateDir,'goal-profile.json'),cacheDir=join(stateDir,'goal-evidence'),loadRecords=loadRecordsIndex,loadOverlay=async()=>{const {getLabelOverlay}=await import('./label-jobs.mjs');return getLabelOverlay();},read=readFile}={}){
 let memory=new Map();
 return async function getGoals({year=2026}={}){
  if(!Number.isInteger(year)||year<1900||year>2200)throw new Error('유효한 연도를 선택해주세요.');
  let profile;try{profile=JSON.parse(await read(profilePath,'utf8'));}catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;profile={schemaVersion:1,goals:[]};}
  const normalized=normalizeGoalProfile(profile);
  if(!normalized.goals.length)return {...buildGoalEvidence({records:[]},normalized,{year}),cached:false};
  const index=await loadRecords(),overlay=await loadOverlay(),labeled=mergeLabelOverlay(index,overlay);
  const key=hash([VERSION,year,normalized,index.fingerprint||hash(index.records),labeled.labelRevision||null]);
  if(memory.has(key))return {...memory.get(key),cached:true};
  const file=join(cacheDir,`${year}-${key}.json`);try{const saved=JSON.parse(await read(file,'utf8'));if(saved.key===key&&saved.version===VERSION&&saved.result?.year===year){memory.set(key,saved.result);return {...saved.result,cached:true};}}catch{}
  const result=buildGoalEvidence(labeled,normalized,{year});memory.clear();memory.set(key,result);
  await mkdir(cacheDir,{recursive:true,mode:0o700});const temp=file+'.'+randomUUID();await writeFile(temp,JSON.stringify({version:VERSION,key,result}),{mode:0o600});await rename(temp,file);
  return {...result,cached:false};
 };
}
export const getGoalEvidence=createGoalEvidenceReader();
