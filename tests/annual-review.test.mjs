import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createAnnualReviewer,prepareReviewRecords,validateBatchSummary} from '../server/annual-review.mjs';
const evidence=count=>({selection:{eligibleRecords:count},curatedRecap:{items:Array.from({length:count},(_,i)=>({id:'r'+i,title:'사건 '+i,date:`2026-${String(i%12+1).padStart(2,'0')}-01`,summary:'확인된 이야기 '+i,categories:['취미']}))},citations:Array.from({length:count},(_,i)=>({id:'source'+i,recordId:'r'+i,title:'사건 '+i,excerpt:'실제 원문 '+i,source:'fixture'}))});
const summary=records=>({summary:'제공된 기록들을 확인했습니다.',highlights:[{id:records[0].id,summary:'실제 기록에 근거한 장면'}]});
async function done(reviewer,id){for(let i=0;i<1000;i++){const job=reviewer.getJob(id);if(job.status!=='pending')return job;await new Promise(resolve=>setTimeout(resolve,2));}throw Error('timeout');}
const temporary=()=>mkdtemp(join(tmpdir(),'myselves-annual-'));
test('101 and 250 records are all provided, max100 per batch, at most2 model calls concurrent',async()=>{
 for(const count of [101,250]){const stateDir=await temporary();const seen=[],sizes=[];let active=0,max=0;
  const reviewer=createAnnualReviewer({stateDir,summarizeBatch:async({records})=>{active++;max=Math.max(max,active);sizes.push(records.length);seen.push(...records.map(r=>r.id));await new Promise(r=>setTimeout(r,3));active--;return summary(records);}});
  try{const started=await reviewer.lookup({model:'fixture'},evidence(count));assert.equal(started.status,'pending');assert.match(started.jobId,/^annual-/);const result=await done(reviewer,started.jobId);assert.equal(result.status,'ready');assert.equal(seen.length,count);assert.equal(new Set(seen).size,count);assert.ok(sizes.every(n=>n<=100));assert.ok(max<=2);assert.equal(result.evidence.annualReview.processedRecords,count);assert.equal(result.evidence.curatedRecap,undefined);assert.equal(result.evidence.batchSummaries.length,Math.ceil(count/100));assert.match(result.evidence.citations[0].excerpt,/실제 원문/);}finally{await rm(stateDir,{recursive:true,force:true});}
 }
});
test('simultaneous identical lookups share one job and complete cache survives a new reviewer',async()=>{
 const stateDir=await temporary();let calls=0;const summarizeBatch=async({records})=>{calls++;await new Promise(r=>setTimeout(r,5));return summary(records);};
 try{const reviewer=createAnnualReviewer({stateDir,summarizeBatch});const [one,two]=await Promise.all([reviewer.lookup({model:'fixture'},evidence(101)),reviewer.lookup({model:'fixture'},evidence(101))]);assert.equal(one.jobId,two.jobId);await done(reviewer,one.jobId);assert.equal(calls,2);const next=await createAnnualReviewer({stateDir,summarizeBatch}).lookup({model:'fixture'},evidence(101));assert.equal(next.status,'ready');assert.equal(next.cacheHit,true);assert.equal(calls,2);}finally{await rm(stateDir,{recursive:true,force:true});}
});
test('unknown or duplicated highlight IDs fail and never publish a complete answer',async()=>{
 assert.throws(()=>validateBatchSummary({summary:'x',highlights:[{id:'missing',summary:'x'}]},[{id:'known'}]),{code:'ANNUAL_INVALID_CITATION'});
 const stateDir=await temporary();const reviewer=createAnnualReviewer({stateDir,summarizeBatch:async()=>({summary:'x',highlights:[{id:'missing',summary:'x'}]})});
 try{const start=await reviewer.lookup({model:'fixture'},evidence(2));const result=await done(reviewer,start.jobId);assert.equal(result.status,'error');assert.equal(result.processed,0);assert.equal(result.evidence,undefined);}finally{await rm(stateDir,{recursive:true,force:true});}
});
test('successful batches are reused after another batch fails',async()=>{
 const stateDir=await temporary();let fail=true;const calls=[];const summarizeBatch=async({records})=>{calls.push(records[0].id);if(records[0].id==='r100'&&fail)throw Error('fixture failure');return summary(records);};const reviewer=createAnnualReviewer({stateDir,summarizeBatch});
 try{const start=await reviewer.lookup({model:'fixture'},evidence(101));assert.equal((await done(reviewer,start.jobId)).status,'error');fail=false;const second=await reviewer.lookup({model:'fixture'},evidence(101));assert.equal((await done(reviewer,second.jobId)).status,'ready');assert.equal(calls.filter(id=>id==='r0').length,1);assert.equal(calls.filter(id=>id==='r100').length,2);}finally{await rm(stateDir,{recursive:true,force:true});}
});
test('refuses sampled input represented as complete and duplicate IDs',()=>{
 const partial=evidence(101);partial.curatedRecap.items=partial.curatedRecap.items.slice(0,100);assert.throws(()=>prepareReviewRecords(partial),{code:'ANNUAL_INCOMPLETE_INPUT'});
 const duplicate=evidence(2);duplicate.curatedRecap.items[1].id='r0';assert.throws(()=>prepareReviewRecords(duplicate),{code:'ANNUAL_DUPLICATE_ID'});
});

