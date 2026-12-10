import test from 'node:test';import assert from 'node:assert/strict';
import {createThanksBuilder} from '../server/thanks.mjs';
const person={id:'known-person',name:'테스트',evidence:[{quote:'fixture record'}]};
test('email keeps channel, subject and verified recipient without sending',async()=>{
 let options;const build=createThanksBuilder({compose:async value=>{options=value;return [{name:person.name,subject:' 제목 ',body:' 본문 '}];}});
 const result=await build({person,channel:'email',instruction:'간단하게',model:'qwen3.8-flash'});
 assert.equal(options.channel,'email');assert.equal(options.note,'간단하게');assert.equal(options.model,'qwen3.8-flash');assert.deepEqual(options.people,[person]);assert.equal(result.subject,'제목');assert.equal(result.draft,'본문');assert.equal(result.source,'qwen');assert.equal(result.delivery,'draft-only');assert.equal(result.recipient.contact,null);
});
test('message responses omit email subject',async()=>{
 const build=createThanksBuilder({compose:async()=>[{name:person.name,subject:'unused',body:'thanks'}]});const result=await build({person});assert.equal(result.channel,'message');assert.equal('subject' in result,false);assert.equal(result.draft,'thanks');
});
test('missing email subject, wrong recipient, blank output and errors yield labelled generic drafts',async()=>{
 for(const output of [null,[],[{name:'someone else',subject:'hi',body:'body'}],[{name:person.name,subject:'',body:'body'}],[{name:person.name,subject:'hi',body:''}]]){
  const result=await createThanksBuilder({compose:async()=>output})({person,channel:'email'});assert.equal(result.source,'template');assert.equal(result.model,null);assert.ok(result.subject);assert.match(result.warning,/기본 감사 초안/);assert.equal(result.draft.includes('fixture record'),false);
 }
 const result=await createThanksBuilder({compose:async()=>{throw Error('private provider error');}})({person});assert.equal(result.source,'template');assert.equal(JSON.stringify(result).includes('private provider'),false);
});
test('user cancellation never generates or returns a fallback',async()=>{
 let calls=0;const controller=new AbortController();const build=createThanksBuilder({compose:async()=>{calls++;controller.abort();return null;}});await assert.rejects(build({person,signal:controller.signal}));assert.equal(calls,1);await assert.rejects(build({person,signal:AbortSignal.abort()}));assert.equal(calls,1);
});
test('provider deadline yields template but invalid input does not call the model',async()=>{
 const hold=setTimeout(()=>{},100);try{const build=createThanksBuilder({timeoutMs:5,compose:({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))});const result=await build({person,channel:'email'});assert.equal(result.source,'template');}finally{clearTimeout(hold);}
 const build=createThanksBuilder({compose:async()=>{throw Error('must not call');}});await assert.rejects(build({person:null}),e=>e.code==='THANKS_INVALID_REQUEST');await assert.rejects(build({person,channel:'sms'}),e=>e.code==='THANKS_INVALID_REQUEST');
});
test('gratitude provider path applies quick-model options and preserves email JSON',async t=>{
 const {composeGratitudeDrafts}=await import('../server/qwen.mjs');
 const oldKey=process.env.QWEN_API_KEY,oldUrl=process.env.QWEN_BASE_URL;
 process.env.QWEN_API_KEY='test-key';process.env.QWEN_BASE_URL='https://example.invalid/v1';
 let body;t.mock.method(globalThis,'fetch',async(_url,options)=>{body=JSON.parse(options.body);return new Response(JSON.stringify({choices:[{message:{content:'```json\n'+JSON.stringify({drafts:[{name:person.name,subject:'제목',body:'본문'}]})+'\n```'}}]}),{status:200});});
 try{const result=await composeGratitudeDrafts({people:[person],channel:'email',model:'qwen3.8-flash'});assert.equal(body.enable_thinking,false);assert.equal(JSON.parse(body.messages[1].content).channel,'email');assert.equal(result[0].subject,'제목');}
 finally{if(oldKey===undefined)delete process.env.QWEN_API_KEY;else process.env.QWEN_API_KEY=oldKey;if(oldUrl===undefined)delete process.env.QWEN_BASE_URL;else process.env.QWEN_BASE_URL=oldUrl;}
});
