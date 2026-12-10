import { readEvents, safeSource, normalizeSaved, boundedHistory, speechChunks, playSpeechSequence } from './stream.js';
import { playPCMStream, speechForAnswer } from './pcm-player.js';
import { buildMailto } from './mailto.js';
import { installManagement } from './management.js';
import { renderRecap } from './journey.js';
import { installAvatar } from './avatar.js';
import { watchRetrieval, createAcknowledgement } from './retrieval.js';
import { installIdleAvatar } from './idle-avatar.js';
import { routeMessage, managementForMessage } from './routing.js';
import {preparedNotice,revealPrepared} from './reveal.js';

const $ = selector => document.querySelector(selector);
const node = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = String(text); return el; };

let SOURCES = [];
const sourcesKey = 'myselves:sources';
let selectedSources = [];
try { selectedSources = JSON.parse(sessionStorage.getItem(sourcesKey) || '[]'); } catch { selectedSources = []; }
if (!Array.isArray(selectedSources)) selectedSources = [];

const modes = {
  review: {
    hint: '한 해의 변화와 기억을 돌아봐요.',
    prompts: [
      '올 한해도 끝나가. 올해 내가 어땠는지 한번 쭉 확인하고 정리해줄래?',
      '가족과 생활 쪽부터 보여줘',
      '올해 만난 사람들 이야기해줘',
    ],
  },
  thanks: {
    hint: '고마운 사람에게 보낼 초안을 함께 만들어요.',
    prompts: [
      '올한해 고마웠던 사람들한테 감사 메시지 보내고 싶은데 가능해?',
      '자주 나온 이름 기준으로 감사 초안 만들어줘',
    ],
  },
  goals: {
    hint: '지나온 이야기에서 다음 한 걸음으로.',
    prompts: [
      '올해 나는 이렇게 살았구나. 내년엔 어떤 목표를 잡고 살면 좋을까?',
      '올해 패턴을 보고 내년 목표 후보를 잡아줘',
    ],
  },
  conversation: {
    hint: '오래 반복된 바람과 지금의 나를 이어요.',
    prompts: [
      '내가 진짜 원하는 게 뭘까? 나는 뭘 하고 싶을까? 어떻게 살고 싶은 걸까?',
      '예전에 품었던 생각과 지금이 어떻게 이어져?',
    ],
  },
};

let mode = 'review', history = [], controller = null, audio = null, audioUrl = null, busy = false, run = 0;
let saved = [];
let waitTimer = null, currentYear = 2026, speechActive = false, celebratedYear = false;
let activeSection = null, idleAvatar = null, nextLiveSearch=false;
const LIVE_DEMO_QUESTION='2019년 3월 11일 첫 출근 때 나는 무엇을 느꼈고 무엇을 바꾸고 싶어 했어?';
let questionVersion=0;const pendingJobs=new Set();const completedTurns=new Map();
const acknowledgement=createAcknowledgement({onPlaying:playing=>{document.body.classList.toggle('acknowledging',playing);}});
let sourceController = null;
const onboardKey = 'myselves:onboarded';

function clearWait() { if (waitTimer !== null) clearInterval(waitTimer); waitTimer = null; }
try { saved = normalizeSaved(JSON.parse(localStorage.getItem('myselves:choices') || '[]')); } catch {}

function notice(text = '', error = false) {
  $('#notice').hidden = !text;
  $('#notice').textContent = text;
  $('#notice').classList.toggle('error', error);
}
function setState(text, speaking = false) {
  $('#presence-state').textContent = text;
  document.body.classList.toggle('speaking', speaking);
}
function setBusy(value) {
  busy = value;
  $('#send').disabled = value && !speechActive;
  $('#stop').hidden = !value;
  $('#model').disabled = value;
  $('#year').disabled = value;

}
function clearAudio() {
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); audio = null; }
  if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
  document.body.classList.remove('speaking');
}
function stop() {
  idleAvatar?.setExpression('idle');
  acknowledgement.stop();
  const stoppedSpeech = speechActive;
  speechActive = false;
  run++; clearWait(); controller?.abort(); controller = null; clearAudio(); setBusy(false);
  setState('중단됨');
  notice(stoppedSpeech
    ? '음성 재생을 중단했어요. 완료된 답변과 대화 기록은 그대로 유지돼요.'
    : '요청을 중단했어요. 완료되지 않은 답변은 대화 맥락에 포함하지 않아요.');
}
function scrollMessages() { $('#messages').scrollTop = $('#messages').scrollHeight; }

