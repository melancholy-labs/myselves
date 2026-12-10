# Resident AutoRAG Agent

`warmAgent()` creates one lazy `AutoRAGAgent` from the installed librarian SDK. Call it during server startup. `runAgent(options)` reuses that instance, serializes independent searches and consumes `searchDocumentsStream`; there is no per-question Node/CLI spawn. `closeAgent()` aborts active work, drains the queue and stops the SDK refresh loop. The SDK disposes each unbound Pi session itself and resets its evidence ledger, citation numbering, user requests and conversation state between searches. This is the full Agent, not Lite retrieval.

## Runtime and model

Use Node 24. The existing lab SDK and index are reused; no package installation or embedding rebuild is required. The main Agent, Jev sLLM and decomposition all use `qwen3.8-flash`. Their Model objects set `reasoning:false` and `samplingParams.enable_thinking:false`; this latter field is essential because decomposition internally requests minimal reasoning. The installed provider serializer applies sampling parameters last. A network-free test exercises that serializer and asserts the actual request payload contains `enable_thinking:false` both with no reasoning option and with `minimal`.

Limits: minSyncTopK 8, mergedEvidenceCeiling 12, minSyncScopedQueryTopK 8; prefetch topK/sectionLimit 4. Final result topK is 4 (2 for an explicitly scoped monthly file). These are retrieval limits, not a guarantee of exact output citation count.

The server's conversational answer model remains independently selectable; Agent retrieval is deliberately fixed to Flash. Credentials remain in the external local environment file and are never written to the config, tests or reports.

## Scope and evidence

Omitted `year` defaults to 2026. Explicit historical year uses that year; explicit `null` permits all periods. Annual retrieval uses the SDK virtual scope glob `**/*YEAR*`; an explicit WorkFlowy year/month uses the precise original file. The parent request router resolves natural-language period selection. Prompts restrict sources and content dates; post-validation rejects citations with missing or different years rather than mixing them silently.

Original indexed search-root aliases are retained, while messenger connectors and unrelated roots are excluded. Results are checked against the selected personal source roots. A MiniSync mirror is accepted only under the known mirror directory and only when its bytes exactly match a permitted original file with the matching filename. A mirror is never accepted merely because its filename resembles a diary.

The adapter uses recorded line ranges when available. For truncated persisted content, an exact quoted passage from the Agent answer can be independently located in the same verified source and displayed with nearby lines. It does not synthesize an excerpt or borrow evidence from a different file. The private optional `MYSELVES_AGENT_AUDIT=1` artifact stores raw result and evidence metadata under Git-ignored `.data/autorag/`.

## Validation (2026-12-10)

- 15 focused tests pass: singleton reuse, serial calls, independent responses, cancellation and subsequent request, serializer thinking payload, evidence date handling, byte-identical mirrors, rejected changed mirrors, and cited source range expansion.
- Actual SDK initialization: 1.113 seconds.
- Actual historical query about 2019-03-11 first day at work: 14.430 seconds including initialization; one citation with 1,531 characters containing the requested date and first-day text. The earlier CLI run of a related question took 93.2 seconds.
- Actual default-year question about philosophy/books: 57.607 seconds including initialization; five citations, all dated 2026 (July–November).

These are two observed requests, not a benchmark or a 15–30 second latency promise. Broad context searches still take time. Prepared aggregate lookup, result caching and visible streaming progress remain necessary. No browser testing was performed.
