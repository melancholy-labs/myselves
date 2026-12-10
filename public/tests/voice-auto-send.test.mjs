import test from 'node:test';
import assert from 'node:assert/strict';
import {installAvatar} from '../avatar.js';

function harness({native=true,draft='',automatic=true}={}){
 const keys=['window','document','MutationObserver','navigator','MediaRecorder','fetch'];
 const originals=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const handlers=new Map(),inputHandlers=new Map(),buttons=new Map(),commands=[];let mic,submits=0,stopped=0,recorder;
 const input={value:draft,maxLength:4000,focus(){},addEventListener(name,fn){inputHandlers.set(name,fn);}};
 const send={disabled:false};const form={requestSubmit(){submits++;assert.equal(mic.textContent,'음성 입력');}};
 const button=()=>({setAttribute(){},addEventListener(name,fn){this[name]=fn;},disabled:false});
 const win={addEventListener(name,fn){handlers.set(name,fn);}};
 class Recorder{static isTypeSupported(){return true;}constructor(){recorder=this;this.state='inactive';}start(){this.state='recording';}stop(){this.state='inactive';this.done=this.onstop?.();}}
 if(native)win.webkit={messageHandlers:{dictation:{postMessage(value){commands.push(value);}}}};else win.MediaRecorder=Recorder;
 const values={window:win,document:{createElement(){return mic=button();},querySelector(id){if(id==='#message')return input;if(id==='#send')return send;if(id==='#stop')return {before(){}};if(id==='#chat-form')return form;if(!buttons.has(id))buttons.set(id,button());return buttons.get(id);}},MutationObserver:class{observe(){}},navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stopped++;}}]})}},MediaRecorder:Recorder,fetch:async()=>({ok:true,json:async()=>({text:'음성 질문',provider:'qwen'})})};
 for(const [key,value]of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const api=installAvatar({notice(){},getAutoSend:()=>automatic});
 return {input,send,commands,api,handlers,buttons,get mic(){return mic;},get submits(){return submits;},get stopped(){return stopped;},setAuto(value){automatic=value;},edit(value){input.value=value;inputHandlers.get('input')?.();},nativeDone(text='음성 질문'){handlers.get('myselves-dictation')({detail:{text,done:true,provider:'qwen'}});},async browserDone(){recorder.ondataavailable({data:new Blob(['audio'])});recorder.stop();await recorder.done;},restore(){api.cancel();for(const key of keys){if(originals[key])Object.defineProperty(globalThis,key,originals[key]);else delete globalThis[key];}}};
}
const flush=()=>new Promise(resolve=>queueMicrotask(resolve));

test('opt-in native transcript submits once only after recorder finishes',async()=>{const h=harness();try{await h.mic.click();await h.mic.click();h.nativeDone();await flush();assert.equal(h.submits,1);assert.equal(h.input.value,'음성 질문');assert.deepEqual(h.commands,['start','finish']);h.nativeDone('late duplicate');await flush();assert.equal(h.submits,1);}finally{h.restore();}});
test('manual setting, existing drafts and edits remain reviewed input',async()=>{for(const opts of [{automatic:false},{draft:'기존 초안'},{edit:true}]){const h=harness(opts);try{await h.mic.click();if(opts.edit){h.edit('수정');h.edit('');}h.nativeDone();await flush();assert.equal(h.submits,0);assert.equal(h.input.value,opts.draft?'기존 초안\n음성 질문':'음성 질문');}finally{h.restore();}}});
test('cancel, page hide, reset and disabled send prevent queued submission',async()=>{for(const action of ['cancel','pagehide','reset','disabled','toggle']){const h=harness();try{await h.mic.click();h.nativeDone();if(action==='cancel')h.api.cancel();if(action==='pagehide')h.handlers.get('pagehide')();if(action==='reset')h.buttons.get('#reset').click();if(action==='disabled')h.send.disabled=true;if(action==='toggle')h.setAuto(false);await flush();assert.equal(h.submits,0,action);}finally{h.restore();}}});
test('browser recorder uses same opt-in path and stops media tracks',async()=>{const h=harness({native:false});try{await h.mic.click();await h.browserDone();await flush();assert.equal(h.submits,1);assert.equal(h.input.value,'음성 질문');assert.ok(h.stopped>0);}finally{h.restore();}});
