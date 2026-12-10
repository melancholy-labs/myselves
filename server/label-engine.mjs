import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';

export const MAJOR_CATEGORIES=Object.freeze([
 {id:'family',name:'일상과 가족'},{id:'travel',name:'여행'},{id:'work',name:'멜랑콜리랩스'},
 {id:'people',name:'사람과 만남'},{id:'hobby',name:'취미'},{id:'culture',name:'문화생활'},
].map(Object.freeze));
const labels=[
 ['daily','일상','family',['일상','집안일'],['일상']],
 ['family-time','가족','family',['가족','와이프','아내','남편','부모님','어머니','아버지'],[]],
 ['meal','식사','family',['아침밥','점심','저녁밥','식사'],['밥','식사']],
 ['health','건강','family',['병원','진료','약 복용'],['약','건강']],
 ['sleep','수면','family',['취침','수면'],['잠','수면']],
 ['trip','여행','travel',['여행','나들이'],['여행']],
 ['work-general','업무','work',['업무','프로젝트'],['업무','일']],
 ['development','개발','work',['개발','코드','버그','커밋','PR 리뷰'],[]],
 ['deployment','배포','work',['배포','릴리즈'],[]],
 ['marketing','마케팅','work',['마케팅','광고'],[]],
 ['meeting','회의','work',['회의','미팅'],[]],
 ['social','만남','people',['친구','만났','모임'],['만남']],
 ['drinks','술자리','people',['술자리','술 마셨','술마셨','회식'],['술자리','음주']],
 ['basketball','농구','hobby',['농구'],['농구']],
 ['swimming','수영','hobby',['수영'],['수영']],
 ['exercise','운동','hobby',['운동','러닝','등산'],['운동']],
 ['games','게임·놀이','hobby',['게임'],['놀기','게임']],
 ['culture-general','독서·문화생활','culture',[],['독서 & 문화생활','독서·문화생활','문화생활']],
 ['movies','영화','culture',['영화'],['영화']],
 ['books','독서','culture',['독서','완독','책 읽','책을 읽'],['독서','책']],
 ['philosophy','철학','culture',['철학'],['철학']],
 ['performances','공연','culture',['뮤지컬','연극','공연'],['공연']],
 ['exhibitions','전시','culture',['전시회','미술관'],['전시']],
];
const fail=message=>Object.assign(new Error(message),{code:'LABEL_TAXONOMY_INVALID'});
const cleanString=(value,max=80)=>typeof value==='string'?value.trim().slice(0,max):'';
const normalize=value=>String(value||'').normalize('NFKC').replace(/\s+/g,' ').trim();
const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,24);

