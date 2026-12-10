# Background labeling and profile-local state

The label index supplements the collected-record index. It never rewrites source exports or AutoRAG embeddings. Native `worker_threads` perform record loading, Daylines metadata joining, and labeling away from the HTTP thread. Importing the module or reading settings never starts a job. No network, LLM, or paid generation is performed by this job lane.

## Interface

`server/label-jobs.mjs` exports async functions:

- `getLabelConfig()` and `saveLabelConfig(config)` use the engine's fixed six major categories and configurable `labels` array. Saving does not start work. A save during a running job returns a `LABEL_JOB_BUSY` error with HTTP status hint 409.
- `startLabelJob({year:2026})` starts one job and immediately returns its status. `year:null` means all dates. Another active start is rejected rather than producing duplicate jobs.
- `getLabelJob()` returns `{id,status,year,stage,processed,total,percent,stats,error}`. States are `idle`, `running`, `completed`, `canceled`, `interrupted`, and `failed`. Stages are short Korean UI strings. Progress reflects records actually processed, with 100% published only after the finished index has been committed.
- `cancelLabelJob()` terminates the worker and retains the previous complete index. Late completion events cannot publish a canceled candidate.
- `getLabelOverlay()` returns `{revision,records:Map,stats,sourceFingerprint,taxonomyHash}`. The map is memoized per committed revision. Integrators should check the source fingerprint before applying an overlay to changed collected records.

`createLabelJobManager({stateDir,basePath,...})` supplies isolated app/profile instances. Defaults use `MYSELVES_DATA_DIR` (or app `.data`) and `AUTORAG_LAB_PATH` (or the existing local AutoRAG workspace). The only profile-specific information comes from these roots. No user names or personal filesystem paths are built into the classifier/job contracts. New profiles use `일과 업무` for the stable `work` category; the existing profile retains its legacy work display name when that name exists in its curated categories. The selected defaults are persisted when the first job starts.

## Storage and recovery

Private mode-0600 files live under `<stateDir>/labeling/`: `taxonomy.json`, `job.json`, and `overlay.json`. The folder is mode 0700 when newly created. A worker writes a separate candidate; the parent atomically replaces `overlay.json` only after successful validation. Existing complete annotations remain available throughout processing.

A process restart converts a persisted `running` job to `interrupted`. The user can restart it. Completed prior annotations are reused when the record content, source metadata, taxonomy, person dictionary, and engine implementation match. Interrupted partial work is intentionally not published or treated as completed. Taxonomy/source revisions invalidate stale annotations from other years rather than silently carrying them forward.

## Daylines and identities

Daylines source tracks are joined by `sourceEntryId`, never by copying every track from the same calendar day onto each record. A date-only record remains independently classifiable; no missing metadata match is invented.

Known person names come from collected records, supplemented by optional profile-local `results/people-<year>/consolidated.json` alias rules. A short nickname that matches several known people supplies multiple candidates to the engine, preserving ambiguity. Explicit but unknown person mentions are retained as review-needed candidates by the engine rather than merged into an existing identity. Labeling completion means every target record was evaluated, not that every record received a confident label.

## Verification

The job tests cover live progress, settings/start conflicts, atomic publication, late completion after cancellation, restart recovery, profile isolation, unchanged-record reuse, taxonomy/input invalidation, Daylines entry joins, ambiguous aliases, and a real native worker against a fresh synthetic profile without curated personal data. Root integration owns HTTP routes, frontend progress, source changes, and the production dataset run.

## Current integrated run

The 2026 run evaluates 15,354 collected records after Kakao room/day compaction: 8,594 have major categories and 6,760 remain unclassified. Review-needed is an overlapping status, not an additional record count. The follow-up run reused 9,503 unchanged annotations and processed 5,851 grouped Kakao records. Daylines supplied entry-specific source metadata for 2,796 retained nonempty entries. These are observed record counts, not event/person counts.

The app exposes label settings and real job progress inside Original Records. `/api/labels` GET/PUT and `/api/indexing` GET/POST plus `/api/indexing/cancel` POST are local app routes. Label filters also feed conversational fast lookup. App origin checks apply to mutations.
