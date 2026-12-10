import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreparedMemoryReader} from '../server/prepared-memories.mjs';
const facts=[
 {id:'past',date:'2017-01-31',title:'과거',excerpt:'가상의 과거 기록',source:'일기',topics:['desire']},
 {id:'book',date:'2026-07',title:'독서',excerpt:'가상의 독서 기록',source:'회고',topics:['reading']},
 {id:'uncertain',date:'2026-11',title:'불확실성',excerpt:'가상의 고민 기록',source:'회고',topics:['uncertainty']}
];
function reader(){let reads=0;let version=1;const get=createPreparedMemoryReader({inspect:async()=>({mtimeMs:version,size:3}),read:async()=>{reads++;return JSON.stringify({schemaVersion:1,facts,interpretations:[{text:'잠정 해석',evidenceIds:['past','book']} ]});}});return {get,reads:()=>reads,bump:()=>version++};}
test('related prepared evidence is reusable and honestly labelled',async()=>{const r=reader();const e=await r.get({message:'내가 진짜로 원하는게 뭘까?'});assert.equal(e.citations.length,3);assert.equal(e.agentVerified,false);assert.equal(e.verification,'original-record-verified');assert.equal(e.interpretations[0].status,'tentative-interpretation');await r.get({message:'나는 어떻게 살고 싶은걸까?'});assert.equal(r.reads(),1);r.bump();await r.get({message:'내가 진짜 원하는게 뭘까'});assert.equal(r.reads(),2);});
test('past self cannot receive future facts or interpretations',async()=>{const e=await reader().get({message:'나는 어떻게 살고 싶었지?',year:2017});assert.deepEqual(e.citations.map(x=>x.id),['past']);assert.deepEqual(e.interpretations,[]);});
test('explicit years and reading topic constrain evidence',async()=>{const r=reader();assert.deepEqual((await r.get({message:'2026년 철학과 책'})).citations.map(x=>x.id),['book']);assert.deepEqual((await r.get({message:'2017년 나는 어떻게 살고 싶었어?'})).citations.map(x=>x.id),['past']);assert.equal(await r.get({message:'올해 누구를 만났어?'}),null);assert.equal(await r.get({message:'책',year:2015}),null);});
test('missing or malformed private cache falls back to normal retrieval',async()=>{const missing=createPreparedMemoryReader({inspect:async()=>{throw Object.assign(new Error(),{code:'ENOENT'});}});assert.equal(await missing({message:'철학'}),null);const broken=createPreparedMemoryReader({inspect:async()=>({}),read:async()=>'{'});assert.equal(await broken({message:'철학'}),null);});
test('current-year learning narrows evidence but life-direction questions retain history',async()=>{
 const get=createPreparedMemoryReader({inspect:async()=>({mtimeMs:1,size:1}),read:async()=>JSON.stringify({schemaVersion:1,facts:[...facts,{id:'old-book',date:'2017-12',title:'예전 독서',excerpt:'가상의 독서',source:'일기',topics:['reading']}]})});
 for(const message of ['올해 읽은 책과 철학','올 한 해 독서']){
  const result=await get({message,year:null});
  assert.deepEqual(result.citations.map(x=>x.id),['book']);
  assert.deepEqual(result.scope.explicitYears,[2026]);
 }
 const crossYear=await get({message:'올해 철학도 했는데 내가 진짜 원하는 삶은 뭘까?',year:null});
 assert.ok(crossYear.citations.some(x=>x.id==='past'));
 assert.ok(crossYear.citations.some(x=>x.id==='old-book'));
});

test('selected current year excludes older prepared life-direction memories',async()=>{
 const result=await reader().get({message:'내가 진짜 원하는 삶은 뭘까?',year:2026});
 assert.deepEqual(result.citations.map(x=>x.id),['book','uncertain']);
 assert.equal(result.interpretations.length,0);
});