function renderSuggestions() {
  $('#suggestions').replaceChildren();
  [modes.review.prompts[0]].forEach(text => {
    const button = node('button', '', '올해 돌아보기');
    button.type = 'button';
    button.addEventListener('click', () => { $('#message').value = text; $('#chat-form').requestSubmit(); });
    $('#suggestions').append(button);
  });
  if(saved.some(item=>item.kind==='goal')){const checkin=node('button','quiet','내 목표 이어보기');checkin.type='button';checkin.addEventListener('click',()=>{if(busy&&!speechActive)return;$('#message').value='내가 정해둔 목표를 기준으로 요즘 어떻게 지내는지 같이 점검해보자.';$('#chat-form').requestSubmit();});$('#suggestions').append(checkin);}
  const live=node('button','quiet','과거 기록 직접 찾아보기');live.type='button';live.addEventListener('click',()=>{if(busy&&!speechActive)return;nextLiveSearch=true;$('#message').value=LIVE_DEMO_QUESTION;$('#chat-form').requestSubmit();});$('#suggestions').append(live);
}
function persist() {
  try { localStorage.setItem('myselves:choices', JSON.stringify(saved)); }
  catch { notice('브라우저 저장 공간을 사용할 수 없어 이번 화면에서만 유지돼요.', true); }
  renderSaved();
}
function save(kind, text) {
  text = text.trim().slice(0, 300); if (!text) return false;
  if (!saved.some(item => item.kind === kind && item.text === text)) saved.push({kind, text, date:new Date().toLocaleDateString('sv-SE')});
  saved = saved.slice(-100); persist(); return true;
}
function renderSaved() {
  const goals=saved.filter(item=>item.kind==='goal');
  $('#saved-count').textContent = goals.length;
  $('#saved-items').replaceChildren();
  if (!goals.length) $('#saved-items').append(node('p', '', '등록한 목표가 없습니다.'));
  saved.forEach((item, index) => {
    if(item.kind!=='goal')return;
    const el = node('article', 'saved-item record-note');
    const date=node('time','record-date',item.date||'날짜 미기록');if(item.date)date.dateTime=item.date;
    el.append(date,node('h3','record-title','목표'),node('p','record-body',item.text));
    const remove = node('button', '', '삭제');
    remove.type = 'button';
    remove.setAttribute('aria-label', `${item.text} 삭제`);
    remove.addEventListener('click', () => { saved.splice(index, 1); persist(); });
    el.append(remove);
    $('#saved-items').append(el);
  });
}

function addMessage(role, text) {
  $('#welcome').hidden = true;
  const el = node('article', `message ${role}`);
  el.append(node('div', 'message-label', role === 'user' ? '나' : '답변'));
  const content = node('div', 'answer-text', text);
  el.append(content);
  $('#messages').append(el);
  scrollMessages();
  return {el, content};
}
function details(parent, title) {
  const el = node('details');
  el.append(node('summary', '', title));
  parent.append(el);
  return el;
}
function renderEvidence(parent, citations) {
  const box = details(parent, `이야기의 근거 · ${citations.length}개`);
  if (!citations.length) box.append(node('p', '', '이 응답에 제공된 근거가 없어요. 기록과 맞는지 확인해 주세요.'));
  citations.forEach(c => {
    const item = node('div', 'evidence');
    item.append(node('strong', '', c.title || '기록'), node('small', '', c.date || ''), node('p', '', c.excerpt || ''));
    const href = safeSource(c.source);
    if (href) {
      const link = node('a', '', '원문 보기');
      link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
      item.append(link);
    } else if (c.source) item.append(node('small', '', c.source));
    box.append(item);
  });
}
function attachFollowups(parent,responseMode,section) {
  const row=node('div','chapter-chips');
  if(responseMode==='review'){
    for(const [id,label,question] of [['family','가족과 생활','올해 가족과 생활을 함께 돌아봐줘'],['people','만난 사람들','올해 만난 사람들을 보여줘'],['events','주요 이벤트','올해 주요 이벤트를 보여줘'],['life','인생 그래프','올해 내 인생 그래프를 보여줘']]){
      const button=node('button','chapter-chip',label);button.type='button';button.addEventListener('click',()=>askRecap(id,question));row.append(button);
    }
  }
  const options=responseMode==='goals'?['내가 진짜 원하는 삶은 뭘까?']:section==='people'||responseMode==='thanks'?['고마웠던 사람에게 감사 메시지 초안 써줘','내년 목표를 제안해줘']:responseMode==='conversation'?['과거에 반복해서 원했던 것을 찾아줘']:['내년 목표를 제안해줘'];
  options.forEach(question=>{const button=node('button','chapter-chip',question);button.type='button';button.addEventListener('click',()=>{if(busy&&!speechActive)return;$('#message').value=question;$('#chat-form').requestSubmit();});row.append(button);});parent.append(row);
}

