import test from 'node:test';import assert from 'node:assert/strict';import {preparedNotice,revealPrepared} from '../reveal.js';
test('labels prepared data separately from cached answer and live search',()=>{
 assert.match(preparedNotice({replyCacheHit:true}),/답변/);assert.match(preparedNotice({evidenceMode:'snapshot'}),/기록/);assert.equal(preparedNotice({evidenceMode:'agent-live'}),null);
});
test('text precedes ordered cards with bounded reveal delays',async()=>{
 const events=[],delays=[],text='기록을 한 문장씩 보여줍니다. '.repeat(30);
 assert.equal(await revealPrepared({text,cards:['a','b'],onText:t=>events.push(t),onCard:c=>events.push(c),wait:async ms=>delays.push(ms)}),true);
 assert.deepEqual(events.slice(-3),[text,'a','b']);assert.ok(delays.reduce((a,b)=>a+b,0)<2500);
});
test('cancel/new question prevents any further reveal',async()=>{
 let current=true;const shown=[];await revealPrepared({text:'답변',cards:['a'],onText:t=>shown.push(t),onCard:c=>shown.push(c),isCurrent:()=>current,wait:async()=>{current=false;}});assert.deepEqual(shown,[]);
});
test('reduced motion reveals immediately without waiting',async()=>{
 const seen=[];await revealPrepared({text:'답변',cards:['a'],reducedMotion:true,onText:t=>seen.push(t),onCard:c=>seen.push(c),wait:()=>{throw Error('unexpected delay');}});assert.deepEqual(seen,['답변','a']);
});
