# KakaoTalk conversation-group records

`readKakaoGroups(databasePath, {sanitize, maxChars:8000})` reads the existing SQLite `chunks` table with a read-only connection. It returns an array of collected records and performs no classification, LLM request, network access, or source mutation.

## Grouping

One record represents one `(account_hash, chat_id, stored calendar day)` group. Display names never define identity. Different accounts or rooms with identical names stay separate, as do different days. Missing/invalid dates share one undated bucket **within their known account and room**, with `date:null` and `기간 불명` shown. A missing account or room identity is skipped rather than guessing a shared conversation; `records.coverage.skippedUnidentifiableChunks` reports this count.

The stored date is retained without timezone reinterpretation. SQL checks that the first date component is a valid calendar date. Rows are streamed in account/room/day/time/chunk order, so the reader only retains bounded excerpt state for the current conversation group. Records are returned newest first, with undated groups last.

## Deterministic compaction

Each group preserves aggregate `chunkCount` and `messageCount`. It removes exact repeated normalized lines and a narrow set of short acknowledgements such as `네`, `ㅇㅇ`, and `ㅋㅋ`. Meaningful short statements such as dislikes or cancellations remain. The caller's sanitizer is applied to message text and displayed names.

Long groups retain temporally distributed excerpts including the first and latest meaningful material. The default output is at most 8,000 characters. This is **structural excerpt compaction**, not an AI summary or a claim that all original text is displayed. Large individual excerpts and conversation groups are explicitly marked `contentTruncated:true`. Noisy/sanitized-empty groups remain visible with an explanatory placeholder and their source counts.

`conversationGroup` includes:

- `kind:'structural-excerpts'`
- `chunkCount`, `messageCount`
- `omittedRepeated`, `omittedShort`, `omittedEmpty` (line counts)
- `contentTruncated`, `dedupLimited`, `dateUncertain`
- `sourceReference:{groupKey,kind:'account-room-day',date}` with a hashed group identity
- Up to eight hashed chunk reference samples and `referenceSamplesOnly`

No account identifier, room identifier, or local database path is exposed. The original SQLite database remains the authoritative full conversation store. Subsequent labeling must classify these groups, never individual message/chunk rows.

## Verification

Six fixture tests cover room/day merging, account/room/date boundaries, undated grouping, unknown identity coverage, meaningful content preservation, duplicate/ack compression, sanitizer propagation, nonempty noisy groups, bounded long-group excerpts, early/late context, and byte-for-byte unchanged source databases.

A read-only run on the existing local archive processed 134,678 source chunks / 195,798 messages into 11,298 conversation groups (5,851 in 2026) in approximately 1.73 seconds. No rows had missing account/room identities. 254 groups required excerpt truncation, and 112 groups retained only a noisy/sanitized-content placeholder. Returned JSON measured approximately 23.6 MB. These are observed dataset measurements, not performance guarantees.
