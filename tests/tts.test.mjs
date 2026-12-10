import test from 'node:test';
import assert from 'node:assert/strict';
import {createTtsClient} from '../server/tts.mjs';
const env={QWEN_API_KEY:'test-secret',QWEN_BASE_URL:'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',QWEN_MODEL:'chat-model'};
const wav=Buffer.alloc(48);wav.write('RIFF');wav.write('WAVE',8);
const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const output={output:{audio:{url:'http://dashscope-result.oss-cn-beijing.aliyuncs.com/test.wav?Signature=private'}}};

test('uses native Korean Qwen TTS, downloads without credentials, preserves bytes',async()=>{
 const calls=[];
 const client=createTtsClient({env,fetchImpl:async(url,options)=>{
  calls.push({url:String(url),options});
  return calls.length===1?json(output):new Response(wav,{headers:{'content-type':'application/octet-stream'}});
 }});
 const result=await client.synthesize({text:'안녕하세요.'});
 assert.deepEqual(result,{audio:wav,contentType:'audio/wav',provider:'qwen'});
 assert.match(calls[0].url,/\/api\/v1\/services\/aigc\/multimodal-generation\/generation$/);
 assert.deepEqual(JSON.parse(calls[0].options.body),{model:'qwen3-tts-flash',input:{text:'안녕하세요.',voice:'Ethan',language_type:'Korean'}});
 assert.equal(calls[1].options.headers,undefined);
 assert.match(calls[1].url,/^https:/);
 assert.equal(calls[0].options.signal,calls[1].options.signal);
 assert.deepEqual(client.getTtsStatus(),{configured:true,provider:'qwen',model:'qwen3-tts-flash',voice:'Ethan',streaming:true});
});

test('configuration and input fail before network; no key or endpoint in status',async()=>{
 let calls=0;const fetchImpl=async()=>{calls++;throw Error();};
 const c=createTtsClient({env:{},fetchImpl});
 assert.equal(c.getTtsStatus().configured,false);
 await assert.rejects(c.synthesize({text:'안녕'}),{code:'TTS_NOT_CONFIGURED'});
 const ready=createTtsClient({env,fetchImpl});
 for(const text of ['', '  ',42,'a'.repeat(601)])await assert.rejects(ready.synthesize({text}),{code:'TTS_INVALID_TEXT'});
 const proxy=createTtsClient({env:{...env,QWEN_BASE_URL:'https://proxy.example/v1'},fetchImpl});
 assert.equal(proxy.getTtsStatus().configured,false);
 assert.equal(calls,0);
 assert.ok(!JSON.stringify(ready.getTtsStatus()).includes(env.QWEN_API_KEY));
});

test('provider failure and network errors are sanitized and never retried',async()=>{
 let calls=0;
 const client=createTtsClient({env,fetchImpl:async()=>{calls++;return new Response('secret-key secret-url',{status:401});}});
 await assert.rejects(client.synthesize({text:'안녕'}),e=>e.code==='TTS_PROVIDER_ERROR'&&!e.message.includes('secret'));
 assert.equal(calls,1);
 const network=createTtsClient({env,fetchImpl:async()=>{throw Error('https://private-url secret-key');}});
 await assert.rejects(network.synthesize({text:'안녕'}),e=>e.code==='TTS_NETWORK_ERROR'&&!e.message.includes('private-url'));
});

test('rejects malformed, failed and untrusted responses before download',async()=>{
 for(const result of [{code:'Failure',output:output.output},{output:{}},{output:{audio:{url:'https://127.0.0.1/secret'}}},{output:{audio:{url:'https://evil.aliyuncs.com.attacker.test/a'}}}]){
  let calls=0;
  const client=createTtsClient({env,fetchImpl:async()=>{calls++;return json(result);}});
  await assert.rejects(client.synthesize({text:'안녕'}));assert.equal(calls,1);
 }
});

test('rejects empty, mislabeled and oversized audio rather than returning success',async()=>{
 for(const response of [new Response('not audio',{headers:{'content-type':'audio/wav'}}),new Response(wav,{headers:{'content-length':String(25*1024*1024)}}),new Response('',{status:404})]){
  let calls=0;
  const client=createTtsClient({env,fetchImpl:async()=>++calls===1?json(output):response});
  await assert.rejects(client.synthesize({text:'안녕'}),e=>['TTS_INVALID_AUDIO','TTS_AUDIO_TOO_LARGE','TTS_AUDIO_DOWNLOAD_FAILED'].includes(e.code));
 }
});

test('abort before submission and during download cancels without regeneration',async()=>{
 const canceled=new AbortController();canceled.abort();let calls=0;
 const client=createTtsClient({env,fetchImpl:async()=>{calls++;throw Error();}});
 await assert.rejects(client.synthesize({text:'안녕',signal:canceled.signal}),{name:'AbortError',code:'TTS_ABORTED'});assert.equal(calls,0);
 const controller=new AbortController();
 const active=createTtsClient({env,fetchImpl:async(_,options)=>{
  if(++calls===1)return json(output);
  controller.abort();options.signal.throwIfAborted();
 }});
 await assert.rejects(active.synthesize({text:'안녕',signal:controller.signal}),{code:'TTS_ABORTED'});assert.equal(calls,2);
});

test('bounded timeout is distinguishable from explicit cancellation',async()=>{
 const client=createTtsClient({env,timeoutMs:5,fetchImpl:async(_,options)=>{
  await new Promise(resolve=>setTimeout(resolve,20));options.signal.throwIfAborted();
 }});
 await assert.rejects(client.synthesize({text:'안녕'}),{code:'TTS_TIMEOUT'});
});

test('retains configured regional Alibaba origin for native TTS routing',async()=>{
 const regional={...env,QWEN_BASE_URL:'https://region.dashscope.aliyuncs.com/compatible-mode/v1'};
 let count=0;
 const client=createTtsClient({env:regional,fetchImpl:async(url)=>{
  if(++count===1){assert.equal(new URL(url).origin,'https://region.dashscope.aliyuncs.com');return json(output);}
  return new Response(wav);
 }});
 assert.equal(client.getTtsStatus().configured,true);
 assert.equal((await client.synthesize({text:'안녕'})).provider,'qwen');
});