async function attachThanksPanel(parent) {
  try {
    const response=await fetch('/api/recap?section=people');if(!response.ok)throw await responseError(response);
    const data=await response.json();parent.append(renderRecap(data,{ask:askRecap,thanks:openThanksDraft}));
  } catch(error){notice(error.message,true);}
}
async function openThanksDraft(person, format = '카카오 메시지') {
  if(busy&&!speechActive)return;if(speechActive)stop();
  const current=++run;controller=new AbortController();setBusy(true);idleAvatar?.setExpression('idle');notice('감사 초안을 작성하고 있어요…');
  try {
    const response=await fetch('/api/thanks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({personId:person.id,channel:format==='이메일'?'email':'message',instruction:`${format.slice(0,100)} 형식의 감사 초안을 작성해주세요. 실제 발송하지 않습니다.`}),signal:controller.signal});
    if(!response.ok)throw await responseError(response);const draft=await response.json();if(current!==run)return;
    if(draft.delivery!=='draft-only'||typeof draft.draft!=='string')throw new Error('확인 가능한 감사 초안을 받지 못했어요.');
    const {el}=addMessage('assistant',`${draft.recipient.name}에게 전할 감사 초안이에요. 실제 발송은 하지 않아요.`);
    const box=node('div','draft-box');let subject=null;if(draft.channel==='email'){const subjectLabel=node('label','','제목');subject=node('input','draft-subject');subject.type='text';subject.maxLength=200;subject.value=draft.subject||'';subjectLabel.append(subject);box.append(subjectLabel);}if(draft.source==='template')box.append(node('p','yr-note',draft.warning||'기본 감사 초안입니다. 내용을 확인하고 수정해 주세요.'));const label=node('label','','감사 메시지 수정');const area=node('textarea','draft-text');area.rows=8;area.value=draft.draft;label.append(area);box.append(label);
    const actions=node('div','draft-actions');const review=node('button','quiet','초안 확인');review.type='button';const preview=node('p','answer-text');preview.hidden=true;review.addEventListener('click',()=>{preview.textContent=subject?`${subject.value}\n\n${area.value}`:area.value;preview.hidden=false;});
    const copy=node('button','quiet','초안 복사');copy.type='button';copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(subject?`${subject.value}\n\n${area.value}`:area.value);notice('초안을 복사했어요. 이 앱에서 발송하지 않았어요.');}catch{area.focus();area.select();notice('텍스트를 선택했어요. 직접 복사해 주세요.');}});
    actions.append(review,copy);
    if(draft.channel==='email'){const recipientLabel=node('label','','받는 이메일 (모르면 비워두세요)');const recipient=node('input','draft-recipient');recipient.type='email';recipient.autocomplete='email';recipient.placeholder='name@example.com';recipientLabel.append(recipient);box.append(recipientLabel);const mail=node('a','quiet','메일 앱에서 열기');mail.href=buildMailto({subject:subject.value,body:area.value});mail.addEventListener('click',event=>{try{mail.href=buildMailto({to:recipient.value,subject:subject.value,body:area.value});notice('메일 앱의 작성 창으로 연결해요. 발송은 직접 확인해주세요.');}catch(error){event.preventDefault();notice(error.message,true);}});actions.append(mail);}
    box.append(actions,preview,node('p','yr-note',`${format} 형식 · 연락처 추정 없음 · 실제 발송 없음`));el.append(box);notice();scrollMessages();
  }catch(error){if(current===run)notice(error.message,true);}finally{if(current===run){setBusy(false);controller=null;}}
}
async function loadRecap(section,parent,signal) {
  const response=await fetch(`/api/recap?section=${encodeURIComponent(section)}`,{signal});if(!response.ok)throw await responseError(response);
  const data=await response.json();return data;
}
function askRecap(section,question){if(busy&&!speechActive)return;if(speechActive)stop();mode='review';activeSection=section;$('#year').value=String(currentYear);$('#message').value=question;$('#chat-form').requestSubmit();}
async function responseError(response) {
  let data;
  try { data = await response.json(); } catch {}
  return new Error(data?.error || `요청을 완료하지 못했어요 (${response.status}). 연결을 확인하고 다시 시도해 주세요.`);
}

