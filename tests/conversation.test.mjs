import test from 'node:test';import assert from 'node:assert/strict';
import {snapshotSection,makeSnapshotEvidence} from '../server/conversation.mjs';
test('old-year and personal desire questions cannot borrow current-year snapshot',()=>{assert.equal(snapshotSection({message:'2015년 가족과 생활',year:2015,mode:'review',recapSection:'family'}),null);assert.equal(snapshotSection({message:'예전에 나는 어떻게 살고싶었지?',year:null,mode:'conversation'}),null);});
test('review and next goals use ready archive with honest source label',()=>{assert.equal(snapshotSection({message:'올해 어땠어',year:2026,mode:'review'}),'overview');assert.equal(snapshotSection({message:'내년 목표',year:2026,mode:'goals'}),'overview');const e=makeSnapshotEvidence({title:'회고',summary:'정리',sourceLabel:'기존자료',items:[{title:'만남',dateLabel:'2026-01',summary:'친구',evidence:[{quote:'만났다',source:'일기'}]}]});assert.equal(e.evidenceMode,'snapshot');assert.equal(e.citations[0].excerpt,'만났다');assert.equal(e.agentVerified,false);});
import {selectSnapshotItems} from '../server/conversation.mjs';
const event=(month,n,category='일상과 가족')=>({id:`${month}-${n}`,date:`2026-${String(month).padStart(2,'0')}-${String(n%28+1).padStart(2,'0')}`,title:`${month}월 ${n}`,categories:[category],summary:'사건',evidence:[{source:'일기',quote:`원문 ${month}월 ${n}`}]});
test('annual snapshot includes all months despite more than twelve January records',()=>{
 const items=[...Array.from({length:24},(_,i)=>event(1,i)),...Array.from({length:11},(_,i)=>event(i+2,0)),event(7,5,'취미'),event(7,6,'문화생활'),event(7,7,'여행')];
 const before=JSON.stringify(items),e=makeSnapshotEvidence({items},{message:'올해 주요 이벤트를 보여줘'});
 assert.equal(e.selection.availableMonths.length,12);assert.equal(e.selection.selectedMonths.length,12);assert.ok(e.citations.some(c=>c.date.startsWith('2026-12')));assert.ok(e.curatedRecap.items.length<=100);assert.equal(JSON.stringify(items),before);
 assert.ok(e.curatedRecap.items.filter(item=>item.date.startsWith('2026-07')).flatMap(item=>item.categories).includes('여행'));
});
test('month sampling chooses distinct categories and preserves source order',()=>{
 const items=Array.from({length:150},(_,i)=>event(1,i,i===130?'취미':i===149?'문화생활':'일상과 가족'));
 const result=selectSnapshotItems({items});assert.equal(result.items.length,100);assert.deepEqual([...new Set(result.items.map(item=>item.categories[0]))],['일상과 가족','취미','문화생활']);assert.deepEqual(result.items,[...result.items].sort((a,b)=>items.indexOf(a)-items.indexOf(b)));
});
test('a single explicitly requested month filters even short snapshots',()=>{
 const recap={items:[event(1,1),event(10,1),event(12,1),{id:'unknown',title:'날짜 미상'}]};
 for(const message of ['10월에는 어떤 일이 있었어?','2026-10 기록']){const e=makeSnapshotEvidence(recap,{message});assert.equal(e.citations.length,1);assert.equal(e.citations[0].date,'2026-10-02');assert.equal(e.selection.requestedMonth,10);}
 assert.equal(makeSnapshotEvidence(recap,{message:'1월부터 12월까지'}).citations.length,4);
});
test('overview categories flatten highlights and deduplicate actual dated evidence',()=>{
 const first=event(1,1),last=event(12,1);const e=makeSnapshotEvidence({items:[{title:'가족',highlights:[first,last]},{title:'여행',highlights:[last]}]});
 assert.deepEqual(e.citations.map(c=>c.date),[first.date,last.date]);assert.equal(e.curatedRecap.items.length,2);
});
test('short snapshots preserve all original records and unknown dates stay unknown',()=>{
 const items=[event(4,1),{id:'unknown',title:'일정 메모',summary:'내용'}];const result=selectSnapshotItems({items});assert.deepEqual(result.items,items);assert.equal(result.selection.undatedRecords,1);assert.equal(result.items[1].date,undefined);
});

