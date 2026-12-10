import test from 'node:test';
import assert from 'node:assert/strict';
import { parseObjects, normalizeResult, runAgent, evidenceDate, enrichEvidence, redactLocalPaths, recapVerification, historicalMonthScope } from '../server/autorag.mjs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('parses concatenated pretty JSON with escaped braces', () => {
  assert.deepEqual(parseObjects('noise\n{"type":"progress","text":"a } \\""}\n{\n"answer":"ok", "results":[]}'), [{type:'progress',text:'a } "'}, {answer:'ok',results:[]}]);
});
test('normalization preserves evidence and does not expose local absolute paths', () => {
  const r = normalizeResult({answer:'fact',results:[{number:2,title:'2015-12-28 diary',source:'/Users/name/private/diary.md',summary:'summary',evidence:[{excerpt:'actual excerpt'}]}]});
  assert.equal(r.citations[0].excerpt,'actual excerpt');
  assert.equal(r.citations[0].source,'diary.md');
  assert.equal(r.citations[0].date,'2015-12-28');
});
test('missing or failed final answer is not presented as success', () => {
  assert.throws(()=>normalizeResult(undefined),{code:'AUTORAG_INVALID_RESPONSE'});
  assert.throws(()=>normalizeResult({answer:'fallback',results:[],diagnostics:[{code:'no-final-answer',severity:'warning'}]}),{code:'AUTORAG_INCOMPLETE'});
});
test('already aborted calls do not start providers', async () => {
  await assert.rejects(runAgent({message:'hello',signal:AbortSignal.abort()}),{code:'ABORT_ERR'});
});
test('recap verification uses one canonical file and respects selected sources/year', () => {
  assert.match(recapVerification('overview','review',2026)?.scope,/notion-monthly\/search\/2026-11\.md$/);
  assert.equal(recapVerification('overview','review',2025),null);
  assert.equal(recapVerification('overview','review',2026,['daylines']),null);
});
test('month documents with multiple entry dates are not labeled as first neighbor day', () => {
  assert.equal(evidenceDate('WorkFlowy 2015-12', '## 2015-12-27\nneighbor\n## 2015-12-28\nanswer'), '2015-12');
  assert.equal(evidenceDate('Notion Daily 2025-04', '- Date: 2025-04-14\nentry'), '2025-04-14');
  assert.equal(evidenceDate('26년 3월 · Monthly Review', '회고'), '2026-03');
});
test('local paths are removed from displayed prose without removing surrounding evidence', () => {
  assert.equal(redactLocalPaths('책을 읽음 /Users/name/private/file.md 다음 문장'), '책을 읽음 [로컬 경로] 다음 문장');
});
test('full measured evidence content replaces abbreviated excerpt and rejects out-of-scope source', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'myselves-evidence-'));
  try {
    const source = join(dir, 'diary.md'); await writeFile(source, 'neighbor\nactual requested entry');
    const result = {sessionId:'s', answer:'answer',results:[{number:1,title:'diary',evidence:[{excerpt:'neighbor only'}]}]};
    const memory = {curatedResults:[{sessionId:'s',number:1,evidenceIds:['e']}],evidenceChunks:[{stableEvidenceId:'e',source,content:'neighbor\nactual requested entry',excerpt:'neighbor',lineNumber:1,lineEnd:2}]};
    const enriched = await enrichEvidence(result,memory,[dir]);
    assert.match(normalizeResult(enriched).citations[0].excerpt,/actual requested entry/);
    await assert.rejects(enrichEvidence(result,memory,[join(dir,'diary.md')]),{code:'AUTORAG_SOURCE_OUT_OF_SCOPE'});
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('explicit historical month scopes only the intended source and period',()=>{
 assert.match(historicalMonthScope('2019년 3월 11일 첫 출근',2019),/wf-daily-2019-03\.md$/);
 assert.equal(historicalMonthScope('2019년 3월',2020),null);
 assert.equal(historicalMonthScope('2019년 3월과 2020년 비교',2019),null);
 assert.equal(historicalMonthScope('2019년 3월',2019,['notion']),null);
 assert.equal(historicalMonthScope('2019년 전체',2019),null);
 assert.equal(historicalMonthScope('2026년 3월',2026),null);
});

test('known mirror maps only byte-identical files and extracts an actual quoted passage',async()=>{
 const {mkdir}=await import('node:fs/promises');
 const dir=await mkdtemp(join(tmpdir(),'myselves-mirror-'));
 try{
  const originals=join(dir,'originals'),mirrors=join(dir,'minsync');await mkdir(originals);await mkdir(mirrors);
  const source=join(originals,'2019-03.md'),mirror=join(mirrors,'2019-03.md.md');
  const passage='actual quoted requested passage from the diary';const content=`header\nneighbor\n${passage}\nend`;
  await writeFile(source,content);await writeFile(mirror,content);
  const result={sessionId:'s',answer:`“${passage}”`,results:[{number:1,title:'2019-03'}]};
  const memory={curatedResults:[{sessionId:'s',number:1,evidenceIds:['e']}],evidenceChunks:[{stableEvidenceId:'e',source:mirror,content:'header'}]};
  await enrichEvidence(result,memory,[originals],mirrors);
  assert.equal(result.results[0].source,source.replace('/var/','/private/var/'));
  assert.match(result.results[0].evidence[0].content,/actual quoted requested passage/);
  await writeFile(mirror,'different content');
  await assert.rejects(enrichEvidence(result,memory,[originals],mirrors),{code:'AUTORAG_SOURCE_OUT_OF_SCOPE'});
 }finally{await rm(dir,{recursive:true,force:true});}
});
