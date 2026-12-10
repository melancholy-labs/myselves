import test from 'node:test';import assert from 'node:assert/strict';
import {culturalReply} from '../server/culture-reply.mjs';import {detectTopic} from '../server/topic-snapshot.mjs';
const works=[{title:'A',recordIds:['a']},{title:'B',recordIds:['b']},{title:'C',recordIds:['c']}];
test('movie reply gives approximate quantity and actual personal reactions',()=>{
 const text=culturalReply({topic:'movies',works,counts:{unnamedScenes:1},items:[{id:'a',evidence:[{quote:'A를 봤다'}]},{id:'b',evidence:[{quote:'B는 근사했다.'}]},{id:'c',evidence:[{quote:'그 장면에 공감이 되었다.'}]}]});
 assert.match(text,/3편 정도/);assert.match(text,/제목 없이/);assert.match(text,/공감이 되었다/);assert.match(text,/근사했다/);assert.doesNotMatch(text,/총편수|확정하기|가장 좋아/);
});
test('neutral or negative records do not become positive preferences',()=>{
 const text=culturalReply({topic:'books',works,counts:{},items:[{id:'a',summary:'인상 깊은 책',evidence:[{quote:'A 읽음'}]},{id:'b',evidence:[{quote:'재미있지 않았다'}]}]});
 assert.match(text,/『A』/);assert.doesNotMatch(text,/재미있|인상 깊|완독|가장/);
});
test('casual book questions route to the prepared book view',()=>{
 for(const message of ['나는 올해 책 어떤거봤지?','올해 어떤 책 봤지?','올해 책 뭐 봤어?'])assert.equal(detectTopic({message}),'books');
});

import {buildReplyMessages} from '../server/qwen.mjs';
test('global conversation prompt keeps technical limits in cards and answers with memories',()=>{
 const system=buildReplyMessages({message:'올해 뭐했지?',evidence:{}})[0].content;
 assert.match(system,/모든 질문에서/);assert.match(system,/집계 기준은 별도 카드/);assert.match(system,/모르는 세부사항은 생략/);assert.match(system,/실제 근거가 있을 때만/);
});
