import test from 'node:test';
import assert from 'node:assert/strict';
import {recordsUrl,mergeRecords,createRecordsLoader} from '../records.js';
const response=data=>({ok:true,json:async()=>data});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('record filters default to current year and explicit all/history stay distinct',()=>{
 assert.equal(new URL(recordsUrl(),'http://local').searchParams.get('year'),'2026');
 const query=new URL(recordsUrl({year:null,person:'김 가람',q:'농구 & 친구',category:'취미'},50),'http://local').searchParams;
 assert.equal(query.get('year'),'all');assert.equal(query.get('person'),'김 가람');assert.equal(query.get('q'),'농구 & 친구');assert.equal(query.get('offset'),'50');assert.equal(query.get('limit'),'50');
 assert.equal(new URL(recordsUrl({year:2025}),'http://local').searchParams.get('year'),'2025');
});
test('pagination deduplicates records without changing existing order',()=>{
 const first=[{id:'a'},{id:'b'}];assert.deepEqual(mergeRecords(first,[{id:'b'},{id:'c'},{id:'c'}]).map(x=>x.id),['a','b','c']);assert.equal(first.length,2);
});
test('filter change aborts old request and ignores response even when fetch ignores abort',async()=>{
 const jobs=[],data=[];const loader=createRecordsLoader({fetcher:(url,{signal})=>{const job=deferred();jobs.push({...job,url,signal});return job.promise;},onData:value=>data.push(value)});
 const old=loader.load({year:2026,person:'A'});const current=loader.load({year:2025,person:'B'});assert.equal(jobs[0].signal.aborted,true);
 jobs[1].resolve(response({items:[{id:'new'}],total:1}));await current;jobs[0].resolve(response({items:[{id:'old'}],total:1}));await old;
 assert.equal(data.length,1);assert.equal(data[0].items[0].id,'new');
});
test('load more uses actual page offset, ends on empty page, and retry keeps previous page',async()=>{
 const urls=[],results=[],states=[];let attempt=0;
 const loader=createRecordsLoader({fetcher:async url=>{urls.push(url);attempt++;if(attempt===2)throw Error('network');return response(attempt===1?{items:[{id:'a'},{id:'b'}],total:3}:{items:[],total:3});},onData:data=>results.push(data),onState:state=>states.push(state)});
 await loader.load();assert.equal(results[0].hasMore,true);await loader.load(undefined,true);assert.ok(states.at(-1).error);await loader.load(undefined,true);
 assert.equal(new URL(urls[1],'http://local').searchParams.get('offset'),'2');assert.equal(new URL(urls[2],'http://local').searchParams.get('offset'),'2');assert.equal(results[1].hasMore,false);assert.equal(results[1].items.length,2);
});
test('closing explorer cancels outstanding request without later repaint',async()=>{
 const job=deferred();let count=0;const loader=createRecordsLoader({fetcher:()=>job.promise,onData:()=>count++});const pending=loader.load();loader.cancel();job.resolve(response({items:[{id:'a'}],total:1}));await pending;assert.equal(count,0);
});
