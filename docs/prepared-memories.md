# Prepared memory evidence

`getPreparedMemory({message, year, mode})` asynchronously returns `null` for unrelated topics or unavailable records, otherwise an evidence object usable by `composeReply`. It handles desired-life questions and philosophy/reading questions without a new Agent call. Integrate before general `memoryCache.lookup`; use its `evidenceMode: 'prepared'` rather than `agent-cache`.

The private `.data/prepared-memories.json` contains 15 date-labelled excerpts checked against source files, plus separately identified tentative interpretations. It is ignored by Git and mode 0600. Source paths/line numbers remain in private verification metadata; returned citations expose friendly source labels and source URLs, not local paths. Facts are cached in memory and reloaded when file mtime/size changes. Missing or malformed caches return null so retrieval can continue.

This is **original-record-verified**, not a completed AutoRAG Agent result. Earlier broad searches reportedly timed out; these facts must not be presented as freshly retrieved or Agent-verified. Actual AutoRAG result caching remains the separate `memory-cache.mjs` path.

A selected past year limits facts to that year or earlier. Explicit years in the message restrict the evidence further. Interpretations survive only when every supporting fact survives filtering. A reading-specific question excludes unrelated personal material. No record counts, complete reading list, or completed-book status are inferred.

Verification uncovered two material qualifications: one older entry records advice from other people, not the author's personal declaration; the later archive retains uncertainty about work and life alongside aspirations. The response should preserve both, rather than claiming a definitive shift or solved purpose. A book-title entry alone does not establish completion.

Validation: `node --test tests/prepared-memories.test.mjs` (4 tests); real private corpus load and Git-ignore check. No external requests or paid generation.

## Completed reply reuse

`reply-cache.mjs` stores successful Qwen replies privately for 24 hours. Its key includes the complete request context, model, conversation history and supplied evidence; changed sources or dialogue context cannot silently reuse an unrelated answer. Cache hits are explicitly reported as previously generated Qwen responses, not a new model call. One successful live desired-life answer was preserved after the cache wrapper was added. New uncached questions still depend on provider latency; prewarming experienced a timeout, so no universal latency guarantee is made.

Qwen WAV output is also stored under ignored `.data/speech-cache` keyed by text, TTS model and voice. Restart smoke verification with the same question/context returned the saved reply in approximately 25 ms and the saved audio in approximately 5 ms (server response times, not measured perceived playback latency). New or contextually different questions still require generation. Idle, smile and serious reusable clips are served with HTTP byte ranges; they are ambient expressions, not speech-synchronized lip animation.