import {mapTransportSummary,summarizeAnnualBatch} from '../server/annual-review.mjs';
test('short transport IDs map back to long originals, known duplicates deduplicate, unknown IDs reject',()=>{
 const rows=[{id:'hash-a-0123456789'},{id:'hash-b-0123456789'}];
 const result=mapTransportSummary({summary:'요약',highlights:[{id:'r2',summary:'B'},{id:'r2',summary:'B 중복'},{id:'r1',summary:'A'}]},rows);
 assert.deepEqual(result.highlights.map(h=>h.id),[rows[1].id,rows[0].id]);
 for(const id of ['r3','hash-a-0123456789','2'])assert.throws(()=>mapTransportSummary({summary:'요약',highlights:[{id,summary:'x'}]},rows),{code:'ANNUAL_INVALID_CITATION'});
});
test('mapper sends all short IDs and retries invalid IDs once under the original signal',async()=>{
 const previous={key:process.env.QWEN_API_KEY,url:process.env.QWEN_BASE_URL};process.env.QWEN_API_KEY='fixture';process.env.QWEN_BASE_URL='https://example.invalid/v1';
 const requests=[],signal=AbortSignal.timeout(5000),records=[{id:'long-original-a',title:'A'},{id:'long-original-b',title:'B'}];
 try{
  const result=await summarizeAnnualBatch({records,model:'qwen3.8-flash',signal,fetchImpl:async(url,init)=>{
   const payload=JSON.parse(init.body);requests.push(payload);assert.equal(init.signal,signal);assert.deepEqual(JSON.parse(payload.messages[1].content).records.map(r=>r.id),['r1','r2']);
   return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({summary:'요약',highlights:[{id:requests.length===1?'bad-id':'r2',summary:'B'}]})}}]}),{status:200});
  }});
  assert.equal(requests.length,2);assert.equal(result.highlights[0].id,'long-original-b');assert.match(requests[1].messages[0].content,/검증이 실패/);
  let calls=0;await assert.rejects(summarizeAnnualBatch({records,model:'qwen3.8-flash',signal,fetchImpl:async()=>{calls++;return new Response(JSON.stringify({choices:[{message:{content:'{"summary":"x","highlights":[{"id":"missing","summary":"x"}]}'}}]}));}}),{code:'ANNUAL_INVALID_CITATION'});assert.equal(calls,2);
 }finally{if(previous.key===undefined)delete process.env.QWEN_API_KEY;else process.env.QWEN_API_KEY=previous.key;if(previous.url===undefined)delete process.env.QWEN_BASE_URL;else process.env.QWEN_BASE_URL=previous.url;}
});