test('large annual inventory fills one hundred after month and category coverage',()=>{
 const items=Array.from({length:12},(_,month)=>Array.from({length:40},(_,i)=>event(month+1,i,['일상과 가족','취미','여행','문화생활'][i%4]))).flat();
 const result=makeSnapshotEvidence({items},{message:'올해 전체 사건'});
 assert.equal(result.citations.length,100);assert.equal(result.selection.selectedMonths.length,12);assert.equal(result.selection.availableRecords,480);
 assert.equal(new Set(result.curatedRecap.items.flatMap(item=>item.categories)).size,4);
});
test('a hundred or fewer records are all retained; quotes and summaries are bounded',()=>{
 const items=Array.from({length:90},(_,i)=>({...event(i%12+1,i),summary:'요약'.repeat(1000),evidence:[{quote:'근거'.repeat(1000)}]}));const result=makeSnapshotEvidence({items});
 assert.equal(result.citations.length,90);assert.ok(result.citations.every(c=>c.excerpt.length<=320));assert.ok(result.curatedRecap.items.every(item=>item.summary.length<=280));
});

import {buildAllSnapshotEvidence} from '../server/conversation.mjs';
test('full annual evidence retains every record and interleaves months for batching',()=>{
 const items=Array.from({length:12},(_,month)=>Array.from({length:40},(_,i)=>event(month+1,i,['일상과 가족','취미','여행','문화생활'][i%4]))).flat();
 const result=buildAllSnapshotEvidence({items});assert.equal(result.citations.length,480);assert.equal(new Set(result.citations.map(c=>c.recordId)).size,480);assert.equal(result.selection.strategy,'all-relevant-records');assert.equal(new Set(result.citations.slice(0,12).map(c=>c.date.slice(0,7))).size,12);
 const oneMonth=buildAllSnapshotEvidence({items},{message:'12월 이야기'});assert.equal(oneMonth.citations.length,40);assert.ok(oneMonth.citations.every(c=>c.date.startsWith('2026-12')));
});

test('full mode processes five thousand records once with monthly and category interleaving',()=>{
 const items=Array.from({length:5000},(_,i)=>({...event(i%12+1,i,['일상과 가족','취미','여행','문화생활'][Math.floor(i/12)%4]),id:`unique-${i}`}));
 const result=buildAllSnapshotEvidence({items});assert.equal(result.citations.length,5000);assert.equal(new Set(result.citations.map(row=>row.recordId)).size,5000);assert.equal(result.selection.selectedMonths.length,12);
 assert.equal(new Set(result.curatedRecap.items.slice(0,48).flatMap(item=>item.categories)).size,4);
});
test('an explicit all-years scope never silently selects the 2026 archive',()=>{
 for(const options of [{message:'전체 회고',year:null,mode:'review'},{message:'내년 목표',year:null,mode:'goals'},{message:'이벤트',year:null,recapSection:'events'}])assert.equal(snapshotSection(options),null);
});

import {isAnnualReview} from '../server/conversation.mjs';
test('whole-year review does not swallow specific movie/book/topic questions',()=>{
 for(const message of ['올해 좀 주요했던 이벤트들은 머가있을까?','지금 올 한해도 끝나가. 올해 내가 어땠는지 정리해줄래?'])assert.equal(isAnnualReview({message}),true);
 for(const message of ['올해 영화 뭐 봤어?','올 한해 어떤 영화 봤어?','올해 책 목록 보여줘','올해 농구 몇번 했어?'])assert.equal(isAnnualReview({message,recapSection:'events'}),false);
 assert.equal(isAnnualReview({message:'올해 이벤트',liveSearch:true}),false);
});

test('selected family and life chapters do not become whole-year event reviews',()=>{
 assert.equal(isAnnualReview({message:'올해 가족과 함께한 생활은 어땠어?',year:2026,recapSection:'family'}),false);
 assert.equal(isAnnualReview({message:'올 한 해 인생 그래프',year:2026,recapSection:'life'}),false);
});
