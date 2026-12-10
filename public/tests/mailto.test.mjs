import test from 'node:test';import assert from 'node:assert/strict';
import {buildMailto} from '../mailto.js';
test('mailto keeps user address and exact Korean subject/body as encoded data',()=>{
 const result=buildMailto({to:' friend@example.com ',subject:'올해 고마웠어 & 내년에도',body:'안녕?\n고마웠어.\ncc=not-a-header@example.com'});assert.ok(result.startsWith('mailto:friend%40example.com?'));
 const q=new URLSearchParams(result.split('?')[1]);assert.equal(q.get('subject'),'올해 고마웠어 & 내년에도');assert.equal(q.get('body'),'안녕?\n고마웠어.\ncc=not-a-header@example.com');assert.deepEqual([...q.keys()],['subject','body']);
});
test('blank recipient opens a draft without guessing a contact',()=>{assert.ok(buildMailto({subject:'고마운 마음',body:'초안'}).startsWith('mailto:?subject='));});
test('recipient/header injection and multiple recipients are rejected',()=>{
 for(const to of ['friend@example.com\r\nBcc:other@example.com','friend@example.com?bcc=other@example.com','friend@example.com,other@example.com','mailto:friend@example.com','이름 <friend@example.com>'])assert.throws(()=>buildMailto({to}));
 assert.throws(()=>buildMailto({subject:'제목\nBcc:other@example.com'}));assert.throws(()=>buildMailto({to:123}));assert.throws(()=>buildMailto({subject:'a'.repeat(201)}));assert.throws(()=>buildMailto({body:'a'.repeat(20001)}));
});
