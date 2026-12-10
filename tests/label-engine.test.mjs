import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defaultTaxonomy,validateTaxonomy,labelRecord,loadDaylinesTraits} from '../server/label-engine.mjs';
const record=(excerpt,extra={})=>({id:'test',date:'2026-11-08',source:'Daylines',excerpt,...extra});
test('six common majors survive across profiles, only work display is personalized',()=>{
 const config=validateTaxonomy(defaultTaxonomy({workName:'일과 업무'}));
 assert.equal(config.majors.length,6);assert.equal(config.majors.find(x=>x.id==='work').name,'일과 업무');
 const removed=defaultTaxonomy();removed.majors.pop();assert.throws(()=>validateTaxonomy(removed));
 const renamed=defaultTaxonomy();renamed.majors[0].name='대체';assert.throws(()=>validateTaxonomy(renamed));
});
test('custom sublabel validation is bounded and rejects duplicate IDs or missing matches',()=>{
 const config=defaultTaxonomy();config.labels.push({id:'bouldering',name:'클라이밍',parentId:'hobby',keywords:['클라이밍'],sourceValues:[]});
 assert.equal(validateTaxonomy(config).labels.at(-1).enabled,true);
 const found=labelRecord(record('클라이밍 하고 왔다'),{taxonomy:validateTaxonomy(config)});assert.ok(found.labels.some(x=>x.id==='bouldering'));
 for(const invalid of [{id:'basketball',name:'중복',parentId:'hobby',keywords:['공']},{id:'bad',name:'무효',parentId:'invented',keywords:['공']},{id:'empty',name:'없음',parentId:'hobby'}])assert.throws(()=>validateTaxonomy({...config,labels:[...config.labels,invalid]}));
});
test('Daylines own track wins over keyword matching for the same label',()=>{
 const result=labelRecord(record('게스트 농구 다녀왔다.',{sourceValues:['농구']}));
 const label=result.labels.find(x=>x.id==='basketball');assert.equal(label.method,'source-metadata');assert.equal(label.confidence,1);assert.match(label.evidence,/농구/);assert.equal(result.recordType,'experience');
 const plain=labelRecord(record('게스트 농구 다녀왔다.'));assert.equal(plain.labels.find(x=>x.id==='basketball').method,'keyword');
});
test('plan and negation cannot become completed activities or deduplicated events',()=>{
 for(const [text,status] of [['내일 농구 하고 싶다','planned'],['농구 안 했어','negated'],['농구 취소했다','negated']]){
  const r=labelRecord(record(text));assert.equal(r.activityStatus,status);assert.equal(r.eventKey,null);assert.notEqual(r.recordType,'experience');
 }
});
test('chat is a conversation even when it mentions a finished activity',()=>{
 const r=labelRecord(record('어제 영화 봤어',{source:'KakaoTalk'}));assert.equal(r.recordType,'conversation');assert.equal(r.eventKey,null);
});
test('different facts and plans retain mixed uncertainty',()=>{
 const r=labelRecord(record('농구 다녀왔다. 내일 수영 가고 싶다.'));assert.equal(r.activityStatus,'mixed');assert.equal(r.reviewRequired,true);assert.equal(r.eventKey,null);
});
test('known people are mentions, ambiguous aliases are not merged',()=>{
 const dictionary=[{name:'고가람',aliases:['가람']},{name:'김가람',aliases:['가람']},{name:'강다온',aliases:['PM']}];
 const ambiguous=labelRecord(record('가람와 영화 봤어'),{people:dictionary});assert.deepEqual(ambiguous.people,[]);assert.deepEqual(ambiguous.ambiguousPeople,['가람']);
 const resolved=labelRecord(record('고가람와 PM님이 왔다'),{people:dictionary});assert.deepEqual(resolved.people.sort(),['강다온','고가람']);assert.ok(resolved.peopleEvidence.every(e=>e.method==='known-person-mention'));
 const noSubstring=labelRecord(record('고가람와 TPM 작업'),{people:dictionary});assert.deepEqual(noSubstring.people,['고가람']);
});
test('unknown records are explicitly reviewed; invalid dates do not become events',()=>{
 const r=labelRecord(record('아무 말이나',{date:'2026-02-31'}));assert.equal(r.date,null);assert.equal(r.reviewRequired,true);assert.deepEqual(r.categories,[]);assert.equal(r.activityStatus,'unknown');
});
test('curated categories and people survive; exact duplicate candidate key is conservative',()=>{
 const r=labelRecord(record('하루를 보냈다',{categories:['여행'],people:['친구']}));assert.ok(r.categories.includes('여행'));assert.ok(r.people.includes('친구'));
 const first=labelRecord(record('농구 다녀왔다'));const duplicate=labelRecord(record('농구 다녀왔다',{id:'other',source:'Notion'}));assert.equal(first.eventKey,duplicate.eventKey);
 assert.notEqual(first.eventKey,labelRecord(record('농구 다녀왔다',{date:'2026-11-09'})).eventKey);
});
test('Daylines metadata remains scoped to entry ID rather than spreading all tracks over a date',async()=>{
 const base=await mkdtemp(join(tmpdir(),'myselves-label-'));
 try{const dir=join(base,'data/daylines/raw');await mkdir(dir,{recursive:true});await writeFile(join(dir,'tracks.json'),JSON.stringify([{id:'a',name:'농구'},{id:'b',name:'독서 & 문화생활'}]));await writeFile(join(dir,'entries-2026-11.json'),JSON.stringify([{id:'one',track_id:'a',date:'2026-11-08',content:'잘 뛰었다'},{id:'two',track_id:'b',date:'2026-11-08',content:'책 읽었다'}]));
  const traits=await loadDaylinesTraits(base);assert.equal(traits.entries.length,2);assert.deepEqual(traits.byEntryId.one.sourceValues,['농구']);assert.deepEqual(traits.byEntryId.two.sourceValues,['독서 & 문화생활']);
  const first=labelRecord(record(traits.byEntryId.one.text,{sourceValues:traits.byEntryId.one.sourceValues}));assert.ok(first.categories.includes('취미'));assert.equal(first.categories.includes('문화생활'),false);
 }finally{await rm(base,{recursive:true,force:true});}
});

test('new profiles get only explicit honorific person candidates, never canonical identities',()=>{
 const r=labelRecord(record('김라온님과 하람님이 왔다. 일반단어 농구영화 행복했다.'));
 assert.deepEqual(r.people,['김라온님 (확인 필요)','하람님 (확인 필요)']);assert.equal(r.reviewRequired,true);
 assert.deepEqual(r.peopleCandidates.map(x=>x.mention),['김라온님','하람님']);assert.ok(r.peopleEvidence.every(x=>x.method==='explicit-person-mention'&&x.confidence<0.8));
});
test('role honorifics and substrings do not become person candidates',()=>{
 const r=labelRecord(record('사장님 선생님 부모님 대표님 고객님 작가님 교수님 개발자님 하나님과 이야기. 김라온님하고 통화.'));
 assert.deepEqual(r.peopleCandidates.map(x=>x.mention),['김라온님']);
});
test('known and ambiguous honorific aliases do not duplicate candidates',()=>{
 const people=[{name:'김라온',aliases:['라온']},{name:'고가람',aliases:['가람']},{name:'김가람',aliases:['가람']}];
 const r=labelRecord(record('라온님과 김라온님이 왔다. 가람님도 왔다.'),{people});
 assert.deepEqual(r.people,['김라온']);assert.deepEqual(r.peopleCandidates,[]);assert.deepEqual(r.ambiguousPeople,['가람']);
});
