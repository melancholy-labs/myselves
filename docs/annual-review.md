# Whole-year batch review

`server/annual-review.mjs` processes **all supplied, relevant records** in batches of 100. There is no first-100 result cap. The source layer must pass a complete filtered record set through `evidence.curatedRecap.items`; if its declared `selection.eligibleRecords` exceeds the supplied length, processing fails rather than calling a sample complete.

Each model input contains every record in that batch, with its ID, date, categories, title, compact summary, and bounded source excerpts. This is a review of those structured records and excerpts, not a claim that the model reread every byte of the original source files. Record IDs are checked on every returned highlight. Empty, malformed, invented-ID and duplicate-ID summaries are rejected. Highlight selection is interpretive; validated IDs establish traceability, not factual proof of every generated statement.

## Integration

- `await annualReviewer.lookup(options, evidence)` returns `pending` with `annual-*` job ID, or `ready` with condensed evidence.
- `annualReviewer.getJob(id)` is synchronous and returns pending progress, ready evidence, an error, or `null`.
- Pending fields: `processed`, `total`, `batch` (completed batches), `batches`, `stage`, `elapsedSeconds`, `trace`.
- Ready evidence contains `annualReview`, `batchSummaries` and source `citations`. It excludes the original hundreds of record objects; the normal Qwen conversation composer can synthesize a short answer from all batch summaries.
- More than 100 records produces the acknowledgement `와, 올해 기록이 정말 많네. 쭉 다 확인해볼게.`. The caller owns acknowledgement audio and polling UI.
- These are local-index/Qwen summaries, **not live AutoRAG Agent calls**. The UI must preserve that distinction.

The Qwen mapper uses the existing configured workspace endpoint and selected model, JSON output, reasoning off for the models supported by `conversationModelOptions`, a 45-second per-batch signal, and the existing bounded HTTP retry helper. At most two mapper calls run concurrently per reviewer, even across jobs. A failure stops scheduling further batches; already running batches settle, and successful batches remain cached for retry.

## Cache and persistence

Private files live below `${MYSELVES_DATA_DIR || '.data'}/annual-review`, mode 0600, directories 0700. Batch cache keys include prompt/schema version, model and all compact record content. Complete cache keys include the full input set. Concurrent identical requests share one job; overlapping batches share in-flight work. A failed job never publishes a complete cache. Process restarts reuse completed whole reviews or completed batch caches when retried. There is no autonomous generation on import.

Client polling cancellation currently stops waiting in the UI; it does not cancel shared provider work. No guarantee is made that every source record is itself a unique real-world event; source deduplication and scope selection happen before this module.

## Verification

`node --test tests/annual-review.test.mjs` checks 101/250-item full coverage, the 100-item batch boundary, max-two concurrency, shared jobs, restart cache reuse, invalid-citation failures, successful-batch retry reuse and rejection of truncated inputs. Tests inject a mapper and do not make paid calls. Production HTTP verification belongs to the integrating server flow.

## Transport ID hardening

Provider requests use batch-local `r1` … `r100` IDs instead of long source hashes. Validated IDs are mapped back to original IDs before any cache write or downstream merge. Repeated known IDs retain their first valid highlight; any unknown ID rejects the response. Invalid JSON/summary/citation receives at most one semantic retry within the same caller-provided deadline. Transport retries remain separately bounded by the shared Qwen helper. Cache schema version 4 is retained, so already validated batch summaries are reusable. Validation failures are reported as summary/source-link failures, not network disconnections.

Mapper output is prompted for a 400-character summary and up to eight 100-character highlights. The integrating final evidence uses up to three highlights per batch plus every batch summary; the full validated batch result remains in the private batch cache.
