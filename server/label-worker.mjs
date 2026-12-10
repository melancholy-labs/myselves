import {parentPort,workerData} from 'node:worker_threads';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {createRecordsReader} from './records-index.mjs';
import {labelRecord,loadDaylinesTraits} from './label-engine.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function json(file,fallback){try{return JSON.parse(await readFile(file,'utf8'));}catch(error){if(error.code==='ENOENT')return fallback;throw error;}}
export async function runLabelingJob(data,{loadIndex,loadTraits=loadDaylinesTraits,classify=labelRecord,onProgress=()=>{}}={}){
 const {year,taxonomy,taxonomyHash,basePath,stateDir,overlayFile,id}=data;
 onProgress({stage:'원본 기록 읽는 중',processed:0,total:0});
 const index=await (loadIndex?loadIndex():createRecordsReader({base:basePath,cachePath:join(stateDir,'records-index.json')}).load());
 const traits=await loadTraits(basePath);
 const prior=await json(overlayFile,{records:[]});
 const previous=new Map(prior.records.map(record=>[record.id,record]));
 const target=index.records.filter(record=>year===null||Number(String(record.date||'').slice(0,4))===year);
 // Curated identities stay profile-local; no names are built into the engine or manager.
 const knownNames=[...new Set(index.records.flatMap(record=>record.people||[]))];
 const dictionary=new Map(knownNames.map(name=>[name,{name,aliases:[]}]));
 const years=[...new Set(index.records.map(record=>String(record.date||'').slice(0,4)).filter(value=>/^\d{4}$/.test(value)))];
 for(const entryYear of years){
  const curated=await json(join(basePath,`results/people-${entryYear}/consolidated.json`),{});
  for(const name of Object.keys(curated.confirmed||{}))if(!dictionary.has(name))dictionary.set(name,{name,aliases:[]});
  for(const [alias,person] of Object.entries(curated.alias_rules||{})){
   if(typeof person!=='string'||typeof alias!=='string')continue;
   if(!dictionary.has(person))dictionary.set(person,{name:person,aliases:[]});
   dictionary.get(person).aliases.push(alias);
   // A short nickname can identify multiple known people. Keep each candidate.
   if([...alias].length===2)for(const candidate of dictionary.values())if(candidate.name.split(/[(/·]/)[0].trim().endsWith(alias))candidate.aliases.push(alias);
  }
 }
 const people=[...dictionary.values()].map(person=>({...person,aliases:[...new Set(person.aliases)].sort()})).sort((a,b)=>a.name.localeCompare(b.name));
 const engineHash=hash(await readFile(new URL('./label-engine.mjs',import.meta.url),'utf8'));
 const peopleHash=hash(people),currentIds=new Set(index.records.map(record=>record.id));
 const records=prior.sourceFingerprint===index.fingerprint&&prior.taxonomyHash===taxonomyHash?prior.records.filter(record=>currentIds.has(record.id)):[];
 const merged=new Map(records.map(record=>[record.id,record]));
 const stats={labeled:0,unclassified:0,reviewRequired:0,skipped:0,updated:0,peopleTagged:0,sourceMetadata:0};
 let processed=0,lastProgress=0;
 for(const record of target){
  const trait=record.source==='Daylines'&&record.sourceEntryId?traits.byEntryId?.[record.sourceEntryId]:null;
  const enriched=trait?{...record,sourceValues:trait.sourceValues||[]}:record;
  const inputHash=hash({record:enriched,taxonomyHash,peopleHash,engineHash});
  let annotation=previous.get(record.id);
  if(annotation?.inputHash===inputHash)stats.skipped++;
  else{annotation={...classify(enriched,{taxonomy,people}),inputHash};stats.updated++;}
  merged.set(record.id,annotation);
  if(annotation.categories?.length||annotation.labels?.length)stats.labeled++;else stats.unclassified++;
  if(annotation.reviewRequired)stats.reviewRequired++;
  if(annotation.people?.length)stats.peopleTagged++;
  if(trait?.sourceValues?.length)stats.sourceMetadata++;
  processed++;
  if(processed===target.length||processed%250===0||Date.now()-lastProgress>250){onProgress({stage:'날짜·라벨·인물 연결 중',processed,total:target.length,stats:{...stats}});lastProgress=Date.now();await new Promise(resolve=>setImmediate(resolve));}
 }
 const result={version:1,jobId:id,revision:hash({id,sourceFingerprint:index.fingerprint,taxonomyHash}),sourceFingerprint:index.fingerprint,taxonomyHash,year,records:[...merged.values()],stats,createdAt:new Date().toISOString()};
 onProgress({stage:'완료된 인덱스 저장 중',processed:target.length,total:target.length,stats});
 return result;
}
if(parentPort&&workerData){
 try{
  const result=await runLabelingJob(workerData,{onProgress:progress=>parentPort.postMessage({type:'progress',...progress})});
  await mkdir(dirname(workerData.candidateFile),{recursive:true,mode:0o700});await writeFile(workerData.candidateFile,JSON.stringify(result),{mode:0o600});
  parentPort.postMessage({type:'complete',total:result.stats.updated+result.stats.skipped,stats:result.stats});
 }catch{parentPort.postMessage({type:'error'});}
}