async function speak(text,button,context={}){
  if(busy)return;acknowledgement.stop();const current=++run;controller=new AbortController();speechActive=true;setBusy(true);notice();button.disabled=true;idleAvatar?.setExpression('idle');setState('음성 준비 중');
  try{
    if(context.celebrate&&!celebratedYear&&idleAvatar?.playOnce){
      setState('한 해를 돌아보며');
      const played=await idleAvatar.playOnce('applause',{signal:controller.signal});
      if(current!==run)return;
      celebratedYear=played;setState('음성 준비 중');
    }
    await playPCMStream(text,{signal:controller.signal,onPlaying:()=>{if(current===run){setState('말하는 중',true);idleAvatar?.setExpression('talking');}}});
    if(current===run)setState('대기 중');
  }catch(error){
    if(current!==run)return;
    if(error.code==='STREAM_UNSUPPORTED'){
      notice('스트리밍 미지원 서버예요. 일반 음성 듣기를 선택할 수 있어요.');
      if(!button.fallbackButton){const fallback=node('button','quiet audio-button','일반 음성 듣기 (스트리밍 미지원)');fallback.type='button';fallback.addEventListener('click',()=>speakWhole(text,fallback,context));button.after(fallback);button.fallbackButton=fallback;}
    }else if(error.name!=='AbortError')notice(error.message,true);
  }finally{button.disabled=false;button.textContent='음성 다시 듣기';if(current===run){idleAvatar?.setExpression('idle');speechActive=false;setBusy(false);controller=null;}}
}

async function speakWhole(text, button, context = {}) {
  if (busy) return;
  acknowledgement.stop();
  const current = ++run;
  controller = new AbortController();
  const signal = controller.signal;
  speechActive = true;
  idleAvatar?.setExpression('idle');
  setBusy(true);
  notice();
  button.disabled = true;
  try {
    const chunks = speechChunks(text);
    if (!chunks.length) throw new Error('읽을 답변이 없어요.');
    await playSpeechSequence(chunks, signal, async (chunk, index, total) => {
      setState(`Qwen 음성 준비 중 · ${index + 1}/${total}구간`);
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({text: chunk}),
        signal,
      });
      if (!response.ok) throw await responseError(response);
      if ((response.headers.get('content-type') || '').includes('application/json')) {
        const data = await response.json();
        const source = safeSource(data.url);
        if (!source) throw new Error('재생 가능한 음성 주소를 받지 못했어요.');
        return source;
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error('음성 응답이 비어 있어요.');
      return blob;
    }, async (media, index, total) => {
      clearAudio();
      const source = typeof media === 'string' ? media : (audioUrl = URL.createObjectURL(media));
      audio = new Audio(source);
      const player = audio;
      await new Promise((resolve, reject) => {
        const cleanup = () => { signal.removeEventListener('abort', abort); player.onended = null; player.onerror = null; };
        const finish = (error) => { cleanup(); error ? reject(error) : resolve(); };
        const abort = () => finish(new DOMException('음성 재생 중단', 'AbortError'));
        player.onended = () => finish();
        player.onerror = () => finish(new Error('음성을 재생하지 못했어요. 다시 시도해 주세요.'));
        signal.addEventListener('abort', abort, {once: true});
        if (signal.aborted) { abort(); return; }
        player.play().then(() => {
          if (!signal.aborted){idleAvatar?.setExpression('talking');setState('말하는 중',true);}
        }, finish);
      });
      clearAudio();
    });
    if (current === run) setState('대기 중');
  } catch (error) {
    if (current === run) {
      setState('텍스트로 이야기를 이어가요.');
      if (error.name !== 'AbortError') {
        notice(error.name === 'NotAllowedError'
          ? '브라우저가 자동 재생을 막았어요. 답변 아래 음성 듣기를 눌러주세요.'
          : `음성 오류: ${error.message}`, true);
      }
    }
  } finally {
    button.disabled = false;
    button.textContent = '음성 다시 듣기';
    if (current === run) { idleAvatar?.setExpression('idle');speechActive = false; clearAudio(); setBusy(false); controller = null; }
  }
}

