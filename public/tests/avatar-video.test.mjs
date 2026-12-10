import test from 'node:test';
import assert from 'node:assert/strict';
import {createVideoJob} from '../avatar-video.js';
const ok=data=>({ok:true,json:async()=>data});
test('explicit submission is single-shot, cost capped, and polls exact turn',async()=>{
 const calls=[],states=[];let scheduled;
 const job=createVideoJob({turnId:'turn-a',text:'이 답변',onState:s=>states.push(s),schedule:(fn,ms)=>{assert.equal(ms,5000);scheduled=fn;return 1;},unschedule:()=>{},fetchImpl:async(url,opts)=>{calls.push({url,opts});return url==='/api/avatar-video'?ok({status:'QUEUED',estimatedUsd:1}):ok({status:'COMPLETED',videoUrl:'https://example.com/exact.mp4'});}});
 await Promise.all([job.start(),job.start()]);assert.equal(calls.length,1);
 assert.deepEqual(JSON.parse(calls[0].opts.body),{turnId:'turn-a',text:'이 답변',userRequested:true,maxUsd:2});
 await scheduled();assert.equal(calls[1].url,'/api/avatar-video?turnId=turn-a');assert.equal(states.at(-1).phase,'ready');await job.start();assert.equal(calls.length,2);
});
test('failed submission is not retried and cancellation discloses unconfirmed remote stop',async()=>{
 const states=[];let posts=0;
 const job=createVideoJob({turnId:'turn-b',text:'답',onState:s=>states.push(s),fetchImpl:async url=>{if(url.endsWith('/cancel'))return ok({remoteCanceled:false});posts++;throw Error('network');}});
 await job.start();await job.start();assert.equal(posts,1);assert.equal(states.at(-1).phase,'failed');
 await job.cancel();assert.match(states.at(-1).message,/과금이 계속될 수/);
});
test('polling ends after ten minutes without resubmitting generation',async()=>{
 let time=0,scheduled,count=0;const states=[];
 const job=createVideoJob({turnId:'turn-c',text:'답',now:()=>time,onState:s=>states.push(s),schedule:fn=>{scheduled=fn;count++;return 1;},unschedule:()=>{},fetchImpl:async()=>ok({status:'PROCESSING'})});
 await job.start();time=600000;await scheduled();assert.equal(count,1);assert.equal(states.at(-1).phase,'timeout');
});
test('cancel removes pending polls and rejects unsafe ready URL',async()=>{
 let cleared=false;const states=[];
 const job=createVideoJob({turnId:'turn-d',text:'답',onState:s=>states.push(s),schedule:()=>1,unschedule:()=>{cleared=true;},fetchImpl:async url=>ok(url.endsWith('/cancel')?{remoteCanceled:true}:{status:'QUEUED'})});
 await job.start();await job.cancel();assert.equal(cleared,true);assert.equal(states.at(-1).phase,'canceled');
 const unsafe=createVideoJob({turnId:'turn-e',text:'답',onState:s=>states.push(s),fetchImpl:async()=>ok({videoUrl:'javascript:alert(1)'})});await unsafe.start();assert.equal(states.at(-1).phase,'failed');
});
