import test from 'node:test';
import assert from 'node:assert/strict';
import {withEvidenceThemes} from '../server/evidence-themes.mjs';

test('groups literal passages by existing IDs without asserting the author felt them',()=>{
 const citations=[{id:'later',date:'2026-07',excerpt:'즐거웠지만 지친 날도 있었다.'},{id:'earlier',date:'2020-01-02',excerpt:'친구가 행복하다고 말했다.',attribution:'타인의 발언'},{id:'neutral',date:'2024',excerpt:'회의에 참석했다.',context:'행복이라는 단어가 들어간 외부 설명'}];
 const evidence={answer:'source',citations};const before=structuredClone(evidence);
 const result=withEvidenceThemes(evidence);
 assert.deepEqual(result.comparison.positiveMentions,['later','earlier']);
 assert.deepEqual(result.comparison.strainMentions,['later']);
 assert.deepEqual(result.comparison.chronology,['earlier','neutral','later']);
 assert.match(result.comparison.caveat,/타인의 발언/);
 assert.match(result.comparison.caveat,/원인·결과/);
 assert.equal(result.citations,citations);assert.deepEqual(evidence,before);
 assert.equal(result.citations[1].attribution,'타인의 발언');
});

test('missing and invalid dates are stable at the end and no IDs are invented',()=>{
 const result=withEvidenceThemes({citations:[{id:'missing',excerpt:'뿌듯했다.'},{id:'invalid',date:'2026-02-31',excerpt:'허탈했다.'},{id:'valid',date:'2025-12-01',excerpt:'기록'},{id:'valid',date:'2015',excerpt:'중복'},{excerpt:'행복하다'}]});
 assert.deepEqual(result.comparison.chronology,['valid','missing','invalid']);
 assert.deepEqual(result.comparison.positiveMentions,['missing']);
 assert.deepEqual(result.comparison.strainMentions,['invalid']);
 assert.equal(result.citations.length,5);
});

test('empty evidence yields empty reference groups without fabricated interpretation',()=>{
 for(const input of [null,{}, {citations:[]}]){
  const {comparison}=withEvidenceThemes(input);
  assert.deepEqual(comparison.positiveMentions,[]);assert.deepEqual(comparison.strainMentions,[]);assert.deepEqual(comparison.chronology,[]);
  assert.deepEqual(Object.keys(comparison),['positiveMentions','strainMentions','chronology','caveat']);
 }
});