async function submit(event) {
  event.preventDefault();
  const message = $('#message').value.trim();
  if (!message || (busy && !speechActive)) return;
  if(speechActive)stop();
  acknowledgement.stop();const questionId=++questionVersion;
  const liveSearch=nextLiveSearch;nextLiveSearch=false;

  const route=routeMessage(message,{year:$('#year').value===''?null:Number($('#year').value),currentYear,section:activeSection});activeSection=null;
  const {year,recapSection}=route;const destination=managementForMessage(message,{year,currentYear});if(destination&&!liveSearch)void management.open(destination);const requestMode=route.mode;idleAvatar?.setExpression('idle');
  if(requestMode==='thanks'){addMessage('user',message);$('#message').value='';const guidance='좋아. 누구에게 마음을 전할까? 함께했던 기록을 보고 감사 인사를 써보자.';const {el}=addMessage('assistant',guidance);const voiceButton=node('button','quiet audio-button','음성 듣기');voiceButton.type='button';voiceButton.addEventListener('click',()=>speak(guidance,voiceButton,{mode:'thanks'}));el.append(voiceButton);if($('#voice').checked)void speak(guidance,voiceButton,{mode:'thanks'});await attachThanksPanel(el);attachFollowups(el,'thanks');return;}
  const current = ++run;
  controller = new AbortController();
  clearAudio(); setBusy(true); notice();
  if($('#voice').checked)acknowledgement.play('응, 확인해볼게.');
  const responseMode = requestMode;
  const previous = boundedHistory(history);
  addMessage('user', message);
  $('#message').value = '';
  const reply = addMessage('assistant', liveSearch?'AutoRAG Agent가 원문을 직접 검색하고 있어.':'답변 준비 중…');
  setState('답변 준비 중');
  const waiting = node('p', 'message-label', '0초 경과');
  reply.el.append(waiting);
  const started = Date.now();
  let stage = liveSearch?'AutoRAG Agent 원문 검색 요청':'답변 준비';
  clearWait();
  waitTimer = setInterval(() => {
    waiting.textContent = `${Math.floor((Date.now() - started) / 1000)}초 · ${stage}`;
  }, 1000);
  const traceBox = details(reply.el, '근거 및 처리 정보');
  traceBox.open = liveSearch;
  if(liveSearch)reply.el.append(node('p','live-agent-label','AutoRAG Agent 원문 검색 · 캐시 없이 원문 탐색'));
  const traceList = node('ol', 'trace-list');
  traceBox.append(waiting,traceList);
  let partial = '', result = null, pending=null, recapData=null;
  const seenTrace=new Set();
  const addTrace = event => {
    const key=JSON.stringify(event);if(seenTrace.has(key))return;seenTrace.add(key);
    traceList.append(node('li', '', `${event.stage ? event.stage + ' · ' : ''}${event.message || JSON.stringify(event)}`));
  };
  async function complete(result){
    const data=result.card?.data||recapData;
    const card=data?renderRecap(data,{ask:askRecap,thanks:openThanksDraft}):null;
    const cached=preparedNotice(result);
    if(cached&&questionId===questionVersion&&current===run){
      clearWait();acknowledgement.stop();reply.content.textContent=cached;
      reply.el.append(node('small','message-label',cached));
      waiting.textContent='저장된 기록 표시 중';
      const rows=card?[...card.querySelectorAll('.recap-item')]:[];
      rows.forEach(row=>row.hidden=true);
      const pieces=card?[card,...rows]:[];
      const done=await revealPrepared({text:result.answer,cards:pieces,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,isCurrent:()=>questionId===questionVersion&&current===run,onText:text=>{reply.content.textContent=text;scrollMessages();},onCard:part=>{if(part===card)reply.el.append(card);else part.hidden=false;scrollMessages();}});
      if(!done)return;
    }else{reply.content.textContent=result.answer;if(card)reply.el.append(card);}
    if(result.generationFallback===true){reply.el.querySelector('.message-label').textContent='원문 표시';reply.el.append(node('p','fallback-warning',typeof result.warning==='string'?result.warning:'답변을 생성하지 못해 확인된 원문을 표시합니다.'));}
    if(questionId===questionVersion)clearWait();
    waiting.textContent = `${result.generationFallback===true?'원문 표시':'답변 완료'} · ${Math.floor((Date.now() - started) / 1000)}초`;traceBox.append(waiting);
    completedTurns.set(questionId,[{role:'user',content:message},{role:'assistant',content:result.answer}]);
    history=[...completedTurns.entries()].sort((a,b)=>a[0]-b[0]).flatMap(([,turn])=>turn);
    if (Array.isArray(result.trace)) result.trace.forEach(entry => addTrace(typeof entry === 'string' ? {message: entry} : entry));
    if (!traceList.children.length) traceList.append(node('li', '', '서버가 호출 상세를 제공하지 않았어요.'));
    traceBox.querySelector('summary').textContent = '근거 및 처리 정보';
    const evidenceLabel={'annual-review':`관련 기록 ${Number(result.reviewedRecords)||0}개 전체 검토`, 'tagged-index':`태깅된 기록 ${Number(result.matchedCount)||0}건에서 바로 찾음`, 'local-index':result.model?'로컬 기록 조회 · Qwen 대화':'구조화된 로컬 기록 조회','prepared':'원문을 확인해 준비한 근거 · 실시간 Agent 검색 아님','snapshot':'기존 회고 자료 기반','agent-cache':'이전에 확인한 검색 결과 기반','agent-live':'이번 요청의 Agent 검색 결과 기반'}[result.evidenceMode]||'응답 근거 방식 미제공';
    traceBox.append(node('p','message-label',evidenceLabel));
    if(['annual-review','tagged-index','agent-live','agent-cache','local-index'].includes(result.evidenceMode))reply.el.append(node('small','message-label',evidenceLabel));
    if (result.model) traceBox.append(node('p', 'message-label', `Qwen 본문 응답 모델 · ${result.model}`));
    renderEvidence(traceBox, Array.isArray(result.citations) ? result.citations : []);
    if(liveSearch){traceBox.open=true;traceBox.querySelector('details')?.setAttribute('open','');}
    attachFollowups(reply.el,responseMode,recapSection);

    const voiceButton = node('button', 'quiet audio-button', '음성 듣기');
    voiceButton.type = 'button';
    voiceButton.addEventListener('click', () => speak(speechForAnswer(result), voiceButton,{mode:responseMode,question:message,celebrate:recapSection==='overview'}));
    reply.el.append(voiceButton);
    if(questionId===questionVersion&&!busy)setState('대기 중');
    if(questionId===questionVersion)scrollMessages();
    if(questionId===questionVersion&&!busy&&$('#voice').checked)await speak(speechForAnswer(result),voiceButton,{mode:responseMode,question:message,celebrate:recapSection==='overview'});
  }
  try {
    if(recapSection&&route.queryKind!=='aggregate'){try{recapData=await loadRecap(recapSection,reply.el,controller.signal);}catch(error){if(controller.signal.aborted)throw error;reply.el.append(node('p','yr-note',`회고 카드: ${error.message}`));}}
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        message,
        history: previous,
        goals:saved.filter(item=>item.kind==='goal').slice(-8).map(item=>item.text),
        mode: requestMode,
        year,
        model: $('#model').value || null,
        recapSection,
        ...(liveSearch?{liveSearch:true}:{}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw await responseError(response);
    await readEvents(response.body, event => {
      if (current !== run) return;
      if(event.type==='error'){addTrace({stage:event.code||'error',message:event.error});throw new Error(typeof event.error==='string'?event.error:'답변 연결에 실패했어요. 다시 시도해 주세요.');}
      if (event.type === 'trace') { addTrace(event); stage = event.message || event.stage || '응답 대기'; }
      if (event.type === 'delta') { partial += event.text || ''; reply.content.textContent = partial; scrollMessages(); }
      if(event.type==='pending')pending=event;
      if (event.type === 'answer') { result = event; }
    });
    if (current !== run) return;
    if(pending&&!result){
      if(typeof pending.jobId!=='string'||!pending.jobId)throw new Error('검색 요청을 시작하지 못했어요. 다시 질문해 주세요.');
      clearWait();setBusy(false);controller=null;reply.content.textContent=pending.message||'잠깐만, 예전에 네가 뭐라고 했는지 살펴볼게.';setState('기록 확인 중');
      const progressNote=node('p','message-label','전체 기록을 나눠 확인하고 있어.');if(pending.reviewKind==='annual')reply.el.append(progressNote);
      const cancel=node('button','quiet','검색 중단');cancel.type='button';reply.el.append(cancel);
      const retry=()=>{const button=node('button','quiet','답변 다시 시도');button.type='button';button.addEventListener('click',()=>{if(busy&&!speechActive)return;nextLiveSearch=liveSearch;$('#message').value=message;$('#chat-form').requestSubmit();});reply.el.append(button);};
      const job=watchRetrieval(pending.jobId,{
        maxMs:pending.reviewKind==='annual'?1800000:liveSearch?240000:180000,
        onState:data=>{if(data.status==='pending'){if(pending.reviewKind==='annual')progressNote.textContent=`${data.processed||0} / ${data.total||pending.total||0}개 확인 · ${data.batch||0} / ${data.batches||0}묶음`;waiting.textContent=`${data.queued?'대기 중':'검색 중'} · ${data.elapsedSeconds??0}초 · ${data.stage||'원문 확인 중'}`;if(liveSearch)traceBox.open=true;}},
        onProgress:events=>{events.forEach(addTrace);if(liveSearch)traceBox.open=true;},
        onReady:data=>{pendingJobs.delete(job);cancel.remove();progressNote.remove();complete(data);},
        onError:text=>{pendingJobs.delete(job);cancel.remove();progressNote.remove();reply.content.textContent=text;waiting.textContent='검색 미완료';retry();if(questionId===questionVersion&&!busy){acknowledgement.stop();setState('대기 중');}}
      });pendingJobs.add(job);
      cancel.addEventListener('click',()=>{job.cancel();pendingJobs.delete(job);cancel.remove();progressNote.remove();reply.content.textContent='검색 결과 확인을 중단했어요.';retry();if(questionId===questionVersion){acknowledgement.stop();setState('대기 중');}});
      if($('#voice').checked)acknowledgement.play(reply.content.textContent);
      return;
    }
    if (!result || !result.answer) throw new Error('완료된 답변을 받지 못했어요. 다시 보내 주세요.');
    setBusy(false);await complete(result);
  } catch (error) {
    if (current !== run) {
      waiting.textContent = '중단됨';
      reply.content.textContent = partial ? `${partial}\n\n[중단된 답변]` : '답변 생성을 중단했어요.';
      return;
    }
    waiting.textContent = '응답 실패';
    reply.content.textContent = partial ? `${partial}\n\n[완료되지 않은 답변]` : '이야기를 가져오지 못했어요.';
    notice(error.message, true);
    setState('연결을 확인한 뒤 다시 이야기해 주세요.');
    const retry = node('button', 'quiet', '답변 다시 시도');
    retry.type = 'button';
    retry.addEventListener('click', () => { if(busy&&!speechActive)return;nextLiveSearch=liveSearch;$('#message').value = message;$('#chat-form').requestSubmit(); });
    reply.el.append(retry);
  } finally {
    if (current === run && !audio) { clearWait(); setBusy(false); controller = null; }
  }
}

async function loadStatus() {
  $('#service-status').textContent = '설정 확인 중…';
  try {
    const response = await fetch('/api/status');
    if (!response.ok) throw await responseError(response);
    const data = await response.json();
    const selected = $('#model').value;
    $('#model').replaceChildren(new Option('서버 기본 모델', ''));
    for (const model of data.models || []) $('#model').append(new Option(model.label || model.id, model.id));
    if ([...$('#model').options].some(option => option.value === selected)) $('#model').value = selected;
    if (Number.isInteger(data.year)) currentYear = data.year;
    $('#service-status').textContent = `기록 검색 ${data.agent?.available ? '설정됨' : '설정 확인 필요'} · Qwen 음성 ${data.qwen?.ttsConfigured ? '설정됨' : '설정 필요'} · 설정 정보이며 실제 호출 성공을 뜻하지 않아요.`;
    if (!data.agent?.available) notice(data.agent?.message || '기록 검색 서버에 연결하지 못했어요. 설정을 확인한 뒤 다시 시도해 주세요.', true);
  } catch (error) {
    $('#service-status').textContent = '서버 연결 확인 필요';
    notice(error.message, true);
  }
}

async function renderSources() {
  const list=$('#source-list');list.replaceChildren(node('p','','기존 자료 확인 중…'));$('#sync-start').disabled=true;
  try {
    const response=await fetch('/api/sources');if(!response.ok)throw await responseError(response);const data=await response.json();SOURCES=data.sources||[];list.replaceChildren();
    SOURCES.forEach(source=>{const label=node('label','source-item');const input=node('input');input.type='checkbox';input.name='source';input.value=source.id;input.checked=source.available&&(selectedSources.length?selectedSources.includes(source.id):true);input.disabled=!source.available;const text=node('span','source-copy');text.append(node('strong','',source.label),node('small','',`${source.available?'기존 자료 있음':'준비된 자료 없음'} · ${source.description||''}`));label.append(input,text);list.append(label);});
    $('#sync-start').disabled=!SOURCES.some(s=>s.available);
  }catch(error){list.replaceChildren(node('p','',error.message));const retry=node('button','quiet','자료 다시 확인');retry.type='button';retry.addEventListener('click',renderSources);list.append(retry);}
}
function connectionStep(signal,ms=500){return new Promise((resolve,reject)=>{signal.throwIfAborted();const abort=()=>{clearTimeout(timer);reject(signal.reason);};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});});}
async function connectSources() {
  const selected=[...document.querySelectorAll('#source-list input:checked')].map(el=>el.value).filter(id=>SOURCES.some(s=>s.id===id&&s.available));
  if(!selected.length){$('#source-notice').textContent='기존 자료가 있는 출처를 하나 이상 선택해 주세요.';return;}
  sourceController=new AbortController();const signal=sourceController.signal;$('#sync-start').disabled=true;$('#sync-skip').disabled=true;$('#sync-progress').hidden=false;$('#source-notice').textContent='';
  $('#sync-log').replaceChildren();$('#sync-bar-fill').style.width='10%';$('#sync-status').textContent='선택한 기록을 확인하고 있어요';
  try {
    const response=await fetch('/api/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sources:selected}),signal});if(!response.ok)throw await responseError(response);const data=await response.json();signal.throwIfAborted();
    if(!data.connected?.length)throw new Error('연결 가능한 기존 자료가 없어요.');
    $('#sync-bar-fill').style.width='40%';$('#sync-log').append(node('li','','선택한 기록 확인 완료'));$('#sync-status').textContent='준비된 기록을 연결했어요';await connectionStep(signal);
    $('#sync-bar-fill').style.width='75%';$('#sync-log').append(node('li','','기존 인덱스 연결 완료'));$('#sync-status').textContent='대화 화면을 준비하고 있어요';await connectionStep(signal);
    $('#sync-bar-fill').style.width='100%';$('#sync-log').append(node('li','','대화 준비 완료'));$('#sync-status').textContent='이제 이야기할 준비가 됐어요';await connectionStep(signal);signal.throwIfAborted();
    selectedSources=data.connected;try{sessionStorage.setItem(sourcesKey,JSON.stringify(selectedSources));}catch{}enterApp();
  }catch(error){if(!signal.aborted){$('#source-notice').textContent=error.message;$('#sync-status').textContent='연결 준비 실패 · 다시 시도해 주세요.';}}
  finally{sourceController=null;$('#sync-start').disabled=false;$('#sync-skip').disabled=false;}
}

function enterApp() {
  $('#onboarding').hidden = true;
  $('#app-main').hidden = false;
  $('#reset-onboarding').hidden = false;
  document.body.classList.add('app-ready');
  loadStatus();
  if(!$('#message').value.trim())$('#message').value=modes.review.prompts[0];
  $('#message').focus();
}

function resetOnboarding() {
  nextLiveSearch=false;questionVersion++;pendingJobs.forEach(job=>job.cancel());pendingJobs.clear();
  stop();
  sourceController?.abort();
  try{sessionStorage.removeItem(onboardKey);}catch{}
  $('#app-main').hidden = true;
  $('#onboarding').hidden = false;
  $('#reset-onboarding').hidden = true;
  document.body.classList.remove('app-ready');
  $('#sync-progress').hidden = true;
  $('#sync-bar-fill').style.width = '0%';
  $('#sync-log').replaceChildren();
  $('#sync-start').disabled = false;
  $('#sync-skip').disabled = false;
  renderSources();
}

$('#chat-form').addEventListener('submit', submit);
$('#message').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#chat-form').requestSubmit();
  }
});
$('#stop').addEventListener('click', stop);
$('#year').addEventListener('input', () => { $('#year').dataset.edited = 'true'; });
$('#voice').addEventListener('change', () => { if(!$('#voice').checked){acknowledgement.stop();if(speechActive)stop();} });
$('#status-retry').addEventListener('click', loadStatus);
$('#reset').addEventListener('click', () => {
  nextLiveSearch=false;questionVersion++;pendingJobs.forEach(job=>job.cancel());pendingJobs.clear();
  stop();
  history = [];completedTurns.clear();celebratedYear=false;
  $('#messages').querySelectorAll('.message').forEach(el => el.remove());
  $('#welcome').hidden = false;
  $('#message').value = '';
  notice();
  setState('대기 중');
  renderSuggestions();
  $('#message').focus();
});
$('#reset-onboarding').addEventListener('click', resetOnboarding);
$('#portrait').addEventListener('error', () => { $('#portrait').hidden = true; $('#photo-fallback').hidden = false; });
if ($('#portrait').complete && !$('#portrait').naturalWidth) { $('#portrait').hidden = true; $('#photo-fallback').hidden = false; }

$('#open-saved').addEventListener('click',()=>$('#saved-dialog').showModal());
$('#close-saved').addEventListener('click',()=>$('#saved-dialog').close());
$('#message').addEventListener('input',()=>{acknowledgement.stop();if(speechActive){stop();notice();}});
$('#goal-form').addEventListener('submit', event => {
  event.preventDefault();
  if (save('goal', $('#goal').value)) $('#goal').value = '';
});
$('#sync-start').addEventListener('click', connectSources);
$('#sync-skip').addEventListener('click', connectSources);

renderSources();
renderSuggestions();
renderSaved();
installAvatar({ notice, getAutoSend:()=>$('#voice-auto-send').checked, onStart:()=>{acknowledgement.stop();if(speechActive){stop();notice();}} });
idleAvatar=installIdleAvatar();

window.addEventListener('pagehide',()=>{sourceController?.abort();acknowledgement.stop();pendingJobs.forEach(job=>job.cancel());pendingJobs.clear();});

const management=installManagement({ask:askRecap,thanks:openThanksDraft,openGoals:()=>$('#saved-dialog').showModal()});
