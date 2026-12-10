import test from 'node:test';import assert from 'node:assert/strict';
import {splitLabelValues,labelDraftError,indexingProgress,createLabelingClient} from '../labeling.js';
import {recordsUrl} from '../records.js';
const response=data=>({ok:true,json:async()=>data});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('keywords normalize without changing the fixed taxonomy',()=>{assert.deepEqual(splitLabelValues(' 농구,수영\n농구, '),['농구','수영']);assert.equal(new URL(recordsUrl({label:'hobby-basketball'}),'http://local').searchParams.get('label'),'hobby-basketball');});
test('progress is actual processed/total, and unknown total stays indeterminate',()=>{assert.deepEqual(indexingProgress({status:'running',processed:42,total:100}),{processed:42,total:100,percent:42,indeterminate:false});assert.equal(indexingProgress({status:'running',processed:0,total:0}).indeterminate,true);assert.equal(indexingProgress({processed:500,total:100}).percent,100);});
test('save starts indexing only after config has been persisted',async()=>{
 const calls=[],configs=[],jobs=[];const config={version:1,majors:[{id:'hobby',name:'취미'}],labels:[]};
 const client=createLabelingClient({fetcher:async(url,init)=>{calls.push({url,init});return response(url==='/api/labels'?config:{id:'job',status:'running',processed:0,total:100});},onConfig:c=>configs.push(c),onJob:j=>jobs.push(j),schedule:()=>1,unschedule:()=>{}});
 await client.saveAndStart(config,2025);assert.deepEqual(calls.map(c=>[c.url,c.init.method]),[['/api/labels','PUT'],['/api/indexing','POST']]);assert.equal(JSON.parse(calls[1].init.body).year,2025);assert.equal(configs.length,1);assert.equal(jobs.length,1);client.dispose();
});
test('failed config save keeps draft and never starts a job',async()=>{
 const calls=[],errors=[];const client=createLabelingClient({fetcher:async url=>{calls.push(url);return {ok:false,json:async()=>({error:'진행 중에는 수정할 수 없어요.'})};},onError:(text,meta)=>{if(text)errors.push([text,meta]);}});
 await client.saveAndStart({labels:[]},2026);assert.deepEqual(calls,['/api/labels']);assert.equal(errors[0][1].phase,'save');client.dispose();
});
test('disposing polling cancels requests, not the background job, and ignores late data',async()=>{
 const job=deferred(),calls=[],seen=[];const client=createLabelingClient({fetcher:(url,init)=>{calls.push({url,init});return job.promise;},onJob:j=>seen.push(j)});
 const loading=client.refresh();client.dispose();assert.equal(calls[0].init.signal.aborted,true);job.resolve(response({id:'a',status:'completed'}));await loading;assert.deepEqual(seen,[]);assert.equal(calls.some(c=>c.url.endsWith('/cancel')),false);
});
test('running jobs resume polling and completed jobs refresh records once',async()=>{
 const queue=[],done=[],seen=[];let count=0;const client=createLabelingClient({fetcher:async()=>response(++count===1?{id:'a',status:'running',processed:1,total:2}:{id:'a',status:'completed',processed:2,total:2}),onJob:j=>seen.push(j),onCompleted:j=>done.push(j),schedule:fn=>{queue.push(fn);return queue.length;},unschedule:()=>{}});
 await client.refresh();assert.equal(queue.length,1);await queue.shift()();assert.equal(done.length,1);await client.refresh();assert.equal(done.length,1);assert.equal(seen.at(-1).status,'completed');client.dispose();
});
test('duplicate start clicks and stale poll cannot overwrite a newer mutation',async()=>{
 const jobs=[],seen=[];const client=createLabelingClient({fetcher:(url,init)=>{const d=deferred();jobs.push({url,init,...d});return d.promise;},onJob:j=>seen.push(j),schedule:()=>1,unschedule:()=>{}});
 const poll=client.refresh(),start=client.start(2026);await client.start(2026);assert.equal(jobs.length,2);jobs[1].resolve(response({id:'new',status:'running'}));await start;jobs[0].resolve(response({id:'old',status:'completed'}));await poll;assert.deepEqual(seen.map(j=>j.id),['new']);client.dispose();
});

test('empty or oversized label rules are rejected before saving',()=>{
 assert.match(labelDraftError({name:'러닝',keywords:[],sourceValues:[]}),/하나 이상/);
 assert.equal(labelDraftError({name:'러닝',keywords:['달리기'],sourceValues:[]}), '');
 assert.match(labelDraftError({name:'러닝',keywords:['x'.repeat(81)]}),/80자/);
});
