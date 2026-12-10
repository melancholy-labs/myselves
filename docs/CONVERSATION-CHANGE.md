# Conversation simplification and latency repair

- Keep avatar, conversation, composer. Remove slogans and persistent topic tabs.
- Move settings, source trace and saved goals behind explicit controls; preserve scenario actions in contextual chat cards.
- Break the unconditional Agent-before-answer dependency: existing curated recap is usable immediately; successful Agent results persist privately and are reused by exact context/source version. Agent work on missing context is bounded and runs separately, never claimed complete before it is.
- Record evidenceMode (snapshot, agent-cache, agent-live) and timing. No simulated Agent success. No unrelated avatar video.
- Add targeted regression tests for cache context/version isolation, single-flight background jobs, fast snapshot path and explicit unknown-query pending response before implementing backend changes.

## Connection failure recovery

Observed server failure: `TypeError UND_ERR_CONNECT_TIMEOUT` while contacting Qwen. The UI had replaced the server's explanation with a generic error. Chat now retries a transient connection once within a 20-second model budget. If generation still fails and verified excerpts are available, it displays those excerpts with an explicit generation-failure label; it does not claim a successful Qwen answer or cache the fallback as generated text. User cancellation remains cancellation. Without evidence, a specific failure remains visible.

Validation: provider retry/error/cancellation unit tests and evidence-only fallback tests. This reduces blank failed turns but does not assert that provider connectivity itself has been repaired.

## Short conversation and streamed speech

General questions allow up to 4–5 sentences (350 characters); specific questions target 1–2. The prompt asks for overall patterns, not a recital of dates and records. Reply-cache format advanced to v2 so the former verbose responses are not replayed. Source details remain expandable; degraded model replies speak only a short connection notice.

`POST /api/tts/stream` forwards Qwen SSE-derived 24kHz mono PCM16 as NDJSON to a continuous WebAudio scheduling queue. Ethan is the default male voice. Completed PCM is cached privately by text/model/voice; interrupted streams never become cache hits. End-to-end local HTTP probe: first PCM 1.284 seconds, 14 chunks, completed in 1.828 seconds; cached repeat first PCM 6.6ms. These are measured arrivals, not a claim of human-verified audible smoothness. Browser automation and microphone listening were not performed.

Talking uses a pre-generated silent generic mouth-motion loop, not phoneme-aligned lip sync. Header management tabs are events/people/goals; the historical life graph belongs inside the conversation.

## Actual answer generation repair

The former 20-second generation budget cut off responses and substituted a source-only fallback. For the workspace-verified qwen3.8-flash and qwen3.7-plus models, chat now explicitly sends enable_thinking:false; other model capabilities are not assumed. Both short direct probes returned real text successfully. A full personal-evidence Flash request returned an answer in 2.23s. After server restart, three uncached end-to-end requests (review, personal direction, goals) returned actual generated answers in 5.98–7.73s, all without fallback. Default chat now allows 40 seconds and surfaces genuine errors rather than claiming that a source-only message answered the question. These live observations supersede the earlier fallback behavior described above.

Management timelines sort by full ISO date descending and group by YYYY-MM, preserving year boundaries. People sort by recordCount descending with name ties and no month navigation. Counts are labelled mention records, not meetings. Multi-year ordering is fixture-tested; the current recap endpoint still supplies its existing 2026 dataset.

## Remove phrase acceptance

Delete the automatic keyword/goal acceptance controls from chat replies. Keep manual goal creation only in the Goals view. Do not delete previously saved local records; the Goals view displays goals only. Verify removal of acceptance copy and preservation of the manual goal submit path.

## Demo-flow repair plan

Preserve the current avatar-first shell. Fix gratitude email channel/subject and bounded failure templates; keep manual copy only. Stream long speech in one playback context with bounded chunk prefetch. Expose four recap chapters within conversation. Use smile/serious only for listening/preparing, talking while speaking. Replace onboarding legalistic lead with short service copy and a readable 1.5-second prepared-record connection sequence; retain the accurate demo footnote. Add optional STT auto-send without submitting existing drafts. Remove only proven unused files after checking imports; VALID_SECTIONS remains active.
