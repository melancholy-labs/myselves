import {Worker} from 'node:worker_threads';
import {readFile,writeFile,mkdir,rename,unlink} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {defaultTaxonomy,validateTaxonomy} from './label-engine.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const fail=(code,message,status=400)=>Object.assign(new Error(message),{code,status});
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const emptyStatus=()=>({id:null,status:'idle',year:null,stage:'대기',processed:0,total:0,percent:0,stats:{},error:null});
async function readJson(file,fallback){try{return JSON.parse(await readFile(file,'utf8'));}catch(error){if(error.code==='ENOENT')return fallback;throw error;}}
async function atomicJson(file,value){await mkdir(dirname(file),{recursive:true,mode:0o700});const temporary=file+'.'+randomUUID()+'.tmp';try{await writeFile(temporary,JSON.stringify(value),{mode:0o600});await rename(temporary,file);}finally{await unlink(temporary).catch(()=>{});}}

/** Each app/profile has one owner; no work starts on import or config read. */
export function createLabelJobManager({
 stateDir=process.env.MYSELVES_DATA_DIR||resolve(root,'.data'),
 basePath=process.env.AUTORAG_LAB_PATH||resolve(root,'../playground/autorag'),
 workerFactory=data=>new Worker(new URL('./label-worker.mjs',import.meta.url),{workerData:data}),
 now=()=>new Date().toISOString(),
}={}){
 stateDir=resolve(stateDir);basePath=resolve(basePath);
 const dir=join(stateDir,'labeling'),configFile=join(dir,'taxonomy.json'),statusFile=join(dir,'job.json'),overlayFile=join(dir,'overlay.json');
 let status=emptyStatus(),config,overlay=null,overlayMap=null,worker=null,tail=Promise.resolve();
 const serialize=fn=>{const result=tail.then(fn);tail=result.catch(()=>{});return result;};
 const ready=(async()=>{
  const existing=await readJson(configFile,null);
  if(existing)config=validateTaxonomy(existing);
  else{const currentRecap=await readJson(join(basePath,'results/year-recap-2026/events.json'),{});const legacyWork=defaultTaxonomy().majors.find(item=>item.id==='work').name;const hasLegacyWork=(currentRecap.categories||[]).includes(legacyWork)||(currentRecap.events||[]).some(event=>(event.categories||[event.category]).includes(legacyWork));config=defaultTaxonomy({workName:hasLegacyWork?legacyWork:'일과 업무'});}
  status=await readJson(statusFile,emptyStatus());
  if(status.status==='running'){status={...status,status:'interrupted',stage:'이전 작업이 중단됐어요. 다시 시작할 수 있어요.',error:null,finishedAt:now()};await atomicJson(statusFile,status);}
 })();
 const copyStatus=()=>structuredClone(status);
 async function persist(){await atomicJson(statusFile,status);}
 async function readOverlay(){if(!overlay)overlay=await readJson(overlayFile,{revision:null,records:[],stats:{}});return overlay;}
 async function stopWorker(instance){try{await instance?.terminate();}catch{}}
 function attach(instance,id,candidateFile){
  instance.on('message',message=>{void serialize(async()=>{
   if(worker!==instance||status.id!==id||status.status!=='running')return;
   if(message.type==='progress'){
    const total=Math.max(0,Number(message.total)||0),processed=Math.max(0,Math.min(total,Number(message.processed)||0));
    status={...status,stage:String(message.stage||'기록 분류 중').slice(0,160),total,processed,percent:total?Math.min(99,Math.floor(processed/total*100)):0,stats:message.stats||status.stats,updatedAt:now()};await persist();return;
   }
   if(message.type==='complete'){
    // The worker only writes a candidate; cancellation and commit are serialized here.
    const candidate=await readJson(candidateFile,null);
    if(!candidate||candidate.jobId!==id||!Array.isArray(candidate.records))throw fail('LABEL_OUTPUT_INVALID','완료된 인덱스를 확인하지 못했어요.',500);
    await rename(candidateFile,overlayFile);overlay=candidate;overlayMap=null;
    status={...status,status:'completed',stage:'인덱싱 완료',processed:message.total,total:message.total,percent:100,stats:message.stats||{},finishedAt:now(),revision:candidate.revision,error:null};worker=null;await persist();await stopWorker(instance);return;
   }
   if(message.type==='error')throw fail('LABEL_WORKER_FAILED','기록 분류 중 오류가 발생했어요. 다시 시작해주세요.',500);
  }).catch(error=>void serialize(async()=>{
   if(worker!==instance||status.id!==id||status.status!=='running')return;
   worker=null;status={...status,status:'failed',stage:'인덱싱 실패',error:{code:error.code||'LABEL_FAILED',message:'기록을 정리하지 못했어요. 다시 시작해주세요.'},finishedAt:now()};await persist();await stopWorker(instance);await unlink(candidateFile).catch(()=>{});
  }).catch(()=>{}));});
  instance.on('error',()=>void serialize(async()=>{if(worker!==instance||status.status!=='running')return;worker=null;status={...status,status:'failed',stage:'작업 실행 실패',error:{code:'LABEL_WORKER_FAILED',message:'인덱싱 작업을 실행하지 못했어요. 다시 시작해주세요.'},finishedAt:now()};await persist();await unlink(candidateFile).catch(()=>{});}).catch(()=>{}));
  instance.on('exit',code=>void serialize(async()=>{if(worker!==instance||status.status!=='running')return;worker=null;status={...status,status:'failed',stage:'작업 중단',error:{code:'LABEL_WORKER_EXIT',message:'인덱싱 작업이 중단됐어요. 다시 시작해주세요.'},finishedAt:now()};await persist();await unlink(candidateFile).catch(()=>{});}).catch(()=>{}));
 }
 return {
  async getConfig(){await ready;return structuredClone(config);},
  async saveConfig(value){await ready;return serialize(async()=>{if(worker)throw fail('LABEL_JOB_BUSY','인덱싱이 끝난 뒤 라벨을 변경해주세요.',409);const next=validateTaxonomy(value);await atomicJson(configFile,next);config=next;return structuredClone(config);});},
  async start({year=2026}={}){await ready;return serialize(async()=>{
   if(worker)throw fail('LABEL_JOB_BUSY','인덱싱이 이미 진행 중이에요.',409);
   if(year!==null&&(!Number.isInteger(year)||year<1900||year>2100))throw fail('LABEL_INVALID_YEAR','올바른 연도를 선택해주세요.');
   await atomicJson(configFile,config);
   const id=randomUUID(),candidateFile=join(dir,`candidate-${id}.json`);
   status={...emptyStatus(),id,status:'running',year,stage:'원본 기록 준비 중',startedAt:now(),updatedAt:now(),taxonomyRevision:digest(config)};await persist();
   try{worker=workerFactory({id,year,basePath,stateDir,candidateFile,overlayFile,taxonomy:config,taxonomyHash:digest(config)});attach(worker,id,candidateFile);}
   catch{worker=null;status={...status,status:'failed',stage:'작업 실행 실패',finishedAt:now(),error:{code:'LABEL_WORKER_FAILED',message:'인덱싱 작업을 실행하지 못했어요.'}};await persist();}
   return copyStatus();
  });},
  async getJob(){await ready;await tail;return copyStatus();},
  async cancel(){await ready;return serialize(async()=>{
   if(!worker)return copyStatus();const instance=worker;worker=null;status={...status,status:'canceled',stage:'인덱싱 중단됨',finishedAt:now(),error:null};await persist();await stopWorker(instance);await unlink(join(dir,`candidate-${status.id}.json`)).catch(()=>{});return copyStatus();
  });},
  async getOverlay(){await ready;await tail;const value=await readOverlay();return {revision:value.revision,records:overlayMap??(overlayMap=new Map(value.records.map(r=>[r.id,r]))),stats:value.stats||{},sourceFingerprint:value.sourceFingerprint,taxonomyHash:value.taxonomyHash};},
 };
}
let singleton;
const manager=()=>singleton??=createLabelJobManager();
export const getLabelConfig=()=>manager().getConfig();
export const saveLabelConfig=value=>manager().saveConfig(value);
export const startLabelJob=options=>manager().start(options);
export const getLabelJob=()=>manager().getJob();
export const cancelLabelJob=()=>manager().cancel();
export const getLabelOverlay=()=>manager().getOverlay();
