import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createResidentAgent,flashModel} from '../server/resident-autorag.mjs';

test('one lazy Agent serves serial independent searches and closes once',async()=>{
 let created=0,active=0,stop=0;const calls=[];
 const resident=createResidentAgent({initialize:async()=>{created++;return {memoryPath:'memory',agent:{
 async *searchDocumentsStream(query,options){assert.equal(active++,0);calls.push({query,options});await new Promise(r=>setTimeout(r,5));yield {type:'progress',text:'search'};active--;yield {type:'complete',response:{sessionId:query,answer:query,results:[]}};},abort(){},stopAutoRefresh(){stop++;}
 }}}});
 await resident.warm();const [a,b]=await Promise.all([resident.search('a'),resident.search('b')]);
 assert.equal(created,1);assert.equal(a.response.sessionId,'a');assert.equal(b.response.sessionId,'b');
 assert.deepEqual(calls.map(c=>c.options.routeOverride),['local','local']);
 await resident.close();assert.equal(stop,1);await assert.rejects(resident.warm(),{code:'AUTORAG_CLOSED'});
});

test('active cancellation aborts SDK and next request can run',async()=>{
 let aborts=0;let wake;const controller=new AbortController();
 const resident=createResidentAgent({initialize:async()=>({agent:{
 async *searchDocumentsStream(query){if(query==='first')await new Promise(r=>{wake=r;});yield{type:'complete',response:{answer:query,results:[]}};},abort(){aborts++;wake?.();}
 }})});
 const first=resident.search('first',{signal:controller.signal});
 while(!wake)await new Promise(r=>setTimeout(r,1));controller.abort();
 await assert.rejects(first,{code:'ABORT_ERR'});assert.equal(aborts,1);
 assert.equal((await resident.search('second')).response.answer,'second');await resident.close();
});

test('pre-cancelled request does not initialize or call model',async()=>{
 let count=0;const resident=createResidentAgent({initialize:async()=>{count++;}});
 await assert.rejects(resident.search('x',{signal:AbortSignal.abort()}),{code:'ABORT_ERR'});assert.equal(count,0);
});

test('all role models explicitly disable provider thinking independent of SDK reasoning defaults',()=>{
 const model=flashModel({id:'old',samplingParams:{temperature:0.1,enable_thinking:true}});
 assert.equal(model.id,'qwen3.8-flash');assert.equal(model.reasoning,false);
 assert.deepEqual(model.samplingParams,{temperature:0.1,enable_thinking:false});
});

test('installed provider serializer sends enable_thinking:false even for decomposition minimal',async t=>{
 const lab=resolve(process.env.AUTORAG_LAB_PATH||fileURLToPath(new URL('../../playground/autorag/',import.meta.url)));
 const provider=resolve(lab,'node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js');
 try{await access(provider);}catch(error){
  if(error.code!=='ENOENT')throw error;
  t.skip('Optional AutoRAG provider SDK is not installed; serializer integration was not exercised.');
  return;
 }
 // An installed but broken provider must fail: do not catch import or assertion errors.
 const {streamSimple}=await import(pathToFileURL(provider).href);
 const model=flashModel({provider:'test',api:'openai-completions',baseUrl:'http://invalid.test/v1',name:'test',input:['text'],contextWindow:131072,maxTokens:4096,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}});
 for(const reasoning of [undefined,'minimal']) {
  let payload;let network=0;
  await streamSimple(model,{messages:[{role:'user',content:'test',timestamp:1}]},{apiKey:'test',reasoning,
   fetch(){network++;throw new Error('no network allowed');},
   onPayload(value){payload=value;throw new Error('stop after serialization');}
  }).result();
  assert.equal(payload.enable_thinking,false);assert.equal(payload.model,'qwen3.8-flash');assert.equal(network,0);
 }
});
