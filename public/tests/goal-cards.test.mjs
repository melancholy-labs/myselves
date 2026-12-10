import test from 'node:test';
import assert from 'node:assert/strict';
import {goalEvidence,renderGoalCards} from '../goal-cards.js';
import {renderPeopleThanks} from '../management.js';
class Node {
 constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.listeners={};this.dataset={};this.textContent='';this.hidden=false;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=[...nodes];}
 setAttribute(k,v){this.attributes[k]=String(v);}
 addEventListener(k,fn){this.listeners[k]=fn;}
 focus(){this.focused=true;}
 click(){this.listeners.click?.({});}
}
const flatten=node=>[node,...node.children.flatMap(flatten)];
const dom=fn=>{const old=globalThis.document;globalThis.document={createElement:tag=>new Node(tag)};try{return fn();}finally{globalThis.document=old;}};
const goal={id:'sample',title:'연습하기',description:'가상의 목표',evidence:[{id:'old',date:'2026-01-01',kind:'declaration',source:'Notion',excerpt:'연습을 목표로 정했다.'},{id:'new',date:'2026-12-01',kind:'effort',source:'Daylines',excerpt:'가상의 연습 기록'},{id:'plan',date:'2026-11-01',kind:'planned',source:'Notion',excerpt:'내일 연습할 예정이다.'},{id:'unknown',kind:'achievement',excerpt:'허용되지 않은 분류'}]};
test('goals evidence distinguishes effort from plans, sorts newest first and never derives completion',()=>{
 assert.deepEqual(goalEvidence(goal).map(x=>x.id),['new','plan','old']);assert.deepEqual(goalEvidence(goal,'effort').map(x=>x.id),['new']);assert.equal(goal.evidence[0].id,'old');
});
test('goal cards render source labels and exact excerpts with filtered effort records',()=>dom(()=>{
 const card=renderGoalCards({configured:true,goals:[goal]});let nodes=flatten(card);
 assert.ok(nodes.some(n=>n.textContent==='목표를 위한 노력 1'));assert.ok(nodes.some(n=>n.textContent==='계획 1'));assert.ok(nodes.some(n=>n.textContent==='연결된 기록 수를 보여주며, 목표 달성률을 뜻하지는 않아요.'));
 nodes.find(n=>n.dataset.kind==='effort').click();nodes=flatten(card);assert.ok(nodes.some(n=>n.textContent==='가상의 연습 기록'));assert.equal(nodes.some(n=>n.textContent==='내일 연습할 예정이다.'),false);assert.ok(nodes.some(n=>n.textContent==='Daylines'));
}));
test('empty goals keep manually written goals accessible without inventing a profile',()=>dom(()=>{
 let saved=0;const card=renderGoalCards({configured:false,goals:[]},{openSaved:()=>saved++});const nodes=flatten(card);assert.ok(nodes.some(n=>String(n.textContent).includes('등록된 목표가 없어요')));nodes.find(n=>n.textContent==='직접 적은 목표').click();assert.equal(saved,1);
}));
test('gratitude picker requires an existing selected person before requesting a draft',()=>dom(()=>{
 const person={id:'person-1',name:'가상 지인'},picked=[];const panel=renderPeopleThanks([person],p=>picked.push(p));const nodes=flatten(panel),form=nodes.find(n=>n.tagName==='form'),select=nodes.find(n=>n.tagName==='select');
 assert.equal(form.hidden,true);nodes.find(n=>n.textContent==='연락할 사람 고르기').click();assert.equal(form.hidden,false);assert.equal(select.focused,true);
 select.value='unknown';form.listeners.submit({preventDefault(){}});assert.equal(picked.length,0);select.value=person.id;form.listeners.submit({preventDefault(){}});assert.deepEqual(picked,[person]);
}));
test('empty people cannot request a fabricated recipient',()=>dom(()=>{const panel=renderPeopleThanks([],()=>{});assert.equal(flatten(panel).find(n=>n.textContent==='연락할 사람 고르기').disabled,true);}));
