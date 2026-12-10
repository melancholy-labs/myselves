import test from 'node:test';
import assert from 'node:assert/strict';
import {detectTopic,buildTopicSnapshot,createTopicSnapshotReader} from '../server/topic-snapshot.mjs';
const row=(id,title,summary='',categories=['문화생활'])=>({id,title,summary,categories,evidence:[{quote:summary,source:'fixture'}]});
const recap=items=>({items,provenance:{year:2026,cutoff:'2026-12-08',coverage:'선별된 기록'}});
test('only current-year factual questions, not reflection',()=>{
 for(const message of ['올해 영화 몇 개 봤어?','어떤 영화 봤어?'])assert.equal(detectTopic({message}),'movies');
 for(const options of [{message:'영화 몇 개?',year:null},{message:'2025년 영화 몇 개?'},{message:'작년 책 몇 권?'},{message:'올해 영화 몇 개?',year:2024},{message:'영화가 내 삶에 어떤 의미였을까?'},{message:'나는 어떤 삶을 원할까?'},{message:'2019년과 올해 여행 비교해줘'}])assert.equal(detectTopic(options),null);
 assert.equal(detectTopic({message:'올해 읽은 책 목록'}),'books');
 assert.equal(detectTopic({message:'올해 만난 사람 몇 명?'}),'people');
});
test('movie count uses unique explicit titles, separates unknown and partial',()=>{
 const result=buildTopicSnapshot({message:'영화 몇 개 봤어?'},recap([
 row('a','영화 「A」를 봤다'),row('b','영화 「 A 」를 다시 봤다'),row('c','영화 「B」를 보다 잠들다'),row('d','영화관에 갔다','제목 미상'),row('e','「C」를 봤다'),row('f','드라마 「D」를 봤다')
 ]));
 assert.equal(result.evidence.counts.namedWorks,2);assert.equal(result.evidence.counts.partialNamedWorks,1);assert.equal(result.evidence.counts.unnamedScenes,1);assert.equal(result.evidence.counts.unclassifiedScreenRecords,1);assert.match(result.evidence.countDefinition,/총 관람편수는 확정할 수 없습니다/);assert.equal(result.card.data.items.length,4);
});
test('books distinguish completion, volumes and alternative titles',()=>{
 const result=buildTopicSnapshot({message:'읽은 책 몇 권?'},recap([
 row('a','『A』 1·2권 완독'),row('b','『B』를 읽다','『B』 읽는 중'),row('c','『C』를 읽다','월간 회고는 C, 일기에서는 D라는 제목으로 완독'),row('d','『A』 다시 읽기')
 ]));
 assert.equal(result.evidence.counts.namedWorks,3);assert.equal(result.evidence.counts.completedNamedWorks,1);assert.match(result.evidence.countDefinition,/권수와 다르/);
});
test('basketball counts monthly days without counting events twice',()=>{
 const result=buildTopicSnapshot({message:'농구 몇 번 했어?'},recap([
 row('a','1월, 농구한 날 4일'),row('b','2월, 농구한 날 5일'),row('c','친구와 농구'),row('d','1월, 농구한 날 4일')
 ]));assert.equal(result.evidence.counts.recordedDays,9);assert.equal(result.evidence.counts.monthlyDays.length,2);assert.match(result.evidence.countDefinition,/날짜 수/);
});
test('conflicting monthly counts cannot silently choose a number',()=>{
 assert.equal(buildTopicSnapshot({message:'농구 몇 번?'},recap([row('a','1월, 농구한 날 4일'),row('b','1월, 농구한 날 6일')])),null);
});
test('categories prevent travel books from being counted as trips; all records retained',()=>{
 const records=Array.from({length:30},(_,i)=>row(String(i),`여행 ${i}`,'',['여행']));records.push(row('book','『세계 여행』 완독'));
 const result=buildTopicSnapshot({message:'여행 목록 보여줘'},recap(records));assert.equal(result.card.data.items.length,30);assert.equal(result.evidence.citations.length,30);assert.equal(result.evidence.counts.recordedScenes,30);
});
test('people count is labelled records, sorted by mentions',()=>{
 const result=buildTopicSnapshot({message:'만난 사람 몇 명?'},recap([{id:'a',name:'A',recordCount:1},{id:'b',name:'B',recordCount:4}]));assert.equal(result.card.type,'people');assert.equal(result.card.data.items[0].name,'B');assert.match(result.evidence.countDefinition,/실제 만난 사람 총수와 다릅니다/);
});
test('warm cache coalesces reads and refreshes, unrelated does not load',async()=>{
 let calls=0,clock=0;const get=createTopicSnapshotReader({loadRecap:async()=>{calls++;return recap([]);},now:()=>clock,cacheMs:5});
 assert.equal(await get({message:'왜 이렇게 살까?'}),null);assert.equal(calls,0);
 await Promise.all([get({message:'영화 몇 개?'}),get({message:'여행 목록'})]);assert.equal(calls,1);
 clock=6;await get({message:'영화 몇 개?'});assert.equal(calls,2);
});
test('specific cultural and hobby requests do not count other categories',()=>{
 const data=recap([row('a','전시회'),row('b','뮤지컬'),row('c','수영','',['취미']),row('d','농구','',['취미'])]);
 assert.equal(buildTopicSnapshot({message:'전시 몇 번 봤어?'},data).evidence.counts.recordedScenes,1);
 assert.equal(buildTopicSnapshot({message:'수영 몇 번 했어?'},data).evidence.counts.recordedScenes,1);
});
test('unchanged source fingerprint avoids reread after TTL; changed source refreshes',async()=>{
 let calls=0,clock=0,stamp='one';const get=createTopicSnapshotReader({loadRecap:async()=>{calls++;return recap([]);},now:()=>clock,cacheMs:5,fingerprint:async()=>stamp});
 await get({message:'영화 몇 개?'});clock=6;await get({message:'영화 몇 개?'});assert.equal(calls,1);
 stamp='two';clock=12;await get({message:'영화 몇 개?'});assert.equal(calls,2);
});
