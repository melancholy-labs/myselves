import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {buildGoalEvidence,createGoalEvidenceReader,normalizeGoalProfile} from '../server/goal-evidence.mjs';
const profile={schemaVersion:1,goals:[{id:'skill',title:'연습 목표',matchAny:['드리블']},{id:'family',title:'가족 시간',matchAll:[['가족'],['여행']],familyGoal:true}]};
const row=(id,excerpt,extra={})=>({id,source:'Daylines',date:'2026-03-04',title:'합성 기록',excerpt,...extra});
test('only current year personal Daylines and Notion records are linked',()=>{
 const rows=[row('a','드리블 연습했다.'),row('b','드리블 연습했다.',{source:'Notion'}),...['KakaoTalk','Slack','Git','WorkFlowy'].map((source,i)=>row('bad'+i,'드리블 연습했다.',{source})),row('old','드리블 연습했다.',{date:'2025-03-04'}),row('chat','# Daylines conversation: 드리블 연습했다.')];
 const result=buildGoalEvidence({records:rows},profile);assert.equal(result.coverage.eligibleRecords,2);assert.deepEqual(result.goals[0].evidence.map(x=>x.recordId),['a','b']);
});
test('goals, effort, plans, negation and other-person activities remain distinct',()=>{
 const records=[row('goal','드리블 잘하기가 올해 목표다.'),row('effort','드리블 연습했다.'),row('plan','드리블 연습할 예정이다.'),row('negative','드리블 연습 못했다.'),row('other','아들이 드리블 연습했다.')];
 const result=buildGoalEvidence({records},profile).goals[0];assert.deepEqual(result.counts,{declaration:1,effort:1,planned:1,ambiguous:2,total:5});assert.ok(result.evidence.every(e=>e.assessment==='not_assessed'));
});
test('family and travel terms must occur in same local passage',()=>{
 const r=buildGoalEvidence({records:[row('a','가족들과 여행을 다녀왔다.'),row('b','가족에 대한 생각. '+('다른 내용. '.repeat(100))+'혼자 여행 다녀왔다.')]},profile);assert.equal(r.goals[1].counts.effort,1);
});
test('source traits and existing labels are retained without counting a trait as completed effort',()=>{
 const result=buildGoalEvidence({records:[row('a','드리블 관련 영상',{sourceValues:['농구'],labels:[{id:'basketball',name:'농구'}]})]},profile).goals[0].evidence[0];assert.equal(result.kind,'ambiguous');assert.deepEqual(result.sourceValues,['농구']);assert.equal(result.recordLabels[0].id,'basketball');
});
test('profile schema is configurable and invalid or missing profiles remain empty',()=>{assert.deepEqual(normalizeGoalProfile(null).goals,[]);assert.deepEqual(normalizeGoalProfile({schemaVersion:1,goals:[{id:'x',title:'제목'}]}).goals,[]);assert.equal(buildGoalEvidence({records:[]},profile).coverage.unmatchedGoalIds.length,2);});
test('reader caches by input fingerprint and profile, with no personal defaults',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'goals-'));try{const path=join(dir,'profile.json');let fingerprint='a',calls=0;const get=createGoalEvidenceReader({profilePath:path,cacheDir:join(dir,'cache'),loadRecords:async()=>(calls++,{fingerprint,records:[row('one','드리블 연습했다.')]}),loadOverlay:async()=>null});
 assert.equal((await get()).configured,false);assert.equal(calls,0);await writeFile(path,JSON.stringify(profile));assert.equal((await get()).cached,false);assert.equal((await get()).cached,true);fingerprint='b';assert.equal((await get()).cached,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('wanting to create content remains an aspiration, not performed effort',()=>{
 const result=buildGoalEvidence({records:[row('a','유튜브 영상을 생성해보고 싶다.')]},{schemaVersion:1,goals:[{id:'content',title:'콘텐츠 만들기',matchAny:['유튜브'],effortTerms:['생성']}]});
 assert.equal(result.goals[0].evidence[0].kind,'declaration');
});
