import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {splitDocument,tagRecord,filterIndex,createRecordsReader} from '../server/records-index.mjs';
const record=(date='2026-01-02')=>({id:date,date,source:'Daylines',title:'하루',excerpt:'하람님하고 농구를 재미있게 했다.',categories:[],people:[]});
test('dated monthly entries split with date metadata removed',()=>{
 const rows=splitDocument('# 일기\nSource: /Users/person/private\n\n## 2025-12-31\n- Date: 2025-12-31\n지난 해 기록\n\n## 2026-01-02\n- Source: private\n올해 기록',{source:'WorkFlowy',path:'month.md'});
 assert.equal(rows.length,2);assert.equal(rows[0].date,'2025-12-31');assert.equal(rows[1].date,'2026-01-02');assert.doesNotMatch(rows[1].excerpt,/Source:/);
});
test('date quote and source reverse mapping only, no inferred keyword or name tags',()=>{
 const options={events:[{date:'2026-01-02',categories:['취미'],evidence:[{source:'Daylines',quote:'농구를 재미있게 했다.'}]}],peopleDocument:{confirmed:{박하람:[{date:'2026-01-02',source:'Daylines',quote:'하람님하고 농구를 재미있게 했다.'}]}}};
 const tagged=tagRecord(record(),options);assert.deepEqual(tagged.categories,['취미']);assert.deepEqual(tagged.people,['박하람']);
 assert.deepEqual(tagRecord(record()).categories,[]);assert.deepEqual(tagRecord(record()).people,[]);
 assert.deepEqual(tagRecord(record('2025-01-02'),options).people,[]);
 assert.deepEqual(tagRecord({...record(),source:'Slack'},options).categories,[]);
});
test('privacy removes excluded money/contact/path sentences and secret tokens',()=>{
 const [r]=splitDocument('# 하루\nDate: 2026-01-02\n정산 10000원 받았다.\n서로케어 작업.\n좋은 하루였다.\nsk-secretsecretsecretsecret\n/Users/name/private\nhello@example.com',{source:'Notion'});
 assert.doesNotMatch(r.excerpt,/10000|서로케어|secretsecret|\/Users\/|hello@example/);assert.match(r.excerpt,/좋은 하루/);
});
test('filter default current year, all years explicit, paging bounds and unknown dates',()=>{
 const index={records:[record(),record('2025-12-31'),record(null)],coverage:'fixture'};
 assert.equal(filterIndex(index).total,1);assert.equal(filterIndex(index,{year:null}).total,3);assert.equal(filterIndex(index,{year:2025}).items[0].date,'2025-12-31');assert.equal(filterIndex(index,{year:null,offset:1,limit:1}).items.length,1);assert.equal(filterIndex(index,{source:'Slack'}).total,0);
});
test('label and text filters intersect instead of broad topic inference',()=>{
 const index={records:[{...record(),categories:['취미'],people:['박하람']},{...record('2026-01-01'),excerpt:'농구 이야기를 들었다.'}],coverage:'fixture'};
 assert.equal(filterIndex(index,{category:'취미',q:'농구'}).total,1);assert.equal(filterIndex(index,{person:'박하람'}).total,1);assert.equal(filterIndex(index,{person:'하람'}).total,0);
});
test('persistent reader reuses data and invalidates changed source',async()=>{
 const base=await mkdtemp(join(tmpdir(),'records-index-'));const folder=join(base,'data/daylines/documents/daily');await mkdir(folder,{recursive:true});const file=join(folder,'2026-01-01.md'),cachePath=join(base,'private/index.json');let clock=0;
 try{await writeFile(file,'# Daylines 2026-01-01\n첫 기록');const reader=createRecordsReader({base,cachePath,now:()=>clock,cacheMs:5});assert.equal((await reader.query()).total,1);await writeFile(join(folder,'2026-01-02.md'),'# Daylines 2026-01-02\n새 기록');assert.equal((await reader.query()).total,1);clock=6;assert.equal((await reader.query()).total,2);assert.equal((await reader.query()).items[0].date,'2026-01-02');const restored=createRecordsReader({base,cachePath});assert.equal((await restored.query()).total,2);}finally{await rm(base,{recursive:true,force:true});}
});
test('Daylines entries retain their own track without leaking the next track',()=>{
 const text='# Daylines 2026-11-08\nDate: 2026-11-08\n\n## 농구\n\n### Entry aaaa-1111\nDate: 2026-11-08\n농구했다\n\n## 독서 & 문화생활\n\n### Entry bbbb-2222\nDate: 2026-11-08\n책을 읽었다';
 const rows=splitDocument(text,{source:'Daylines',path:'2026-11-08.md'});
 assert.equal(rows.length,2);assert.equal(rows[0].sourceEntryId,'aaaa-1111');assert.deepEqual(rows[0].sourceValues,['농구']);assert.doesNotMatch(rows[0].excerpt,/독서|책을/);assert.deepEqual(rows[1].sourceValues,['독서 & 문화생활']);assert.equal(rows[1].date,'2026-11-08');
});

import {mergeLabelOverlay} from '../server/records-index.mjs';
test('derived labels merge only for the same source snapshot and remain filterable',()=>{
 const source={fingerprint:'v1',records:[record()]};const id=source.records[0].id;
 const annotation={id,categories:['취미'],people:['새친구님 (확인 필요)'],labels:[{id:'basketball',name:'농구',parentId:'hobby'}],recordType:'experience',reviewRequired:true};
 const overlay={revision:'r1',sourceFingerprint:'v1',records:new Map([[id,annotation]])};
 const merged=mergeLabelOverlay(source,overlay);assert.equal(filterIndex(merged,{label:'basketball'}).total,1);assert.equal(filterIndex(merged,{recordType:'plan'}).total,0);assert.equal(merged.records[0].excerpt,source.records[0].excerpt);assert.equal(merged.records[0].reviewRequired,true);
 assert.equal(mergeLabelOverlay(source,{...overlay,sourceFingerprint:'old'}),source);
});

test('concurrent index builders use independent atomic temporary files',async()=>{
 const base=await mkdtemp(join(tmpdir(),'record-race-'));const directory=join(base,'data/historical/search/workflowy-daily');await mkdir(directory,{recursive:true});await writeFile(join(directory,'2026-01.md'),'# 일기\n## 2026-01-01\n농구를 했다');
 try{const readers=Array.from({length:5},()=>createRecordsReader({base,cachePath:join(base,'shared.json')}));const values=await Promise.all(readers.map(reader=>reader.load()));assert.ok(values.every(index=>index.records.length===1));}finally{await rm(base,{recursive:true,force:true});}
});
