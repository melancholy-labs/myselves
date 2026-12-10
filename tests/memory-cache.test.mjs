import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMemoryCache} from '../server/memory-cache.mjs';
const evidence={answer:'verified',citations:[{id:'1',excerpt:'source'}]};
async function fixture(t,extra={}){const dir=await mkdtemp(join(tmpdir(),'memory-cache-'));t.after(()=>rm(dir,{recursive:true,force:true}));return {dir,cache:createMemoryCache({cacheDir:dir,getVersion:async()=> 'v1',runAgent:async()=>evidence,...extra})};}
async function done(cache,id){for(let i=0;i<100;i++){const j=cache.getJob(id);if(j.status!=='pending')return j;await new Promise(r=>setTimeout(r,2));}throw Error('job did not finish');}
test('miss returns immediately, duplicate shares job, success persists across instances',async t=>{
 let release,calls=0;const f=await fixture(t,{runAgent:async()=>{calls++;await new Promise(r=>release=r);return evidence;}});
 const [a,b]=await Promise.all([f.cache.lookup({message:' hello '}),f.cache.lookup({message:'hello'})]);assert.equal(a.status,'pending');assert.equal(a.jobId,b.jobId);assert.equal(calls,1);release();assert.equal((await done(f.cache,a.jobId)).status,'ready');
 const next=createMemoryCache({cacheDir:f.dir,getVersion:async()=> 'v1',runAgent:async()=>{throw Error('must not call');}});const hit=await next.lookup({message:'hello'});assert.equal(hit.cacheHit,true);assert.deepEqual(hit.evidence,evidence);
});
test('history, model, sources and corpus version isolate cache',async t=>{
 let version='v1';const {cache}=await fixture(t,{getVersion:async()=>version});let a=await cache.lookup({message:'hello'});await done(cache,a.jobId);
 for(const options of [{history:[{role:'user',content:'different'}]},{model:'other'},{sources:['notion']}]){const j=await cache.lookup({message:'hello',...options});assert.equal(j.status,'pending');await done(cache,j.jobId);}
 version='v2';const changed=await cache.lookup({message:'hello'});assert.equal(changed.status,'pending');await done(cache,changed.jobId);
});
test('one Agent runs at a time, queue is bounded, failures are not cached',async t=>{
 const releases=[];let calls=0,active=0,max=0;const {cache}=await fixture(t,{maxQueued:1,runAgent:async()=>{calls++;active++;max=Math.max(max,active);await new Promise(r=>releases.push(r));active--;if(calls===1)throw Object.assign(Error('/private/key'),{code:'AUTORAG_TIMEOUT'});return evidence;}});
 const a=await cache.lookup({message:'one'}),b=await cache.lookup({message:'two'});await assert.rejects(cache.lookup({message:'three'}),e=>e.code==='AUTORAG_BUSY');assert.equal(calls,1);releases.shift()();const failure=await done(cache,a.jobId);assert.equal(failure.status,'error');assert.equal(JSON.stringify(failure).includes('/private'),false);releases.shift()();await done(cache,b.jobId);assert.equal(max,1);const retried=await cache.lookup({message:'one'});assert.equal(retried.status,'pending');releases.shift()();await done(cache,retried.jobId);
});
test('expiration invalidates disk result and request abort does not cancel shared job',async t=>{
 let clock=100;const {cache,dir}=await fixture(t,{now:()=>clock,ttlMs:10});const controller=new AbortController();controller.abort();const a=await cache.lookup({message:'hi',signal:controller.signal});await done(cache,a.jobId);clock=111;const next=createMemoryCache({cacheDir:dir,getVersion:async()=> 'v1',runAgent:async()=>evidence,now:()=>clock,ttlMs:10});const expired=await next.lookup({message:'hi'});assert.equal(expired.status,'pending');await done(next,expired.jobId);assert.equal(cache.getJob('missing').error.code,'JOB_NOT_FOUND');
});
test('explicit live lookup bypasses a successful cache and exposes actual progress',async t=>{let calls=0;const {cache}=await fixture(t,{runAgent:async({onEvent})=>{calls++;onEvent({type:'trace',stage:'autorag',message:'search started'});return evidence;}});const a=await cache.lookup({message:'hello'});await done(cache,a.jobId);const b=await cache.lookup({message:'hello'},{fresh:true});assert.equal(b.status,'pending');const live=await done(cache,b.jobId);assert.equal(calls,2);assert.equal(live.trace[0].message,'search started');});
