# Collected source record index

`server/records-index.mjs` builds a local private JSON index without any LLM or new collection calls. It reads the existing WorkFlowy, Notion, Daylines, Slack, Git Markdown exports and the Kakao SQLite `chunks` table in read-only mode. Monthly dated diaries and Slack transcripts are split on dated headings; Git search exports are split into commits. Documents without precise dates retain month precision or an unknown date. File modification time is never used as event time. Historical Notion raw snapshots already represented by dated normalized exports are excluded to avoid that known duplicate.

Records are document/entry/conversation chunks, **not a count of events, meetings, unique messages or completed embeddings**. Kakao chunk boundaries come from the existing collector. Other duplicate source material may remain. Gmail and Calendar have no collected local export and are not invented.

## Tags

No new LLM tagging and no keyword-based category inference. Existing `events.json` and `consolidated.json` evidence is mapped backward using its sanitized literal quote, date (day or month compatibility), and source when the existing evidence identifies it. An unmapped original remains visible as `미분류`. The old alias rules are not used to guess an identity. Existing curated identity mistakes are not independently corrected here.

## Contract

- `queryRecords({year=2026, source, category, person, q, offset=0, limit=50})` returns `{items,total,facets,coverage}`.
- `year:null` explicitly selects all years; unknown dates appear in that view only, last.
- Items: `{id,date,source,title,excerpt,categories,people,tagging}`. Source paths and credentials are never returned. Excerpt is a sanitized document body bounded to 24,000 characters, with the existing money/topic/contact filters retained.
- Facets: `sources`, `categories`, `people` string arrays and descending numeric `years`.
- `lookupTaggedRecords({message,year})` handles only explicit person/category record-list requests. Topic lists intersect the existing category label with the topic text. Ambiguous person candidates, count questions, and deep interpretation return `null` to the normal routing.
- Tagged replies include `matchedCount` and an `events` card compatible with the existing renderer. Only the first 30 matched records are displayed; `matchedCount` is the full matching record count.

## Cache and validation

`.data/records-index.json` is Git-ignored, mode 0600, with atomic replacement. Fingerprint includes schema version, source root, collected file path/size/mtime and curated metadata. Every five seconds the inventory is rechecked; concurrent reads share initialization. Facets are memoized. No model, Agent or network call occurs here.

Measured locally with Node 24: first build 1.803 seconds; subsequent source/category/person filters 9–12 ms. Cache is about 55 MB; process heap observed 256 MB after building all sources. Current dataset contains 74,339 current-year chunks/documents and six source types. These numbers are collection-unit counts, not human activity totals. The JSON approach is intentionally a bounded local implementation; a SQLite-backed index would reduce memory at larger scale.

Tests cover date splitting, source/date/quote matching, absence of inferred tags, privacy filtering, default/current/all-year filters, paging, intersection filters, cache reuse and file-change invalidation.
