import {readFile,writeFile,mkdir,readdir,stat,rename} from 'node:fs/promises';
import {resolve,basename,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {cleanText} from './recap.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const lab=resolve(process.env.AUTORAG_LAB_PATH||resolve(root,'../playground/autorag'));
const VERSION=4;
const hash=s=>createHash('sha256').update(String(s)).digest('hex');
const roots=[['WorkFlowy','data/historical/search/workflowy-daily'],['Notion','data/historical/search/notion-daily'],['Notion','data/notion-monthly/search'],['Notion','data/notion'],['Daylines','data/daylines/documents'],['Slack','data/messengers/slack-transcripts'],['Git','data/git-history/search']];
const categoriesList=['일상과 가족','여행','멜랑콜리랩스','사람과 만남','취미','문화생활'];
const metadata=/^\s*(?:[-*]\s*)?(?:Source|Preserved Raw|Original Snapshot|Origin Lines|Context|Date|Year|Month|Entries|Recorded Days|Timezone|Parent entry|Order|Day status|Created|Modified|Last edited|Exported|Properties|Full source file|Message TS|Workspace|Channel|Coverage):/i;
const sanitize=s=>cleanText(String(s).split('\n').filter(line=>!metadata.test(line)).join('\n'),24000).replace(/(?:sk-[\w.-]{12,}|sume_live_[\w-]+|Bearer\s+[\w.-]+)/g,'[비밀값 생략]');
function dateOf(text){const match=String(text).match(/\b((?:19|20)\d{2})[-.](\d{2})(?:[-.](\d{2}))?/);if(!match)return null;const y=Number(match[1]),m=Number(match[2]),d=match[3]?Number(match[3]):null;if(m<1||m>12||d!==null&&(d<1||d>31))return null;return `${y}-${match[2]}${d!==null?'-'+match[3]:''}`;}
export function splitDocument(text,{source,path=''}={}){
 if(source==='Daylines'&&/^### Entry /m.test(text)){
  const lines=String(text).split('\n');let track='',entry=null;const entries=[];
  for(const line of lines){
   const section=/^## (.+)$/.exec(line),marker=/^### Entry ([\w-]+)/.exec(line);
   if(section){if(entry){entries.push(entry);entry=null;}track=section[1];}
   else if(marker){if(entry)entries.push(entry);entry={entryId:marker[1],track,lines:[]};}
   else if(entry)entry.lines.push(line);
  }
  if(entry)entries.push(entry);
  return entries.map(part=>{const body=part.lines.join('\n'),excerpt=sanitize(body);if(!excerpt)return null;const date=dateOf(body.match(/^Date: (.+)$/m)?.[1]||basename(path));return {id:hash(`Daylines|${part.entryId}`).slice(0,24),source,sourceEntryId:part.entryId,sourceValues:[part.track].filter(Boolean),date,title:`${part.track||'Daylines'} · ${date||'날짜 미기록'}`,excerpt,categories:[],people:[],tagging:'미분류 · 연결된 기존 라벨 없음',_path:path};}).filter(Boolean);
 }
 const heading=String(text).match(/^#\s+(.+)$/m)?.[1]||basename(path,'.md');
 const dated=[...String(text).matchAll(/^##\s+(\d{4}-\d{2}-\d{2}[^\n]*)/gm)];
 const commits=source==='Git'?[...String(text).matchAll(/^## Commit [^\n]+/gm)]:[];
 const markers=dated.length?dated:commits;
 const pieces=markers.length?markers.map((m,i)=>({body:text.slice(m.index,markers[i+1]?.index??text.length),heading:m[0].replace(/^##\s*/,''),date:dated.length?dateOf(m[0]):null})):[{body:text,heading,date:null}];
 return pieces.map((piece,i)=>{
  const explicit=piece.body.match(/^(?:[-*]\s*)?(?:Date|Authored):\s*(\d{4}-\d{2}-\d{2})/m)?.[1];
  const date=piece.date||explicit||dateOf(piece.heading)||dateOf(basename(path));
  const excerpt=sanitize(piece.body);if(!excerpt)return null;
  return {id:hash(`${source}|${path}|${i}`).slice(0,24),date,source,title:sanitize(source==='Git'?piece.body.match(/### Complete sanitized commit message\s+([^\n]+)/)?.[1]||piece.heading:piece.heading).slice(0,160)||`${source} 기록`,excerpt,categories:[],people:[],tagging:'미분류 · 연결된 기존 라벨 없음',_path:path};
 }).filter(Boolean);
}
function sourceOf(e){const text=[e.path,e.source,e.note,e.url].filter(Boolean).join(' ');if(/daylines|Daylines/i.test(text))return 'Daylines';if(/workflowy/i.test(text))return 'WorkFlowy';if(/notion/i.test(text))return 'Notion';if(/slack/i.test(text))return 'Slack';if(/kakao|카카오/i.test(text))return 'KakaoTalk';if(/git-history/i.test(text))return 'Git';return null;}
export function createTagger({events=[],peopleDocument={}}={}){
 const mappings=[];
 for(const event of events)for(const e of event.evidence||[])mappings.push({source:sourceOf(e),date:e.date||event.date,quote:cleanText(e.quote,700),categories:event.categories||[event.category],person:null});
 for(const [name,evidence]of Object.entries(peopleDocument.confirmed||{}))for(const e of evidence)mappings.push({source:sourceOf(e),date:e.date,quote:cleanText(e.quote,700),categories:[],person:name});
 const byMonth=new Map(),undated=[];
 for(const m of mappings){if(m.quote.length<6)continue;const month=String(m.date||'').slice(0,7);if(!month){undated.push(m);continue;}if(!byMonth.has(month))byMonth.set(month,[]);byMonth.get(month).push(m);}
 return record=>{
 const text=`${record.title}\n${record.excerpt}`,categories=new Set(),people=new Set();
 const candidates=[...undated,...(byMonth.get(String(record.date||'').slice(0,7))||[])];
 for(const m of candidates){if(m.source&&m.source!==record.source)continue;if(m.date&&record.date&&!String(m.date).startsWith(record.date)&&!record.date.startsWith(String(m.date)))continue;if(!text.includes(m.quote))continue;for(const c of m.categories)if(c)categories.add(c);if(m.person)people.add(m.person);}
 const {_path,...item}=record;
 return {...item,categories:[...categories],people:[...people],tagging:categories.size||people.size?'기존 이벤트·인물 근거의 날짜와 원문 발췌 연결':'미분류 · 연결된 기존 라벨 없음'};
 };
}
export const tagRecord=(record,options)=>createTagger(options)(record);
async function filesAt(base,prefix,source){let entries;try{entries=await readdir(resolve(base,prefix),{withFileTypes:true});}catch{return [];}const result=[];for(const e of entries){if(e.isSymbolicLink())continue;const path=`${prefix}/${e.name}`;if(e.isDirectory()){if(e.name!=='attachments')result.push(...await filesAt(base,path,source));}else if(e.name.endsWith('.md')){const s=await stat(resolve(base,path));result.push({path,source,size:s.size,mtime:s.mtimeMs});}}return result;}
async function inventory(base){const files=(await Promise.all(roots.map(([source,path])=>filesAt(base,path,source)))).flat();for(const path of ['results/people-2026/consolidated.json','results/year-recap-2026/events.json','data/messengers/kakao/archive.sqlite3','data/messengers/kakao/archive.sqlite3-wal']){try{const s=await stat(resolve(base,path));files.push({path,source:'metadata',size:s.size,mtime:s.mtimeMs});}catch{}}return files.sort((a,b)=>a.path.localeCompare(b.path));}
async function jsonAt(base,path,fallback){try{return JSON.parse(await readFile(resolve(base,path),'utf8'));}catch{return fallback;}}
async function buildIndex(base,files){
 const people=await jsonAt(base,'results/people-2026/consolidated.json',{}),events=await jsonAt(base,'results/year-recap-2026/events.json',{});const records=[],tag=createTagger({peopleDocument:people,events:events.events||[]});
 const historicalSources=new Set();for(const f of files.filter(f=>f.path.includes('historical/search/notion-daily'))){const text=await readFile(resolve(base,f.path),'utf8');for(const match of text.matchAll(/Original Snapshot:\s*.*?(data\/notion\/[^\s]+\.md)/g))historicalSources.add(match[1]);}
 for(const f of files){if(f.source==='metadata'||historicalSources.has(f.path))continue;const text=await readFile(resolve(base,f.path),'utf8');for(const record of splitDocument(text,{source:f.source,path:f.path}))records.push(tag(record));}
 let kakaoUnavailable=false;
 if(files.some(f=>f.path.endsWith('archive.sqlite3'))){try{const {readKakaoGroups}=await import('./kakao-records.mjs');const groups=await readKakaoGroups(resolve(base,'data/messengers/kakao/archive.sqlite3'),{sanitize});for(const record of groups)records.push(tag(record));if(groups.coverage.skippedUnidentifiableChunks)kakaoUnavailable=true;}catch{kakaoUnavailable=true;}}
 records.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||a.id.localeCompare(b.id));
 return {version:VERSION,records,coverage:`수집된 로컬 원문을 날짜별 기록·문서·대화 묶음으로 정리했습니다. 카카오톡은 대화방·날짜 단위로 압축한 발췌 묶음입니다. 라벨은 기존 이벤트·인물 근거의 날짜와 발췌를 연결한 결과입니다. 연결되지 않은 원문은 미분류이며, 개별 문서의 임베딩 완료를 뜻하지 않습니다.${kakaoUnavailable?' 카카오톡 보관함은 읽지 못해 현재 목록에서 제외되어 있습니다.':''}`};
}
export function filterIndex(index,{year=2026,source='',category='',person='',label='',recordType='',q='',offset=0,limit=50}={}){
 const rows=index.records,needle=String(q).trim().toLocaleLowerCase();const filtered=rows.filter(r=>(year===null||Number(String(r.date||'').slice(0,4))===Number(year))&&(!source||r.source===source)&&(!category||r.categories.includes(category))&&(!person||r.people.includes(person))&&(!label||(r.labels||[]).some(item=>item.id===label||item.name===label))&&(!recordType||r.recordType===recordType)&&(!needle||`${r.title} ${r.excerpt}`.toLocaleLowerCase().includes(needle)));
 const unique=key=>[...new Set(rows.flatMap(r=>Array.isArray(r[key])?r[key]:[r[key]]).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'ko'));
 const start=Math.max(0,Math.floor(Number(offset)||0)),size=Math.max(1,Math.min(100,Math.floor(Number(limit)||50)));
 return {items:filtered.slice(start,start+size),total:filtered.length,facets:index.facets??(index.facets={sources:unique('source'),categories:unique('categories'),people:unique('people'),labels:[...new Map(rows.flatMap(r=>r.labels||[]).map(item=>[item.id,{id:item.id,name:item.name,parentId:item.parentId}])).values()],years:[...new Set(rows.map(r=>Number(String(r.date||'').slice(0,4))).filter(y=>y>=1900))].sort((a,b)=>b-a)}),coverage:index.coverage};
}
export function createRecordsReader({base=lab,cachePath=resolve(process.env.MYSELVES_DATA_DIR||resolve(root,'.data'),'records-index.json'),now=Date.now,cacheMs=5000}={}){
 let loaded=null,checked=0,flight=null;
 async function load(){if(loaded&&now()-checked<cacheMs)return loaded;if(flight)return flight;flight=(async()=>{const files=await inventory(base),fingerprint=hash(JSON.stringify([VERSION,base,files]));if(loaded?.fingerprint===fingerprint){checked=now();return loaded;}if(!loaded){const disk=await jsonAt(dirname(cachePath),basename(cachePath),null);if(disk?.version===VERSION&&disk.fingerprint===fingerprint){loaded=disk;checked=now();return loaded;}}
 const index=await buildIndex(base,files);loaded={...index,fingerprint};await mkdir(dirname(cachePath),{recursive:true,mode:0o700});const temp=cachePath+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(loaded),{mode:0o600});await rename(temp,cachePath);checked=now();return loaded;})().finally(()=>{flight=null;});return flight;}
 return {query:async options=>filterIndex(await load(),options),load};
}
const reader=createRecordsReader();
export const loadRecordsIndex=()=>reader.load();
export function mergeLabelOverlay(index,overlay){
 if(!overlay?.revision||overlay.sourceFingerprint!==index.fingerprint)return index;
 return {...index,facets:undefined,records:index.records.map(record=>{const annotation=overlay.records.get(record.id);return annotation?{...record,...annotation,id:record.id,excerpt:record.excerpt,title:record.title,source:record.source,date:record.date,tagging:'소스 특성·분류 규칙으로 정리 · 근거는 라벨에 표시'}:record;}),labelRevision:overlay.revision,coverage:'수집된 원문에 소스 특성과 분류 규칙으로 라벨을 연결했습니다. 미분류·검토 필요 항목은 따로 표시하며, 기록 건수는 실제 활동 횟수와 다릅니다.'};
}
let mergedIndex=null,mergedKey='';
async function labeledIndex(){const index=await reader.load();const {getLabelOverlay}=await import('./label-jobs.mjs');const overlay=await getLabelOverlay();const key=index.fingerprint+'|'+(overlay?.revision||'');if(key!==mergedKey){mergedIndex=mergeLabelOverlay(index,overlay);mergedKey=key;}return mergedIndex;}
export const queryRecords=async options=>filterIndex(await labeledIndex(),options);
export async function lookupTaggedRecords({message='',year=2026}={}){
 if(/왜|이유|의미|어떻게|느꼈|생각|고민|목표|원하는|몇|횟수|개수|얼마나/.test(message)||!/기록|목록|리스트|보여|찾아|모아/.test(message))return null;
 const index=await labeledIndex();const facets=filterIndex(index,{year,limit:1}).facets;
 const persons=facets.people.filter(p=>message.includes(p.replace(/\s*\(.*\)/,''))).sort((a,b)=>b.length-a.length);if(persons.length>1)return null;const person=persons[0];
 const customLabel=(facets.labels||[]).filter(item=>item.name.length>=2&&message.includes(item.name)).sort((a,b)=>b.name.length-a.name.length)[0];
 const topic=['농구','수영','영화','독서','책'].find(word=>message.includes(word));const category=categoriesList.find(name=>message.includes(name))||(topic?(['농구','수영'].includes(topic)?'취미':'문화생활'):undefined);
 if(!person&&!category&&!topic&&!customLabel)return null;
 const result=filterIndex(index,{year,person,category,label:customLabel?.id||'',q:topic||'',limit:30});if(!result.total)return null;
 const label=person||customLabel?.name||topic||category,answer=`${year===null?'전체 기간':year+'년'} 기록에서 ${label} 관련 기록 ${result.total}개를 찾았어. 최근 이야기부터 같이 보자.`;
 const items=result.items.map(r=>({...r,summary:r.excerpt.slice(0,1000),evidence:[{source:r.source,title:r.title,quote:r.excerpt.slice(0,700)}]}));
 return {answer,speechText:answer,matchedCount:result.total,evidence:{citations:items.slice(0,8).map(r=>({title:r.title,date:r.date,source:r.source,excerpt:r.excerpt.slice(0,700)})),summary:answer},card:{type:'events',data:{section:'events',title:'원본 기록 · '+label,sourceLabel:'기존 정제 자료의 근거를 원문에 연결한 로컬 인덱스',items,provenance:{year,coverage:result.coverage},summary:answer}}};
}

/** Annual catalog: all labeled records in scope, including grouped conversations as context. */
export async function getLabeledRecap(recap,{year=2026}={}){
 const index=await labeledIndex();if(!index.labelRevision)return recap;
 const items=[...(recap.items||[])];
 for(const record of index.records){
  if(year!==null&&Number(String(record.date||'').slice(0,4))!==year)continue;
  if(!record.categories?.length)continue;
  items.push({id:'indexed-'+record.id,date:record.date,title:record.title,summary:record.excerpt,categories:record.categories,recordType:record.recordType,activityStatus:record.activityStatus,evidence:[{source:record.source,title:record.title,quote:record.excerpt}],people:record.people});
 }
 return {...recap,items,sourceLabel:'기존 회고와 라벨링된 전체 관련 기록',provenance:{...recap.provenance,labelRevision:index.labelRevision,coverage:'개인 경험·생각과 묶음 대화가 함께 포함됩니다. 계획·타인의 발언은 본인의 실행으로 세지 않습니다.'}};
}
