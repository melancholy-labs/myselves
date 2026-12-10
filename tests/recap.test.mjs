import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRecap,cleanText} from '../server/recap.mjs';
const event={date:'2026-02-01',date_label:'2월 · 날짜 미상',title:'가족 여행',summary:'함께 여행을 떠났다.',categories:['일상과 가족','여행'],evidence:[{path:'/Users/example/private/day.md',line:2,quote:'함께 바다를 보았다.',source:'Daylines'}]};
const data={events:{cutoff:'2026-12-08',categories:['일상과 가족','여행'],events:[event,{...event,title:'서로케어 회식'},{...event,title:'작업 정산',summary:'500만원 받았다.'}]},people:{family_labels:['가족 A'],confirmed:{'가족 A':[{date:'2026-02-01',quote:'가족과 만났다.',source:'/Users/example/private/daily.md'}],'친구 A':[{date:'2026-02-02',quote:'친구와 커피를 마셨다.',source:'/Users/example/private/daily.md'},{date:'2026-02-02',quote:'같은 날 기록이다.',source:'/Users/example/private/other.md'}]}},points:[{...event,score:3,reason:'즐거운 여행의 기록으로 읽었다.'}]};
test('excludes requested topic and money content without exposing paths or contacts',()=>{
 const result=buildRecap('events',data);assert.equal(result.items.length,1);assert.equal(JSON.stringify(result).includes('/Users/'),false);assert.equal(JSON.stringify(result).includes('500만원'),false);assert.equal(JSON.stringify(result).includes('서로케어'),false);
 assert.equal(cleanText('이메일 test@example.com, 전화 010-1234-5678'), '이메일 [이메일 생략], 전화 [연락처 생략]');
});
test('person records retain distinct identities and distinguish records from days',()=>{
 const result=buildRecap('people',data);const a=result.items.find(x=>x.name==='친구 A');assert.equal(a.recordCount,2);assert.equal(a.recordedDays,1);assert.equal(a.contact,null);assert.ok(result.items.find(x=>x.name==='가족 A').isFamily);assert.equal(result.stats.personCountIsExact,false);assert.equal(a.id,buildRecap('people',data).items.find(x=>x.name==='친구 A').id);
});
test('life graph has zero and explicit interpretive label, preserves imprecise date label',()=>{
 const result=buildRecap('life-curve',data);assert.equal(result.section,'life');assert.equal(result.chart.zero,0);assert.match(result.chart.interpretation,/주관적/);assert.match(result.chart.points[0].dateLabel,/미상/);assert.equal(result.chart.points[0].score,3);
});
test('overview uses existing data provenance and bounded supported sections',()=>{
 const result=buildRecap('overview',data);assert.equal(result.provenance.freshSync,false);assert.equal(result.items.length,2);assert.equal(result.stats.eventCount,1);assert.throws(()=>buildRecap('../../secret',data),{code:'RECAP_INVALID_SECTION'});
});
