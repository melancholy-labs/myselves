import test from 'node:test';
import assert from 'node:assert/strict';
import {buildApplauseRequest,validateApplauseEstimate} from '../server/applause-avatar.mjs';
test('applause is a silent short one-time portrait request with matching endpoint frame',()=>{
 const body=buildApplauseRequest('https://example.invalid/photo.jpg');
 assert.equal(body.image_url,body.end_image_url);assert.equal(body.duration,6);assert.equal(body.generate_audio,false);assert.equal(body.resolution,'480p');assert.equal(body.model,'seedance-2-fast');assert.match(body.prompt,/three gentle natural claps/);assert.match(body.prompt,/return to the relaxed reference pose/);
 assert.throws(()=>buildApplauseRequest('file:///private/photo.jpg'));
});
test('paid estimate must stay within the authorized one-clip cap',()=>{
 assert.equal(validateApplauseEstimate({currency:'USD',usd:.3261}),.3261);
 for(const quote of [{currency:'USD',usd:2.01},{currency:'EUR',usd:1},{currency:'USD',usd:0},{currency:'USD',usd:'bad'}])assert.throws(()=>validateApplauseEstimate(quote));
});
