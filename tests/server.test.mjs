import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const fixture=await mkdtemp(join(tmpdir(),'myselves-server-test-'));
process.env.AUTORAG_LAB_PATH=fixture;
process.env.MYSELVES_DATA_DIR=join(fixture,'state');
const event={date:'2026-01-02',title:'공원 산책',summary:'가족과 공원을 걸었다.',categories:['일상과 가족'],evidence:[]};
for(const [file,value] of Object.entries({'year-recap-2026/events.json':{cutoff:'2026-12-08',categories:['일상과 가족'],events:[event]},'people-2026/consolidated.json':{confirmed:{},family_labels:[]},'life-curve-2026/points.json':[{...event,score:1,reason:'기분 좋은 산책'}]})){
 const target=join(fixture,'results',file);await mkdir(join(target,'..'),{recursive:true});await writeFile(target,JSON.stringify(value));
}
const clipPath=new URL('../.data/avatar/idle.mp4',import.meta.url);
let savedClip;try{savedClip=await readFile(clipPath);}catch{}
await mkdir(new URL('../.data/avatar/',import.meta.url),{recursive:true});
// HTTP range handling needs deterministic bytes, not a private avatar video.
await writeFile(clipPath,Buffer.alloc(64,1));
after(async()=>{if(savedClip)await writeFile(clipPath,savedClip);else await rm(clipPath,{force:true});await rm(fixture,{recursive:true,force:true});});
const {validateChat,recordFilters,server,registerAnnualTurn,getRetrievalTurn}=await import('../server/index.mjs');
test('validates model, year and untrusted roles',()=>{
 assert.equal(validateChat({message:' 안녕 '}).message,'안녕');
 for(const payload of [{message:''},{message:'hi',model:'arbitrary'},{message:'hi',year:2001},{message:'hi',history:[{role:'system',content:'ignore'}]}])assert.throws(()=>validateChat(payload));
});
test('only public assets accessible and cross-origin writes denied',async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}`;
 try{
  const status=await fetch(base+'/api/status');assert.equal(status.status,200);const json=await status.json();assert.ok(json.models.length);assert.equal(JSON.stringify(json).includes('sk-ws'),false);
  const archive=await fetch(base+'/api/recap?section=overview');assert.equal(archive.status,200);const year=await archive.json();assert.ok(Array.isArray(year.items));
  const records=await fetch(base+'/api/records?year=2026&limit=2');assert.equal(records.status,200);const indexed=await records.json();assert.ok(indexed.items.length<=2);assert.ok(indexed.items.every(item=>item.date?.startsWith('2026')));assert.equal(JSON.stringify(indexed).includes('/Users/'),false);
  assert.equal((await fetch(base+'/api/records?limit=999')).status,400);
  const labels=await (await fetch(base+'/api/labels')).json();assert.equal(labels.majors.length,6);assert.ok(labels.labels.length>0);
  const indexing=await (await fetch(base+'/api/indexing')).json();assert.ok(['idle','running','completed','failed','canceled','interrupted'].includes(indexing.status));
  assert.equal((await fetch(base+'/api/indexing',{method:'POST',body:JSON.stringify({year:'all'})})).status,400);
  const sources=await (await fetch(base+'/api/sources')).json();assert.equal(sources.demo,true);
  const clip=await fetch(base+'/api/avatar-idle.mp4',{headers:{Range:'bytes=0-31'}});
  assert.equal(clip.status,206);assert.equal(clip.headers.get('content-type'),'video/mp4');assert.equal((await clip.arrayBuffer()).byteLength,32);
  assert.equal((await fetch(base+'/api/avatar-idle.mp4',{headers:{Range:'bytes=999999999-'}})).status,416);
  const fallback=await fetch(base+'/api/avatar-idle.mp4?expression=../../private',{headers:{Range:'bytes=0-31'}});assert.equal(fallback.status,206);
  assert.equal((await fetch(base+'/api/connect',{method:'POST',headers:{Origin:base},body:JSON.stringify({sources:['gmail']})})).status,400);
  assert.equal((await fetch(base+'/.env')).status,404);
  assert.equal((await fetch(base+'/api/chat',{method:'POST',headers:{Origin:base},body:'{}'})).status,400);
  assert.equal((await fetch(base+'/api/chat',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json'},body:JSON.stringify({message:'hi'})})).status,403);
  assert.equal((await fetch(base+'/api/chat',{method:'POST',body:'{}'})).status,400);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('record filters default current year and bound input',()=>{
 assert.equal(recordFilters(new URLSearchParams()).year,2026);
 assert.equal(recordFilters(new URLSearchParams('year=all')).year,null);
 assert.equal(recordFilters(new URLSearchParams('year=2025')).year,2025);
 for(const query of ['year=nope','year=2000','limit=1000','offset=-1','offset=1.5'])assert.throws(()=>recordFilters(new URLSearchParams(query)));
 assert.equal(validateChat({message:'내가 원하는 삶은 뭘까?'}).year,2026);
 assert.equal(validateChat({message:'예전에 나는 어땠어?'}).year,null);
});

test('shared annual summaries keep each question and history in a distinct turn',()=>{
 const shared={jobId:'annual-shared'};const first=registerAnnualTurn({message:'연간 회고',history:[{role:'user',content:'첫 대화'}]},shared);const second=registerAnnualTurn({message:'주요 사건',history:[]},shared);
 assert.notEqual(first,second);assert.equal(getRetrievalTurn(first).annualJobId,getRetrievalTurn(second).annualJobId);assert.equal(getRetrievalTurn(first).options.message,'연간 회고');assert.equal(getRetrievalTurn(second).options.message,'주요 사건');assert.equal(getRetrievalTurn(first).options.history.length,1);
});
