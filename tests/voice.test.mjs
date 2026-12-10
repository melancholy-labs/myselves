import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceClient, MAX_VOICE_BYTES} from '../server/voice.mjs';
const env={QWEN_API_KEY:'fixture-secret',QWEN_BASE_URL:'https://workspace.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1'};
const completed=text=>new Response(JSON.stringify({output:{choices:[{finish_reason:'stop',message:{content:[{text}]}}]}}));

test('recorded Blob becomes Korean native ASR data URI; result exposes no credentials',async()=>{
 let requests=0;
 const client=createVoiceClient({env,fetchImpl:async(url,options)=>{
  requests++;assert.match(String(url),/\/api\/v1\/services\/aigc\/multimodal-generation\/generation$/);
  const data=JSON.parse(options.body);
  assert.equal(data.model,'qwen3-asr-flash');
  assert.equal(data.input.messages[0].content[0].audio,'data:audio/webm;base64,AQID');
  assert.deepEqual(data.parameters.asr_options,{language:'ko',enable_itn:false});
  return completed(' 안녕하세요. ');
 }});
 const r=await client.transcribe({audio:new Blob([new Uint8Array([1,2,3])],{type:'audio/webm;codecs=opus'})});
 assert.deepEqual(r,{text:'안녕하세요.',provider:'qwen',model:'qwen3-asr-flash',realtime:false});assert.equal(requests,1);
 assert.equal(client.getVoiceStatus().configured,true);
 assert.ok(!JSON.stringify(client.getVoiceStatus()).includes('fixture-secret'));
});

test('invalid MIME/size/type and missing configuration never send audio',async()=>{
 let requests=0;const fetchImpl=async()=>{requests++;throw Error();};
 const client=createVoiceClient({env,fetchImpl});
 for(const input of [{audio:Buffer.alloc(0),contentType:'audio/wav'},{audio:Buffer.alloc(MAX_VOICE_BYTES+1),contentType:'audio/wav'},{audio:'url',contentType:'audio/wav'},{audio:Buffer.from('x'),contentType:'text/html'}])await assert.rejects(client.transcribe(input));
 const missing=createVoiceClient({env:{},fetchImpl});
 await assert.rejects(missing.transcribe({audio:Buffer.from('x'),contentType:'audio/wav'}),{code:'VOICE_NOT_CONFIGURED'});
 assert.equal(requests,0);assert.equal(missing.getVoiceStatus().configured,false);
});

test('silence and unfinished responses are errors, not fabricated text',async()=>{
 const silence=createVoiceClient({env,fetchImpl:async()=>completed(' ')});
 await assert.rejects(silence.transcribe({audio:Buffer.from('x'),contentType:'audio/wav'}),{code:'VOICE_NO_SPEECH'});
 const incomplete=createVoiceClient({env,fetchImpl:async()=>new Response(JSON.stringify({output:{choices:[{finish_reason:'length',message:{content:[{text:'partial'}]}}]}}))});
 await assert.rejects(incomplete.transcribe({audio:Buffer.from('x'),contentType:'audio/wav'}),{code:'VOICE_INVALID_RESPONSE'});
});

test('provider and network errors stay sanitized and are not retried',async()=>{
 let requests=0;
 const client=createVoiceClient({env,fetchImpl:async()=>{requests++;return new Response('private endpoint secret',{status:401});}});
 await assert.rejects(client.transcribe({audio:Buffer.from('x'),contentType:'audio/wav'}),e=>e.code==='VOICE_PROVIDER_ERROR'&&!e.message.includes('secret'));assert.equal(requests,1);
 const network=createVoiceClient({env,fetchImpl:async()=>{throw Error('private endpoint secret');}});
 await assert.rejects(network.transcribe({audio:Buffer.from('x'),contentType:'audio/wav'}),{code:'VOICE_NETWORK_ERROR'});
});

test('abort before sending and during request suppresses transcript',async()=>{
 const c=new AbortController();c.abort();let calls=0;
 const client=createVoiceClient({env,fetchImpl:async()=>{calls++;return completed('late');}});
 await assert.rejects(client.transcribe({audio:Buffer.from('x'),contentType:'audio/wav',signal:c.signal}),{code:'VOICE_ABORTED'});assert.equal(calls,0);
 const active=new AbortController();
 const mid=createVoiceClient({env,fetchImpl:async()=>{active.abort();return completed('late');}});
 await assert.rejects(mid.transcribe({audio:Buffer.from('x'),contentType:'audio/wav',signal:active.signal}),{name:'AbortError',code:'VOICE_ABORTED'});
});

test('timeout reports separately from cancel',async()=>{
 const client=createVoiceClient({env,timeoutMs:5,fetchImpl:async(_,o)=>{await new Promise(r=>setTimeout(r,20));o.signal.throwIfAborted();}});
 await assert.rejects(client.transcribe({audio:Buffer.from('x'),contentType:'audio/wav'}),{code:'VOICE_TIMEOUT'});
});
