import test from 'node:test';import assert from 'node:assert/strict';
import {filterRecords,buildLifePlot,MANAGEMENT_TABS,sortRecords,availableMonths} from '../management.js';
test('filters combine month/category/search and use every person meeting date',()=>{
 const rows=[{title:'A',date:'2026-01-03',categories:['여행'],summary:'바다'},{title:'B',dates:['2026-01-02','2026-07-04'],categories:['사람과 만남'],context:'농구 친구'}];
 assert.deepEqual(filterRecords(rows,{month:'07',query:'친구'}),[rows[1]]);assert.deepEqual(filterRecords(rows,{month:'01',category:'여행',query:'바다'}),[rows[0]]);assert.equal(filterRecords(rows,{month:'03'}).length,0);assert.equal(filterRecords(rows,{query:'없는 말'}).length,0);
});
test('life graph zero is centered, scores clamp and invalid dates retain selectable points',()=>{
 const points=buildLifePlot([{id:'a',date:'2026-01-01',score:-5},{id:'b',date:'2026-07-01',score:0},{id:'c',date:null,score:99},{id:'d',score:NaN}],2026);
 assert.equal(points.length,3);assert.equal(points[0].y,280);assert.equal(points[1].y,150);assert.equal(points[2].y,20);assert.equal(points[2].score,5);assert.equal(points[2].dateUncertain,true);assert.ok(points.every(p=>Number.isFinite(p.x)));
});

test('header exposes events, people, goals and original records; graph stays inside conversation',()=>{assert.deepEqual(MANAGEMENT_TABS.map(([id])=>id),['events','people','goals','records']);});

test('events descend through full dates across years with undated records last',()=>{
 const rows=[{id:'a',date:'2025-12-31'},{id:'b',date:'2026-01-01'},{id:'c',date:'2024-12-31'},{id:'d',date:'2026-12-02'},{id:'e',date:null},{id:'f',date:'2026-12-08'}];
 assert.deepEqual(sortRecords(rows,'events').map(x=>x.id),['f','d','b','a','c','e']);assert.deepEqual(availableMonths(rows),['2026-12','2026-01','2025-12','2024-12']);assert.deepEqual(filterRecords(rows,{month:'2025-12'}).map(x=>x.id),['a']);assert.equal(rows[0].id,'a');
});
test('people rank by mention records, not meeting days or month',()=>{
 const rows=[{name:'B',recordCount:2,recordedDays:12},{name:'A',recordCount:8,recordedDays:1},{name:'C',recordCount:8,recordedDays:9}];assert.deepEqual(sortRecords(rows,'people').map(x=>x.name),['A','C','B']);
});
