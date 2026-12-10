import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {speechChunks,playSpeechSequence,readEvents,boundedHistory} from '../stream.js';

test('speech preserves sentences and keeps Unicode code points within 600',()=>{
 const text='첫 문장입니다. '.repeat(160)+'😀'.repeat(650)+' 끝입니다!';
 const chunks=speechChunks(text);
 assert.ok(chunks.length>1);
 assert.ok(chunks.every(chunk=>[...chunk].length<=600 && chunk.trim()));
 assert.equal(chunks.join('').replace(/\s/g,''),text.replace(/\s/g,''));
 assert.deepEqual(speechChunks('첫 문장. 다음 문장!',7),['첫 문장.','다음 문장!']);
 assert.deepEqual(speechChunks('   '),[]);
});
test('synthesis and playback happen sequentially',async()=>{
 const calls=[];
 await playSpeechSequence(['a','b'],new AbortController().signal,async text=>{calls.push('synthesize '+text);return text;},async text=>{calls.push('play '+text);});
 assert.deepEqual(calls,['synthesize a','play a','synthesize b','play b']);
});
test('cancelling playback prevents every later synthesis',async()=>{
 const controller=new AbortController(), calls=[];
 await assert.rejects(()=>playSpeechSequence(['a','b'],controller.signal,async text=>{calls.push(text);return text;},async()=>{controller.abort();}),{name:'AbortError'});
 assert.deepEqual(calls,['a']);
});
test('cancel during synthesis prevents playback',async()=>{
 const controller=new AbortController();let played=false;
 await assert.rejects(()=>playSpeechSequence(['a'],controller.signal,async()=>{controller.abort();return 'audio';},async()=>{played=true;}),{name:'AbortError'});
 assert.equal(played,false);
});
test('playback failure stops subsequent synthesis',async()=>{
 let count=0;
 await assert.rejects(()=>playSpeechSequence(['a','b'],new AbortController().signal,async()=>++count,async()=>{throw Error('blocked');}),/blocked/);
 assert.equal(count,1);
});
test('NDJSON keeps split Korean code points and final line',async()=>{
 const bytes=new TextEncoder().encode('{"type":"delta","text":"기억"}\r\n{"type":"answer","answer":"나"}');const events=[];
 await readEvents(new ReadableStream({start(c){for(const b of bytes)c.enqueue(new Uint8Array([b]));c.close();}}),event=>events.push(event));
 assert.deepEqual(events,[{type:'delta',text:'기억'},{type:'answer',answer:'나'}]);
});
test('history remains within server byte and turn bounds',()=>{
 const history=Array.from({length:40},(_,i)=>({role:i%2?'assistant':'user',content:'나'.repeat(7000)}));
 const result=boundedHistory(history);
 assert.ok(result.length<=30);assert.equal(result.length%2,0);
 assert.ok(new TextEncoder().encode(JSON.stringify(result)).length<=45000);
});
test('UI contracts: goal storage, elapsed timer cleanup, nullable year, truthful status',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(app,/save\('goal', \$\('#goal'\)\.value\)/);
 assert.doesNotMatch(app,/renderKeywords|수락하기|선택한 말|저장했어요/);
 assert.match(app,/run\+\+; clearWait\(\); controller\?\.abort\(\)/);
 assert.match(app,/if \(current === run && !audio\) \{ clearWait\(\); setBusy\(false\); controller = null; \}/);
 assert.match(app,/\$\('#year'\).value===''\?null/);
 assert.match(html,/<option value="">전체 기간<\/option>/);
 assert.match(app,/실제 호출 성공을 뜻하지 않아요/);
 assert.doesNotMatch(app,/'연결됨'/);
 assert.match(html,/id="onboarding"/);
 assert.match(app,/connectSources/);
 assert.match(app,/askRecap/);
 assert.match(app,/openThanksDraft/);
});
test('mode switches preserve drafts and speech cancellation preserves completed reply copy',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/if\(speechActive\)stop\(\)/);
 assert.match(app,/음성 재생을 중단했어요\. 완료된 답변과 대화 기록은 그대로 유지돼요\./);
 assert.match(app,/traceBox\.open = liveSearch/);
});
test('scenario uses real source, connection, recap and draft-only endpoints',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 for(const endpoint of ['/api/sources','/api/connect','/api/recap?section=','/api/thanks','/api/chat'])assert.ok(app.includes(endpoint));
 assert.match(app,/recapSection,/);assert.match(app,/source\.available/);assert.match(app,/draft.delivery!=='draft-only'/);
 assert.doesNotMatch(app,/runFakeSync|year-archive|chapterNarration|승인 후 보내기/);
 assert.match(html,/새 수집·동기화는 하지 않으며/);assert.match(html,/출처 선택은 실제 검색 범위를 제한하지 않습니다/);
});
test('voice uses bounded raw recording and never plays unrelated portrait video',async()=>{
 const avatar=await readFile(new URL('../avatar.js',import.meta.url),'utf8');
 assert.match(avatar,/6\*1024\*1024/);assert.match(avatar,/fetch\('\/api\/transcribe'/);assert.match(avatar,/body:blob/);
 assert.match(avatar,/getTracks\(\)\.forEach\(track=>track.stop\(\)\)/);
 assert.doesNotMatch(avatar,/SpeechRecognition|\/api\/avatar\/video|createElement\('video'\)/);
 assert.match(avatar,/getAutoSend/);const html=await readFile(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/<input type="checkbox" id="voice-auto-send">/);
});
test('native dictation bridge starts, finishes, appends reviewed text and cancels',async()=>{
 const {installAvatar}=await import('../avatar.js');
 const originals={window:globalThis.window,document:globalThis.document,MutationObserver:globalThis.MutationObserver};
 const handlers=new Map(),commands=[],notices=[];let mic;
 const input={value:'작성 중인 생각',maxLength:4000,focus(){}};
 const send={disabled:false};
 const stub=()=>({textContent:'',disabled:false,setAttribute(){},addEventListener(name,fn){this[name]=fn;}});
 globalThis.window={webkit:{messageHandlers:{dictation:{postMessage(value){commands.push(value);}}}},addEventListener(name,fn){handlers.set(name,fn);}};
 globalThis.document={createElement(){return mic=stub();},querySelector(id){return id==='#message'?input:id==='#send'?send:id==='#stop'?{before(){}}:stub();}};
 globalThis.MutationObserver=class{observe(){}};
 try{
  const api=installAvatar({notice:text=>notices.push(text)});
  await mic.click();assert.deepEqual(commands,['start']);
  await mic.click();assert.deepEqual(commands,['start','finish']);
  handlers.get('myselves-dictation')({detail:{text:'전사된 문장',done:true,provider:'qwen'}});
  assert.equal(input.value,'작성 중인 생각\n전사된 문장');assert.match(notices.at(-1),/확인하고 보내세요/);
  await mic.click();api.cancel();assert.equal(commands.at(-1),'cancel');
  handlers.get('myselves-dictation')({detail:{text:'취소 후 결과',done:true}});
  assert.equal(input.value,'작성 중인 생각\n전사된 문장');
 }finally{for(const [key,value]of Object.entries(originals)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});
test('natural language defaults to this year unless past context is explicit',async()=>{
 const {routeMessage}=await import('../routing.js');
 assert.deepEqual(routeMessage('내년 목표를 제안해줘'),{mode:'goals',year:2026,recapSection:null,queryKind:'context'});
 assert.deepEqual(routeMessage('내가 진짜 원하는 삶은 뭘까?'),{mode:'conversation',year:2026,recapSection:null,queryKind:'context'});
 assert.deepEqual(routeMessage('예전의 나는 무엇을 원했어?'),{mode:'conversation',year:null,recapSection:null,queryKind:'context'});
 assert.deepEqual(routeMessage('2018년 과거 기록을 찾아줘'),{mode:'conversation',year:2018,recapSection:null,queryKind:'context'});
 assert.equal(routeMessage('올해 만난 사람들을 보여줘').recapSection,'people');
 assert.equal(routeMessage('감사 메시지 초안 써줘').mode,'thanks');
 assert.equal(routeMessage('이 목표가 진짜 내가 원하는 삶과 맞을까?').mode,'goals');
 assert.equal(routeMessage('2025년 가족 기록을 보여줘').recapSection,null);
});
test('minimal conversation shell hides settings, saved content and technical traces',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 assert.doesNotMatch(html,/data-mode=|다시 만나서|반가워|지나온 나|오늘은 어떤 나|기억을 꺼내면/);
 assert.match(html,/<dialog id="saved-dialog"/);assert.match(html,/id="open-saved"/);
 assert.match(app,/traceBox.open = liveSearch/);assert.match(app,/value && !speechActive/);assert.match(app,/if\(speechActive\)stop\(\)/);
 assert.match(app,/result.evidenceMode/);
});
test('default conversation reuses idle video and exposes no paid per-answer video action',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');const idle=await readFile(new URL('../idle-avatar.js',import.meta.url),'utf8');
 assert.doesNotMatch(app,/installAvatarVideo|avatarVideo\.attach|avatar-video\.js/);
 assert.match(app,/'prepared':'원문을 확인해 준비한 근거 · 실시간 Agent 검색 아님'/);
 assert.match(idle,/\/api\/avatar-idle\.mp4/);assert.match(idle,/video\.muted=true/);assert.match(idle,/video\.loop=true/);
 assert.doesNotMatch(idle,/classList\.contains\('speaking'\)/);
});
test('ambient and acknowledgement stay on idle; only actual answer speech uses talking',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const idle=await readFile(new URL('../idle-avatar.js',import.meta.url),'utf8');
 assert.doesNotMatch(app,/selectExpression|listeningExpression|setExpression\('smile'\)|setExpression\('serious'\)/);
 const ack=app.match(/const acknowledgement=([^\n]+)/)?.[1]||'';
 assert.match(ack,/createAcknowledgement/);assert.doesNotMatch(ack,/setExpression/);
 assert.match(app,/onPlaying:.*setExpression\('talking'\)/);
 assert.match(app,/finally.*setExpression\('idle'\)/);
 assert.match(idle,/\['idle','talking'\]/);assert.doesNotMatch(idle,/smile|serious|fetch\(|avatar-video/);
});
test('management exposes three tabs and preserves legacy finance storage',async()=>{
 const code=await readFile(new URL('../management.js',import.meta.url),'utf8');
 for(const label of ['이벤트','사람들','목표'])assert.ok(code.includes(label));
 assert.doesNotMatch(code,/\[['"]life['"],\s*['"]인생 그래프['"]\]/);
 assert.doesNotMatch(code,/localStorage\.removeItem\(['"]myselves:finance['"]\)/);
 assert.doesNotMatch(code,/localStorage\.clear\(/);
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');assert.match(app,/result.generationFallback===true/);assert.match(app,/원문 표시/);
});
test('record notes render date title body and remove record-chat action',async()=>{
 const journey=await readFile(new URL('../journey.js',import.meta.url),'utf8');const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 assert.doesNotMatch(journey,/이 기록으로 이야기하기/);assert.match(journey,/row.append\(date,el\('h4',item.title,'record-title'\),el\('p'/);
 assert.match(app,/saved-item record-note/);assert.match(app,/날짜 미기록/);
 const {normalizeSaved}=await import('../stream.js');assert.deepEqual(normalizeSaved([{kind:'goal',text:'걷기',date:'2026-12-10'}]),[{kind:'goal',text:'걷기',date:'2026-12-10'}]);
});

test('review has four explicit chapter actions and uncached live search is opt-in',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 for(const [section,label]of [['family','가족과 생활'],['people','만난 사람들'],['events','주요 이벤트'],['life','인생 그래프']])assert.ok(app.includes(`['${section}','${label}'`));
 assert.match(app,/askRecap\(id,question\)/);assert.match(app,/const liveSearch=nextLiveSearch;nextLiveSearch=false/);assert.match(app,/\.\.\.\(liveSearch\?\{liveSearch:true\}:\{\}\)/);assert.match(app,/onProgress:events=>/);assert.match(app,/seenTrace.has\(key\)/);assert.match(app,/2019년 3월 11일 첫 출근/);
});
test('email draft preserves channel subject and template label; thanks speaks a short guide',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/channel:format==='이메일'\?'email':'message'/);assert.match(app,/draft.channel==='email'/);assert.match(app,/subject.value=draft.subject/);assert.match(app,/draft.source==='template'/);assert.match(app,/navigator.clipboard.writeText\(subject\?/);assert.match(app,/void speak\(guidance,voiceButton,\{mode:'thanks'\}\)/);assert.match(app,/idleAvatar\?\.setExpression\('idle'\)/);
});
test('prepared connection steps remain readable and cancellable without fake collection claims',async()=>{
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/나의 기록을 연결할게요/);assert.match(html,/class="onboarding-note"/);assert.match(html,/올해 이야기부터 해볼까/);
 assert.equal((app.match(/await connectionStep\(signal\)/g)||[]).length,3);
 const source=app.slice(app.indexOf('function connectionStep('),app.indexOf('async function connectSources('));
 let callback,cleared=false;const wait=new Function('setTimeout','clearTimeout',source+'return connectionStep;')((fn,ms)=>{assert.equal(ms,500);callback=fn;return 1;},()=>{cleared=true;});
 const controller=new AbortController();const pending=wait(controller.signal);controller.abort();await assert.rejects(pending);assert.equal(cleared,true);
 const second=wait(new AbortController().signal);callback();await second;
});
