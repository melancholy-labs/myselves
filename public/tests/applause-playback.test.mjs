import test from 'node:test';
import assert from 'node:assert/strict';
import {installIdleAvatar} from '../idle-avatar.js';
function setup(t){
 class Target{listeners=new Map();addEventListener(name,fn){if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(fn);}removeEventListener(name,fn){this.listeners.get(name)?.delete(fn);}emit(name){for(const fn of this.listeners.get(name)||[])fn();}}
 const classes=()=>{const names=new Set();return {add:n=>names.add(n),remove:n=>names.delete(n),contains:n=>names.has(n)};};
 const videos=[],presence={classList:classes(),querySelector:()=>({after(){}})},app={hidden:false},motion=Object.assign(new Target(),{matches:false}),doc=Object.assign(new Target(),{hidden:false}),win=new Target();
 let rejectNext=false;
 doc.querySelector=selector=>selector==='.presence'?presence:app;
 doc.createElement=()=>{const v=Object.assign(new Target(),{classList:classes(),paused:true,currentTime:0,attrs:new Set(),setAttribute(name){this.attrs.add(name);},removeAttribute(name){this.attrs.delete(name);},pause(){this.paused=true;},play(){if(rejectNext){rejectNext=false;return Promise.reject(Error('blocked'));}this.paused=false;this.emit('playing');return Promise.resolve();}});videos.push(v);return v;};
 for(const [name,value]of Object.entries({document:doc,window:win,matchMedia:()=>motion,MutationObserver:class{constructor(fn){this.fn=fn;}observe(){}}})){const old=Object.getOwnPropertyDescriptor(globalThis,name);Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name]);}
 const player=installIdleAvatar(),clip=name=>videos.find(v=>name==='idle'?v.src==='/api/avatar-idle.mp4':v.src?.endsWith('expression='+name));
 return {player,clip,doc,win,motion,rejectNext:()=>rejectNext=true};
}
test('applause plays once, resolves true and returns to looping idle',async t=>{
 const {player,clip}=setup(t);const done=player.playOnce('applause');const applause=clip('applause');
 assert.equal(applause.loop,false);assert.equal(applause.attrs.has('loop'),false);assert.equal(applause.muted,true);assert.equal(applause.classList.contains('visible'),true);
 applause.emit('ended');assert.equal(await done,true);assert.equal(clip('idle').loop,true);assert.equal(clip('idle').classList.contains('visible'),true);assert.equal(applause.paused,true);
});
test('new speech expression cancels applause and ignores stale playing/ended events',async t=>{
 const {player,clip}=setup(t);const done=player.playOnce('applause');player.setExpression('talking');assert.equal(await done,false);
 clip('applause').emit('playing');clip('applause').emit('ended');assert.equal(clip('talking').classList.contains('visible'),true);assert.equal(clip('applause').classList.contains('visible'),false);
});
test('abort, hidden, reduced motion and pagehide settle without hanging',async t=>{
 const {player,clip,doc,win,motion}=setup(t);
 const controller=new AbortController();let done=player.playOnce('applause',{signal:controller.signal});controller.abort();assert.equal(await done,false);assert.equal(clip('idle').classList.contains('visible'),true);
 done=player.playOnce('applause');doc.hidden=true;doc.emit('visibilitychange');assert.equal(await done,false);assert.equal(clip('applause').paused,true);
 doc.hidden=false;doc.emit('visibilitychange');done=player.playOnce('applause');motion.matches=true;motion.emit('change');assert.equal(await done,false);assert.equal(await player.playOnce('applause'),false);
 motion.matches=false;motion.emit('change');done=player.playOnce('applause');win.emit('pagehide');assert.equal(await done,false);assert.equal(clip('applause').paused,true);
});
test('media error and play rejection fall back to idle, invalid names never load',async t=>{
 const {player,clip,rejectNext}=setup(t);assert.equal(await player.playOnce('unknown'),false);assert.equal(clip('unknown'),undefined);
 rejectNext();const rejected=player.playOnce('applause');assert.equal(await rejected,false);assert.equal(clip('idle').classList.contains('visible'),true);
 const retry=player.playOnce('applause');clip('applause').emit('ended');assert.equal(await retry,true);
});
test('uncompleted applause settles false after bounded nine seconds',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {player,clip}=setup(t);let settled=false;const done=player.playOnce('applause').then(result=>{settled=true;return result;});
 t.mock.timers.tick(8999);await Promise.resolve();assert.equal(settled,false);t.mock.timers.tick(1);assert.equal(await done,false);assert.equal(clip('idle').classList.contains('visible'),true);
});
test('media decode errors resolve false and restore idle',async t=>{
 const {player,clip}=setup(t);const done=player.playOnce('applause');clip('applause').emit('error');assert.equal(await done,false);assert.equal(clip('idle').classList.contains('visible'),true);assert.equal(clip('applause').paused,true);
});

test('talking is visible before WebKit play and recovers from temporary rejection',async t=>{
 const {player,clip,rejectNext}=setup(t);
 rejectNext();player.setExpression('talking');await Promise.resolve();await Promise.resolve();
 const talking=clip('talking');let visibleAtPlay=false;
 talking.play=function(){visibleAtPlay=this.classList.contains('visible');this.paused=false;queueMicrotask(()=>this.emit('playing'));return Promise.resolve();};
 player.setExpression('talking');await Promise.resolve();
 assert.equal(visibleAtPlay,true);assert.equal(talking.classList.contains('visible'),true);
 player.setExpression('idle');talking.emit('playing');assert.equal(talking.paused,true);assert.equal(talking.classList.contains('visible'),false);
});

test('send gesture primes mouth-motion and applause clips without replacing idle',async t=>{
 const {player,clip,doc}=setup(t);doc.emit('pointerdown');await Promise.resolve();
 assert.ok(clip('talking'));assert.ok(clip('applause'));
 assert.equal(clip('talking').paused,true);assert.equal(clip('applause').paused,true);
 assert.equal(clip('idle').classList.contains('visible'),true);
 player.setExpression('talking');assert.equal(clip('talking').classList.contains('visible'),true);
});
