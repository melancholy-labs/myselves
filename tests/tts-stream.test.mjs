import test from 'node:test';
import assert from 'node:assert/strict';
import {createTtsClient} from '../server/tts.mjs';
const env={QWEN_API_KEY:'fixture',QWEN_BASE_URL:'https://workspace.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1'};
const encode=(data,finish='null')=>'data: '+JSON.stringify({output:{audio:{data:Buffer.from(data).toString('base64')},finish_reason:finish}})+'\r\n\r\n';
const done='data: '+JSON.stringify({output:{audio:{data:'',url:'https://private-result.invalid/audio.wav'},finish_reason:'stop'}})+'\r\n\r\n';
function wav(pcm){const b=Buffer.alloc(44);b.write('RIFF');b.writeUInt32LE(0x7fffffff,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(0x7fffffff,40);return Buffer.concat([b,pcm]);}
function response(text,split=13){const bytes=new TextEncoder().encode(text);return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=split)c.enqueue(bytes.slice(i,i+split));c.close();}}),{headers:{'content-type':'text/event-stream'}});}
async function collect(iterable){const parts=[];for await(const v of iterable)parts.push(v);return parts;}

test('Ethan Korean SSE yields PCM before final event, strips WAV header, never fetches final URL',async()=>{
 let controller,fetches=0,canceled=false,upstreamSignal;
 const client=createTtsClient({env,fetchImpl:async(_,o)=>{
  fetches++;upstreamSignal=o.signal;assert.equal(o.headers['X-DashScope-SSE'],'enable');
  assert.equal(JSON.parse(o.body).input.voice,'Ethan');assert.equal(JSON.parse(o.body).input.language_type,'Korean');
  return new Response(new ReadableStream({start(c){controller=c;},cancel(){canceled=true;}}),{headers:{'content-type':'text/event-stream'}});
 }});
 const iterator=client.synthesizeStream({text:'안녕'}),first=iterator.next();
 await new Promise(r=>setImmediate(r));
 controller.enqueue(new TextEncoder().encode(encode(wav(Buffer.from([1,2,3,4])))));
 const item=await first;
 assert.deepEqual(item.value.audio,Buffer.from([1,2,3,4]));assert.equal(item.value.format,'pcm16');assert.equal(item.value.sampleRate,24000);assert.equal(item.value.channels,1);assert.equal(item.value.voice,'Ethan');
 assert.equal(upstreamSignal.aborted,false);
 controller.enqueue(new TextEncoder().encode(done));
 assert.equal((await iterator.next()).done,true);assert.equal(fetches,1);assert.equal(canceled,true);assert.equal(upstreamSignal.aborted,true);
});

test('arbitrary SSE/UTF8 splits, multiple data lines, split WAV header, odd PCM pieces join exactly',async()=>{
 const bytes=wav(Buffer.from([1,2,3,4,5,6]));
 const events=': heartbeat\r\n\r\n'+encode(bytes.subarray(0,3))+encode(bytes.subarray(3,19))+encode(bytes.subarray(19,47))+encode(bytes.subarray(47))+ 'data: {"output":\r\ndata: {"finish_reason":"stop"},"note":"한국어"}\r\n\r\n';
 const client=createTtsClient({env,fetchImpl:async()=>response(events,1)});
 const parts=await collect(client.synthesizeStream({text:'안녕'}));
 assert.deepEqual(Buffer.concat(parts.map(p=>p.audio)),Buffer.from([1,2,3,4,5,6]));assert.ok(parts.every(p=>p.audio.length%2===0));
});

test('documented raw PCM without header is accepted and voice override is respected',async()=>{
 const client=createTtsClient({env:{...env,QWEN_TTS_VOICE:'Moon'},fetchImpl:async(_,o)=>{assert.equal(JSON.parse(o.body).input.voice,'Moon');return response(encode([1,2,3,4])+done);}});
 const parts=await collect(client.synthesizeStream({text:'안녕'}));assert.equal(parts[0].voice,'Moon');assert.deepEqual(parts[0].audio,Buffer.from([1,2,3,4]));
});

test('partial stream failure is surfaced, never retried or converted to a second paid request',async()=>{
 let calls=0;
 const client=createTtsClient({env,fetchImpl:async()=>{calls++;return response(encode(wav(Buffer.from([1,2])))+'data: {"code":"ProviderFailure","message":"private secret URL"}\n\n');}});
 const iterator=client.synthesizeStream({text:'안녕'});assert.equal((await iterator.next()).value.audio.length,2);
 await assert.rejects(iterator.next(),e=>e.code==='TTS_PROVIDER_ERROR'&&!e.message.includes('secret'));assert.equal(calls,1);
});

test('missing terminal, truncated event, invalid base64, wrong format and odd final sample are rejected',async()=>{
 const wrong=wav(Buffer.from([1,2]));wrong.writeUInt32LE(16000,24);
 const fixtures=[encode(wav(Buffer.from([1,2]))),encode(wav(Buffer.from([1,2])))+'data: {', 'data: {"output":{"audio":{"data":"!!!!"}}}\n\n',encode(wrong)+done,encode(wav(Buffer.from([1,2,3])))+done];
 for(const wire of fixtures){const client=createTtsClient({env,fetchImpl:async()=>response(wire)});await assert.rejects(collect(client.synthesizeStream({text:'안녕'})),e=>e.code.startsWith('TTS_'));}
});

test('consumer break and explicit abort cancel upstream and suppress later audio',async()=>{
 let canceled=false,signal;
 const client=createTtsClient({env,fetchImpl:async(_,o)=>{signal=o.signal;return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(encode(wav(Buffer.from([1,2])))));},cancel(){canceled=true;}}),{headers:{'content-type':'text/event-stream'}});}});
 for await(const chunk of client.synthesizeStream({text:'안녕'})){assert.equal(chunk.audio.length,2);break;}
 assert.equal(canceled,true);assert.equal(signal.aborted,true);
 const c=new AbortController(),abort=createTtsClient({env,fetchImpl:async()=>response(encode(wav(Buffer.from([1,2])))+encode([3,4])+done)});
 const it=abort.synthesizeStream({text:'안녕',signal:c.signal});await it.next();c.abort();await assert.rejects(it.next(),{code:'TTS_ABORTED'});
});

test('local invalid input, JSON instead of SSE and timeout fail without fallback',async()=>{
 let calls=0;const client=createTtsClient({env,fetchImpl:async()=>{calls++;return new Response('{}',{headers:{'content-type':'application/json'}});}});
 await assert.rejects(collect(client.synthesizeStream({text:''})),{code:'TTS_INVALID_TEXT'});assert.equal(calls,0);
 await assert.rejects(collect(client.synthesizeStream({text:'안녕'})),{code:'TTS_INVALID_RESPONSE'});assert.equal(calls,1);
 const timeout=createTtsClient({env,timeoutMs:5,fetchImpl:async(_,o)=>{await new Promise(r=>setTimeout(r,20));o.signal.throwIfAborted();}});
 await assert.rejects(collect(timeout.synthesizeStream({text:'안녕'})),{code:'TTS_TIMEOUT'});
});
