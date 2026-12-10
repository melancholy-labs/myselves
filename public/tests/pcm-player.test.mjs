import test from 'node:test';import assert from 'node:assert/strict';import {decodePCM16,playPCMStream,speechForAnswer} from '../pcm-player.js';
const response=events=>({ok:true,status:200,body:new ReadableStream({start(c){for(const event of events)c.enqueue(new TextEncoder().encode(JSON.stringify(event)+'\n'));c.close();}})});
function audioMock(){const starts=[],nodes=[];let closed=0;class Context{state='running';currentTime=0;destination={};async resume(){}async close(){closed++;}createBuffer(_,length,rate){return {duration:length/rate,copyToChannel(){}};}createBufferSource(){const source={connect(){},disconnect(){},stop(){this.stopped=true;this.onended?.();},start(time){starts.push(time);queueMicrotask(()=>this.onended?.());}};nodes.push(source);return source;}}return {Context,starts,nodes,closed:()=>closed};}
const start={type:'start',sampleRate:24000,format:'pcm16'};const chunk={type:'audio',data:btoa('\0\0'.repeat(2400))};
test('PCM little-endian signs and speech override/fallback',()=>{assert.deepEqual([...decodePCM16(btoa('\0\x80\0\0\xff\x7f'))],[-1,0,32767/32768]);assert.throws(()=>decodePCM16('AA=='));assert.equal(speechForAnswer({answer:'긴 본문',speechText:'요약'}),'요약');assert.equal(speechForAnswer({answer:'연결 안내',speechText:'잠시 후 다시 물어봐줘.',generationFallback:true}),'잠시 후 다시 물어봐줘.');assert.equal(speechForAnswer({answer:'본문',generationFallback:true}),'지금 답변 연결이 어려워. 확인된 기록은 근거에서 볼 수 있어.');});
test('PCM buffers schedule consecutively and release context',async()=>{const m=audioMock();let playing=0;await playPCMStream('말',{Context:m.Context,onPlaying:()=>playing++,fetchImpl:async()=>response([start,chunk,chunk,{type:'end'}])});assert.deepEqual(m.starts,[0.08,0.18]);assert.equal(playing,1);assert.equal(m.closed(),1);});
test('unsupported server is identified before playback and never retried',async()=>{const m=audioMock();let calls=0;await assert.rejects(()=>playPCMStream('말',{Context:m.Context,fetchImpl:async()=>{calls++;return {status:404,ok:false};}}),{code:'STREAM_UNSUPPORTED'});assert.equal(calls,1);assert.equal(m.starts.length,0);assert.equal(m.closed(),1);});
test('partial stream failure does not resynthesize or retry',async()=>{const m=audioMock();let calls=0;await assert.rejects(()=>playPCMStream('말',{Context:m.Context,fetchImpl:async()=>{calls++;return response([start,chunk,{type:'error'}]);}}),/중단/);assert.equal(calls,1);assert.equal(m.starts.length,1);assert.equal(m.closed(),1);});
test('abort stops scheduled nodes and closes WebAudio',async()=>{const m=audioMock(),controller=new AbortController();await assert.rejects(()=>playPCMStream('말',{Context:m.Context,signal:controller.signal,onPlaying:()=>controller.abort(),fetchImpl:async()=>response([start,chunk,{type:'end'}])}),{name:'AbortError'});assert.equal(m.nodes[0].stopped,true);assert.equal(m.closed(),1);});
test('long Unicode speech sends <=600 code points per request on one context without waiting for playback',async()=>{
 const m=audioMock();let contexts=0,ended=0;class Context extends m.Context{constructor(){super();contexts++;}createBufferSource(){const source=super.createBufferSource();source.start=time=>m.starts.push(time);return source;}}
 const texts=[],text='😀'.repeat(1301);
 await playPCMStream(text,{Context,fetchImpl:async(url,init)=>{texts.push(JSON.parse(init.body).text);assert.equal(ended,0);if(texts.length===3)setTimeout(()=>{ended++;m.nodes.at(-1).onended();},0);return response([start,chunk,{type:'end'}]);}});
 assert.deepEqual(texts.map(text=>[...text].length),[600,600,101]);assert.equal(texts.join(''),text);assert.equal(contexts,1);assert.equal(m.starts.length,3);assert.ok(Math.abs(m.starts[2]-.28)<1e-9);assert.equal(m.closed(),1);
});
test('cancellation during first long segment stops the request signal and prevents later requests',async()=>{
 const m=audioMock(),controller=new AbortController();let calls=0,requestSignal;
 await assert.rejects(playPCMStream('가'.repeat(1201),{Context:m.Context,signal:controller.signal,onPlaying:()=>controller.abort(),fetchImpl:async(url,init)=>{calls++;requestSignal=init.signal;return response([start,chunk,{type:'end'}]);}}),{name:'AbortError'});
 assert.equal(calls,1);assert.equal(requestSignal.aborted,true);assert.equal(m.nodes[0].stopped,true);assert.equal(m.closed(),1);
});
test('failure after a complete first segment does not restart audio or synthesize later segments',async()=>{
 const m=audioMock();let calls=0;await assert.rejects(playPCMStream('가'.repeat(1201),{Context:m.Context,fetchImpl:async()=>{calls++;return calls===1?response([start,chunk,{type:'end'}]):{ok:false,status:503};}}),/연결/);assert.equal(calls,2);assert.equal(m.starts.length,1);assert.equal(m.closed(),1);
});

test('device output drains after final source ends before context closes',async()=>{
 const m=audioMock();let release,draining;const reached=new Promise(r=>draining=r);
 const playback=playPCMStream('끝까지',{Context:m.Context,fetchImpl:async()=>response([start,chunk,{type:'end'}]),waitForDrain:async()=>{draining();await new Promise(r=>release=r);}});
 await reached;assert.equal(m.closed(),0);release();await playback;assert.equal(m.closed(),1);
});
test('output drain uses device latency and cancellation remains immediate',async t=>{
 const {outputDrainMs,waitForOutputDrain}=await import('../pcm-player.js');
 assert.equal(outputDrainMs({}),250);assert.equal(outputDrainMs({baseLatency:.05,outputLatency:.4}),550);
 t.mock.timers.enable({apis:['setTimeout']});
 let done=false;const drained=waitForOutputDrain({}).then(()=>done=true);
 t.mock.timers.tick(249);await Promise.resolve();assert.equal(done,false);t.mock.timers.tick(1);await drained;assert.equal(done,true);
 const c=new AbortController(),waiting=waitForOutputDrain({},c.signal);c.abort();await assert.rejects(waiting,{name:'AbortError'});
});
test('cancel during output drain closes context without waiting for the tail',async()=>{
 const m=audioMock(),c=new AbortController();let reached;const draining=new Promise(r=>reached=r);
 const playback=playPCMStream('끝까지',{signal:c.signal,Context:m.Context,fetchImpl:async()=>response([start,chunk,{type:'end'}]),waitForDrain:async(context,signal)=>{reached();await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('중단','AbortError')),{once:true}));}});
 await draining;c.abort();await assert.rejects(playback,{name:'AbortError'});assert.equal(m.closed(),1);
});