/** Stable major IDs are shared across users; the work display name is profile-specific. */
export function defaultTaxonomy({workName='멜랑콜리랩스'}={}){
 return {version:1,majors:MAJOR_CATEGORIES.map(row=>({...row,...(row.id==='work'?{name:cleanString(workName)||row.name}:{})})),labels:labels.map(([id,name,parentId,keywords,sourceValues])=>({id,name,parentId,keywords:[...keywords],sourceValues:[...sourceValues],enabled:true}))};
}
export function validateTaxonomy(config){
 if(!config||typeof config!=='object'||!Array.isArray(config.majors)||!Array.isArray(config.labels))throw fail('대분류와 소분류 목록이 필요합니다.');
 const required=MAJOR_CATEGORIES.map(x=>x.id),ids=config.majors.map(x=>x?.id);
 if(ids.length!==6||new Set(ids).size!==6||required.some(id=>!ids.includes(id)))throw fail('기본 대분류 6개는 유지해야 합니다.');
 const majors=MAJOR_CATEGORIES.map(base=>{
  const item=config.majors.find(x=>x.id===base.id),name=cleanString(item.name);
  if(!name||name.length>60)throw fail('대분류 이름을 확인해주세요.');
  if(base.id!=='work'&&name!==base.name)throw fail('기본 대분류 이름은 유지해야 합니다.');
  return {id:base.id,name};
 });
 if(config.labels.length>200)throw fail('소분류는 200개까지 사용할 수 있습니다.');
 const seen=new Set();
 const normalized=config.labels.map(item=>{
  if(!item||typeof item.id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(item.id)||seen.has(item.id))throw fail('소분류 ID가 올바르지 않거나 중복됩니다.');
  seen.add(item.id);const name=cleanString(item.name);
  if(!name||name.length>60||!required.includes(item.parentId))throw fail('소분류 이름과 대분류를 확인해주세요.');
  if(item.enabled!==undefined&&typeof item.enabled!=='boolean')throw fail('사용 여부가 올바르지 않습니다.');
  const terms=key=>{
   if(item[key]===undefined)return [];
   if(!Array.isArray(item[key])||item[key].length>50||item[key].some(v=>typeof v!=='string'||!v.trim()||v.length>80))throw fail('검색어와 원본 특성은 각각 80자 이하, 50개까지 입력해주세요.');
   return [...new Set(item[key].map(v=>v.trim()))];
  };
  const keywords=terms('keywords'),sourceValues=terms('sourceValues');
  if(!keywords.length&&!sourceValues.length)throw fail('소분류에는 검색어 또는 원본 특성이 필요합니다.');
  return {id:item.id,name,parentId:item.parentId,keywords,sourceValues,enabled:item.enabled!==false};
 });
 return {version:1,majors,labels:normalized};
}
const validDate=value=>{
 const text=String(value||'');if(/^\d{4}-\d{2}$/.test(text))return Number(text.slice(5))>=1&&Number(text.slice(5))<=12?text:null;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return null;const date=new Date(text+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===text?text:null;
};
const escaped=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function termMatch(text,term){
 // Hangul content words allow grammatical suffixes; latin terms have word boundaries.
 if(/^[\x00-\x7f]+$/.test(term)&&/[a-z]/i.test(term))return new RegExp(`(?<![A-Za-z0-9])${escaped(term)}(?![A-Za-z0-9])`,'iu').test(text);
 return text.toLocaleLowerCase().includes(term.toLocaleLowerCase());
}
const sentences=text=>text.split(/\n|(?<=[.!?])\s+/u).map(normalize).filter(Boolean);
const statusOf=text=>{
 if(/취소|안\s*(?:했|갔|봤|읽|함|감)|못\s*(?:했|갔|봤|읽|함|감)|하지\s*않|가지\s*않|보지\s*않/.test(text))return 'negated';
 if(/예정|계획|하고\s*싶|가고\s*싶|보고\s*싶|읽고\s*싶|해야|할\s*것|할까|보자|가자/.test(text))return 'planned';
 if(/완독|다\s*읽|읽기를?\s*마|완료|끝냈/.test(text))return 'completed';
 if(/읽는\s*중|읽고\s*있|보다가|조금\s*읽|보는\s*중/.test(text))return 'in-progress';
 if(/했다|했어|했음|다녀|만났|보았|봤|읽었|마셨|먹었|참석|뛰었|재미있었/.test(text))return 'recorded';
 return 'unknown';
};
const personCache=new WeakMap();
function personMatchers(dictionary){
 if(personCache.has(dictionary))return personCache.get(dictionary);
 const aliases=new Map();
 for(const item of dictionary){const person=typeof item==='string'?{name:item,aliases:[]}:item;if(!person||!person.name)continue;
  for(const alias of [person.name,...(Array.isArray(person.aliases)?person.aliases:[])]){if(typeof alias!=='string'||alias.length<2)continue;if(!aliases.has(alias))aliases.set(alias,new Set());aliases.get(alias).add(person.name);}
 }
 const matchers=[...aliases].map(([alias,names])=>({alias,names,pattern:new RegExp(`(?<![가-힣A-Za-z0-9])${escaped(alias)}(?=$|[^가-힣A-Za-z0-9]|(?:님|씨|형|누나)?(?:이|가|은|는|과|와|랑|하고|에게|를|도|께|한테|의|을)?(?:$|[^가-힣A-Za-z0-9]))`,'u')}));
 personCache.set(dictionary,matchers);return matchers;
}
function personMatches(text,dictionary){
 const found=new Set(),ambiguous=[];
 for(const {alias,names,pattern}of personMatchers(dictionary)){if(!pattern.test(text))continue;if(names.size===1)found.add([...names][0]);else ambiguous.push(alias);}
 return {found:[...found],ambiguous};
}
const roleHonorifics=new Set(['사장','선생','부모','어머','아버','대표','고객','회원','손','하나','예수','부처','주','사모','교수','팀장','회장','원장','감독','기자','작가','편집자','담당자','개발자','매니저','대리','부장','과장','차장','이사','사원','책임','동료','친구','선배','후배','형','누','언니','오빠','누나','동생','아저씨','아주머니','가족','학생','선수','코치','수녀','목사','신부','스님','프로','변호사','의사','한의사','약사','간호사','검사','판사','사장부부']);
function explicitPersonCandidates(text,dictionary,existing){
 const aliases=new Set(personMatchers(dictionary).flatMap(item=>[item.alias,item.alias.replace(/님$/,'')]));
 for(const name of existing){const bare=name.replace(/\s*\(.*\)$/,'');aliases.add(bare);aliases.add(bare.replace(/님$/,''));}
 const candidates=new Map();
 for(const match of text.matchAll(/(?<![가-힣A-Za-z0-9])([가-힣]{2,4})님(?=$|[^가-힣A-Za-z0-9]|(?:께|에게|이|은|과|을|의|도|한테|하고|이랑)(?:$|[^가-힣A-Za-z0-9]))/gu)){
  const stem=match[1],mention=stem+'님';if(roleHonorifics.has(stem)||aliases.has(stem)||aliases.has(mention))continue;
  if(!candidates.has(mention))candidates.set(mention,{mention,method:'explicit-person-mention',confidence:0.5,evidence:sentences(text).find(line=>line.includes(mention))?.slice(0,240)||mention});
 }
 return [...candidates.values()];
}
export function labelRecord(record,{taxonomy=defaultTaxonomy(),people=[]}={}){
 const text=String(record.excerpt||record.text||''),lines=sentences(text),sourceValues=(record.sourceValues||record.traits||[]).filter(v=>typeof v==='string').map(normalize);
 const categories=new Set((record.categories||[]).filter(v=>taxonomy.majors.some(m=>m.name===v)||MAJOR_CATEGORIES.some(m=>m.name===v)));
 const result=[];
 for(const label of taxonomy.labels){if(label.enabled===false)continue;
  const source=label.sourceValues.find(term=>sourceValues.some(value=>value.toLocaleLowerCase()===normalize(term).toLocaleLowerCase()));
  const keyword=label.keywords.find(term=>termMatch(text,term));if(!source&&!keyword)continue;
  const evidence=source?`${record.source||'원본'} 특성: ${source}`:lines.find(line=>termMatch(line,keyword))?.slice(0,240)||keyword;
  const parent=taxonomy.majors.find(m=>m.id===label.parentId);if(!parent)continue;
  categories.add(parent.name);result.push({id:label.id,name:label.name,parentId:label.parentId,method:source?'source-metadata':'keyword',evidence,confidence:source?1:0.65,activityStatus:statusOf(source?text:evidence)});
 }
 const person=personMatches(text,people),existing=(record.people||[]).filter(v=>typeof v==='string');
 const peopleCandidates=explicitPersonCandidates(text,people,existing),candidateLabels=peopleCandidates.map(candidate=>`${candidate.mention} (확인 필요)`);
 const statuses=[...new Set(lines.map(statusOf).filter(s=>s!=='unknown'))];
 const activityStatus=statuses.length>1?'mixed':statuses[0]||'unknown';
 const conversation=['Slack','KakaoTalk','Gmail'].includes(record.source);
 const recordType=conversation?'conversation':activityStatus==='planned'?'plan':/생각|느끼|느꼈|고민|마음|사색/.test(text)&&!['recorded','completed'].includes(activityStatus)?'reflection':['recorded','completed','in-progress'].includes(activityStatus)?'experience':activityStatus==='negated'?'non-event':'unknown';
 const date=validDate(record.date),reviewRequired=!categories.size||!date||person.ambiguous.length>0||peopleCandidates.length>0||activityStatus==='mixed';
 // Only exact text/date duplicates share a candidate key. This does not merge fuzzy events.
 const eventKey=recordType==='experience'&&date?hash(`${date}|${normalize(text)}`):null;
 return {id:record.id,date,categories:[...categories],labels:result,people:[...new Set([...existing,...person.found,...candidateLabels])],peopleCandidates,peopleEvidence:[...person.found.map(name=>({name,method:'known-person-mention',confidence:0.8})),...peopleCandidates.map(candidate=>({name:`${candidate.mention} (확인 필요)`,...candidate}))],ambiguousPeople:person.ambiguous,recordType,activityStatus,eventKey,reviewRequired,sourceValues,tagging:result.some(l=>l.method==='source-metadata')?'원본 특성 기반 · 나머지는 근거 문구로 분류':result.length?'근거 문구 기반 자동 분류':categories.size?'기존 정제 근거 유지':'미분류 · 확인 필요'};
}

/** The source's own track is attached to an entry ID, never spread across its day. */
export async function loadDaylinesTraits(basePath){
 const directory=resolve(basePath,'data/daylines/raw');let files;
 try{files=await readdir(directory);}catch(error){if(error.code==='ENOENT')return {byEntryId:{},entries:[]};throw error;}
 const readArray=async name=>{const data=JSON.parse(await readFile(resolve(directory,name),'utf8'));return Array.isArray(data)?data:Array.isArray(data.entries)?data.entries:Array.isArray(data.data)?data.data:[];};
 const tracks=files.includes('tracks.json')?await readArray('tracks.json'):[];
 const names=new Map(tracks.filter(t=>typeof t.id==='string'&&typeof t.name==='string').map(t=>[t.id,t.name]));
 const entries=[],byEntryId={};
 for(const file of files.filter(n=>/^entries-\d{4}-\d{2}\.json$/.test(n)).sort())for(const entry of await readArray(file)){
  if(typeof entry.id!=='string')continue;const value={entryId:entry.id,date:validDate(entry.date),sourceValues:names.has(entry.track_id)?[names.get(entry.track_id)]:[],text:typeof entry.content==='string'?entry.content:'',parentEntryId:entry.parent_id||null};
  entries.push(value);byEntryId[entry.id]=value;
 }
 return {byEntryId,entries};
}
