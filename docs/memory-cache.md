# Agent evidence cache

`server/memory-cache.mjs` keeps actual successful AutoRAG Agent results in the private, ignored `.data/memory-cache/` directory (files0600, new directory0700). It stores evidence, not final Qwen conversation replies. Cache TTL is24hours. No Lite search or simulated Agent response is used.

## Integration

```js
import {memoryCache} from './memory-cache.mjs';
const found = await memoryCache.lookup({message, history, year, mode, recapSection, model, sources});
// ready: {status:'ready', evidence, cacheHit:true}
// pending: {status:'pending', jobId}
const job = memoryCache.getJob(jobId);
// pending: {status:'pending', jobId, queued:boolean}
// ready: {status:'ready', evidence, cacheHit:false}
// error: {status:'error', error:{code,message}}
```

`lookup` returns after reading cache metadata; it does not await the long Agent search. A miss starts or queues the real Agent. The server may immediately narrate existing curated recap data while clearly identifying that provenance, then poll for actual Agent evidence. Unknown facts must remain pending until evidence is ready.

Identical requests share a single job. One Agent runs at a time and at most four more requests wait. A full queue rejects with `AUTORAG_BUSY`. A request's AbortSignal is intentionally not forwarded, since multiple turns can share a job; the job has its own180-second deadline. Stopping frontend polling does not claim the shared Agent was canceled.

Cache identity includes NFC-trimmed message, full supplied history, year, mode, recapSection, model and sorted source selection. Source version hashes file metadata (relative path, size, mtime) under canonical historical diary, daily and monthly directories, plus existing event/people/life graph JSON. File edits, additions and deletions invalidate matches. No source text is read just to compute this fingerprint. Results from an older version cannot match the new key.

Jobs are in-process handles; after restarting the app, successful evidence remains on disk but pending job IDs disappear. Lookup can reuse persisted success. Failed/expired requests are never persisted. Provider exceptions are not returned verbatim.

## Verification

Four targeted tests cover nonblocking miss/singleflight, disk reuse, history/model/source/version isolation, queue limit/one activeAgent, sanitized failures/no errorcache, expiration, and independence from an aborted HTTPrequest. All use injected Agent functions, with no paid calls. The production singleton invokes existing `runAgent` directly.
