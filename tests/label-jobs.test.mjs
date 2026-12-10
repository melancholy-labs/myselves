import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,mkdir,writeFile,readFile,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createLabelJobManager} from '../server/label-jobs.mjs';
import {runLabelingJob} from '../server/label-worker.mjs';
import {defaultTaxonomy} from '../server/label-engine.mjs';
const temp=()=>mkdtemp(join(tmpdir(),'myselves-label-'));
class FakeWorker extends EventEmitter{constructor(data){super();this.data=data;this.terminated=false;}async terminate(){this.terminated=true;this.emit('exit',0);}}
const polling=async fn=>{for(let i=0;i<100;i++){const result=await fn();if(result)return result;await new Promise(resolve=>setTimeout(resolve,5));}throw Error('timed out');};
test('job progress is actual, config is locked, and completed candidate publishes atomically',async()=>{
 const stateDir=await temp();let worker;const manager=createLabelJobManager({stateDir,basePath:stateDir,workerFactory:data=>(worker=new FakeWorker(data))});
 try{
  const config=await manager.getConfig();assert.equal(config.majors.length,6);const started=await manager.start();assert.equal(started.status,'running');
  await assert.rejects(manager.saveConfig(config),{code:'LABEL_JOB_BUSY'});await assert.rejects(manager.start(),{code:'LABEL_JOB_BUSY'});
  worker.emit('message',{type:'progress',processed:2,total:4,stats:{updated:2},stage:'분류 중'});assert.equal((await manager.getJob()).percent,50);
  assert.equal((await manager.getOverlay()).records.size,0);
  await writeFile(worker.data.candidateFile,JSON.stringify({jobId:started.id,revision:'r1',records:[{id:'a',labels:[]}],sourceFingerprint:'source1',stats:{updated:4}}),{mode:0o600});
  worker.emit('message',{type:'complete',total:4,stats:{updated:4}});const done=await manager.getJob();assert.equal(done.status,'completed');assert.equal(done.percent,100);assert.equal(worker.terminated,true);
  const overlay=await manager.getOverlay();assert.equal(overlay.records.size,1);assert.equal(overlay.sourceFingerprint,'source1');assert.equal((await stat(join(stateDir,'labeling/overlay.json'))).mode&0o777,0o600);
 }finally{await manager.cancel();await rm(stateDir,{recursive:true,force:true});}
});
test('cancel and late completion keep the last successful index',async()=>{
 const stateDir=await temp();await mkdir(join(stateDir,'labeling'));await writeFile(join(stateDir,'labeling/overlay.json'),JSON.stringify({revision:'old',records:[{id:'old'}]}));let worker;
 const manager=createLabelJobManager({stateDir,basePath:stateDir,workerFactory:data=>(worker=new FakeWorker(data))});
 try{const started=await manager.start();await manager.cancel();await writeFile(worker.data.candidateFile,JSON.stringify({jobId:started.id,revision:'bad',records:[{id:'new'}]}));worker.emit('message',{type:'complete',total:1});assert.equal((await manager.getJob()).status,'canceled');assert.equal((await manager.getOverlay()).revision,'old');}finally{await rm(stateDir,{recursive:true,force:true});}
});
test('interrupted persisted runs become retriable and profiles remain isolated',async()=>{
 const first=await temp(),second=await temp();await mkdir(join(first,'labeling'));await writeFile(join(first,'labeling/job.json'),JSON.stringify({id:'old',status:'running',processed:3,total:8}));
 try{const one=createLabelJobManager({stateDir:first,basePath:first,workerFactory:d=>new FakeWorker(d)}),two=createLabelJobManager({stateDir:second,basePath:second,workerFactory:d=>new FakeWorker(d)});assert.equal((await one.getJob()).status,'interrupted');assert.equal((await two.getJob()).status,'idle');assert.equal((await one.start()).status,'running');await one.cancel();assert.equal((await two.getOverlay()).records.size,0);}finally{await rm(first,{recursive:true,force:true});await rm(second,{recursive:true,force:true});}
});
test('worker skips unchanged records and reprocesses changed input or taxonomy',async()=>{
 const stateDir=await temp();const overlayFile=join(stateDir,'overlay.json');const taxonomy=defaultTaxonomy();let calls=0;
 const index={fingerprint:'s1',records:[{id:'a',date:'2026-01-01',source:'Daylines',sourceEntryId:'entry-a',excerpt:'농구했다',people:[]},{id:'b',date:'2025-01-01',source:'Notion',excerpt:'다른 해',people:[]}]};
 const options={id:'one',year:2026,basePath:stateDir,stateDir,overlayFile,taxonomy,taxonomyHash:'t1'};
 const dependencies={loadIndex:async()=>index,loadTraits:async()=>({byEntryId:{'entry-a':{sourceValues:['농구']}}}),classify:record=>{calls++;assert.deepEqual(record.sourceValues,['농구']);return {id:record.id,categories:['취미'],labels:[],people:[],reviewRequired:false};}};
 try{const first=await runLabelingJob(options,dependencies);assert.equal(first.records.length,1);assert.equal(first.stats.sourceMetadata,1);await writeFile(overlayFile,JSON.stringify(first));const second=await runLabelingJob({...options,id:'two'},dependencies);assert.equal(second.stats.skipped,1);assert.equal(calls,1);index.records[0].excerpt+=' 새 기록';await runLabelingJob({...options,id:'three'},dependencies);assert.equal(calls,2);await runLabelingJob({...options,id:'four',taxonomyHash:'t2'},dependencies);assert.equal(calls,3);}finally{await rm(stateDir,{recursive:true,force:true});}
});
test('actual worker thread indexes a new profile without curated personal data',async()=>{
 const stateDir=await temp(),basePath=join(stateDir,'source');await mkdir(join(basePath,'data/historical/search/workflowy-daily'),{recursive:true});await writeFile(join(basePath,'data/historical/search/workflowy-daily/2026-01.md'),'# 기록\n## 2026-01-02\n농구를 했다.\n');
 const manager=createLabelJobManager({stateDir,basePath});
 try{const job=await manager.start();assert.equal(job.status,'running');const done=await polling(async()=>{const value=await manager.getJob();return value.status!=='running'?value:null;});assert.equal(done.status,'completed');assert.equal(done.total,1);const overlay=await manager.getOverlay();assert.equal(overlay.records.size,1);assert.ok([...overlay.records.values()][0].categories.includes('취미'));assert.equal((await manager.getConfig()).majors.length,6);assert.equal((await manager.getConfig()).majors.find(m=>m.id==='work').name,'일과 업무');}finally{await manager.cancel();await rm(stateDir,{recursive:true,force:true});}
});
test('curated aliases preserve ambiguous short names and unknown profiles do not inherit people',async()=>{
 const stateDir=await temp();await mkdir(join(stateDir,'results/people-2026'),{recursive:true});await writeFile(join(stateDir,'results/people-2026/consolidated.json'),JSON.stringify({confirmed:{김민지:[],박민지:[],정우진:[]},alias_rules:{민지:'김민지',PM:'정우진'}}));
 let received;const options={id:'aliases',year:2026,basePath:stateDir,stateDir,overlayFile:join(stateDir,'missing.json'),taxonomy:defaultTaxonomy(),taxonomyHash:'t'};
 try{await runLabelingJob(options,{loadIndex:async()=>({fingerprint:'x',records:[{id:'r',date:'2026-01-01',people:[],excerpt:'PM과 민지'}]}),loadTraits:async()=>({byEntryId:{}}),classify:(record,{people})=>{received=people;return {id:record.id,labels:[],people:[]};}});assert.ok(received.find(p=>p.name==='김민지').aliases.includes('민지'));assert.ok(received.find(p=>p.name==='박민지').aliases.includes('민지'));assert.ok(received.find(p=>p.name==='정우진').aliases.includes('PM'));}finally{await rm(stateDir,{recursive:true,force:true});}
});
