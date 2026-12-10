import test from 'node:test';import assert from 'node:assert/strict';import {watchRetrieval} from '../retrieval.js';
const ok=data=>({ok:true,json:async()=>data});
function timers(){const tasks=new Map();let id=0;return {tasks,schedule(fn,ms){tasks.set(++id,{fn,ms});return id;},unschedule(key){tasks.delete(key);}};}
test('pending polls every three seconds and ready completes only once',async()=>{
 const t=timers();let calls=0,result;const watcher=watchRetrieval('job x',{...t,fetchImpl:async url=>{assert.equal(url,'/api/retrieval?jobId=job%20x');return ok(++calls===1?{status:'pending'}:{status:'ready',answer:'완료',evidenceMode:'agent-live'});},onReady:data=>result=data,onError:()=>assert.fail()});
 let task=[...t.tasks.values()].find(x=>x.ms===3000);await task.fn();assert.equal(result,undefined);task=[...t.tasks.values()].filter(x=>x.ms===3000).at(-1);await task.fn();assert.equal(result.answer,'완료');watcher.cancel();
});
test('three-minute deadline aborts pending network and produces a retryable message',async()=>{
 const t=timers();let error,signal;watchRetrieval('job',{...t,fetchImpl:async(_,{signal:s})=>{signal=s;return new Promise(()=>{});},onReady:()=>assert.fail(),onError:text=>error=text});
 [...t.tasks.values()].find(x=>x.ms===3000).fn();[...t.tasks.values()].find(x=>x.ms===180000).fn();assert.equal(signal.aborted,true);assert.match(error,/다시 질문/);
});
test('cancel ignores late ready response',async()=>{
 const t=timers();let resolve,ready=false;const job=watchRetrieval('job',{...t,fetchImpl:()=>new Promise(r=>resolve=r),onReady:()=>ready=true,onError:()=>assert.fail()});
 const request=[...t.tasks.values()].find(x=>x.ms===3000).fn();job.cancel();resolve(ok({status:'ready',answer:'늦은 결과'}));await request;assert.equal(ready,false);
});
test('error response stays human-readable and never leaks server codes',async()=>{
 const t=timers();let error;watchRetrieval('job',{...t,fetchImpl:async()=>ok({status:'error',error:'SECRET_INTERNAL_CODE'}),onReady:()=>assert.fail(),onError:text=>error=text});await [...t.tasks.values()].find(x=>x.ms===3000).fn();assert.doesNotMatch(error,/SECRET/);assert.match(error,/다시 시도/);
});
test('pending state exposes queue, stage and elapsed time without dropping trace updates',async()=>{
 const t=timers(),states=[],traces=[];const data={status:'pending',queued:true,stage:'waiting',elapsedSeconds:12,trace:[{stage:'autorag',message:'checking'}]};const watcher=watchRetrieval('job',{...t,fetchImpl:async()=>ok(data),onReady:()=>assert.fail(),onError:()=>assert.fail(),onState:value=>states.push(value),onProgress:value=>traces.push(value)});
 await [...t.tasks.values()].find(x=>x.ms===3000).fn();assert.equal(states[0].queued,true);assert.equal(states[0].elapsedSeconds,12);assert.equal(states[0].stage,'waiting');assert.deepEqual(traces[0],data.trace);watcher.cancel();
});
