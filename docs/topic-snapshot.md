# Local topic queries

`getTopicSnapshot({message, year, mode})` returns `null` for unrelated, reflective, or historical questions. Otherwise it returns `{answer, evidence, card}`. The short `answer` can be returned and spoken directly, with no Qwen or AutoRAG call. Run this before prepared-memory matching, which otherwise captures reading questions.

`card` is `{type: 'events' | 'people', topic, data}`. Its `data` preserves the recap shape with filtered `items`, plus `counts`, `works`, `unclassifiedItems`, and `countDefinition`. Render the list instead of reading it aloud. `evidence` labels this as a snapshot, never a live Agent result. Every matched record is retained in citations; each excerpt is bounded to 180 characters. Original sanitized recap content remains in cards.

The default year is 2026. Explicit other years, last year, and questions about why, meaning, change, or desired life return null. Topics cover movies, books, culture, travel, basketball, hobbies, people and events. Sources are the existing recap reader, preserving its privacy filters. No personal records are embedded in tracked code.

Counting contracts:

- Movies: only records explicitly saying film qualify for the confirmed named-title count. Duplicate titles collapse; partial watching is flagged. Other unclassified screen works are separate, and unnamed/plural viewing prevents a total-viewing claim. This is intentionally not a filmography inferred from title recognition.
- Books: named works and explicitly completed works are separate. Volumes are not counted as titles. Alternative titles and mixed cultural records remain uncertain.
- Basketball: sum dedicated monthly “농구한 날 N일” aggregates, including practice, never add individual event records. Contradictory monthly totals fall through instead of choosing one.
- People: person records sorted by mention count, not a verified count of meetings. Family is included.
- Other topics: curated scenes, not total occurrences. Travel/hobbies use categories rather than keyword matches in book titles.

Coverage and cutoff are returned in evidence and card provenance. Empty matches do not prove the activity never occurred. The reader coalesces concurrent loads, holds warm data for five seconds, then checks source modification-time/size fingerprints before rereading. No embeddings or network calls are needed.

Validation: synthetic tests cover year/reflection routing, title deduplication, partial viewing, book completion, monthly double-counting/conflicts, full result preservation, people sorting and cache refresh. Local smoke queries returned in 0–20ms on the existing fixture; this is local lookup timing, not end-to-end UI/TTS latency.
