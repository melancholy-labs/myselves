import test from 'node:test';import assert from 'node:assert/strict';import {routeMessage,resolveYear} from '../routing.js';
test('ordinary reflection and goals default to current year, explicit scopes remain intentional',()=>{
 for(const text of ['내가 진짜 원하는 삶은 뭘까?','내년 목표를 정해줘','요즘 나는 어때?'])assert.equal(routeMessage(text).year,2026);
 assert.equal(routeMessage('내가 진짜 원하는 삶은 뭘까?',{year:null}).year,null);
 assert.equal(routeMessage('올해 나는 어땠어?',{year:null}).year,2026);
 assert.equal(routeMessage('예전에는 어떤 고민을 했어?').year,null);
 assert.equal(routeMessage('올해와 예전을 비교해줘').year,null);
 assert.equal(routeMessage('2019년 첫 출근 이야기').year,2019);
 assert.equal(resolveYear('2017년과 2026년을 비교해줘'),null);
 assert.equal(resolveYear('작년 읽은 책'),2025);assert.equal(resolveYear('재작년 여행'),2024);
 assert.equal(resolveYear('2027년 목표를 세워보자'),2026);
});
test('current-year count/list questions select recap while past years do not use 2026 data',()=>{
 for(const text of ['올해 어떤 영화들을 봤어? 몇 개야?','읽은 책 목록 보여줘','농구 몇 번 했어?','올해 여행을 전부 보여줘','올해 문화생활을 정리해줘']){
  const result=routeMessage(text);assert.equal(result.queryKind,'aggregate');assert.equal(result.recapSection,'events');assert.equal(result.year,2026);
 }
 const past=routeMessage('작년에 본 영화 몇 편이야?');assert.equal(past.year,2025);assert.equal(past.recapSection,null);
 const people=routeMessage('올해 만난 사람 수가 몇 명이지?');assert.equal(people.recapSection,'people');assert.equal(people.queryKind,'aggregate');
});
test('deep meaning and emotion questions retain contextual search even with topic words',()=>{
 for(const text of ['영화가 내게 어떤 의미였을까?','왜 농구할 때 행복했을까?','여행 뒤에 생각이 어떻게 변했어?','책을 읽으며 진짜 원하는 삶이 뭔지 생각했어']){
  const result=routeMessage(text);assert.equal(result.mode,'conversation');assert.equal(result.recapSection,null);assert.equal(result.queryKind,'context');
 }
 assert.equal(routeMessage('올해 인생 그래프 보여줘').recapSection,'life');
});

test('explicit chapter selection survives contextual button wording',()=>{
 for(const section of ['overview','family','people','events','life'])assert.equal(routeMessage('기록을 함께 살펴보고 내게 어떤 의미였는지 이야기해줘.',{section}).recapSection,section);
});
