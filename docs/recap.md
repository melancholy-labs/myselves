# Existing year-review cards

`server/recap.mjs` reads existing private JSON outside this Git repository at runtime. It does not copy the earlier application's code or embed personal records into source. `AUTORAG_LAB_PATH` overrides the default sibling `playground/autorag` folder.

Sources:

- `results/year-recap-2026/events.json`: curated dated events and evidence.
- `results/people-2026/consolidated.json`: reconciled confirmed name/role labels and source records. Existing identity corrections are preserved; labels are not merged heuristically.
- `results/life-curve-2026/points.json`: prior event-based interpretive scores and reasons.

## Contract

`await getRecap(section = 'overview')` returns:

```text
{
  section, title, summary, sourceLabel,
  items: [{id,title,summary,date?,dateLabel?,categories,evidence}],
  chart?, stats, provenance
}
```

Supported sections: `overview`, `family`, `people`, `events`, `life`. Aliases: `family-life`, `familyLife`, `life-curve`, `graph`.

- Overview items represent each of the user's six categories and include `highlights` containing up to three dated event cards.
- Family/events items contain event date, original date label (including uncertain dates), categories, and up to four evidence entries.
- People items add `name`, `context`, `dates`, `recordCount`, `recordedDays`, `isFamily`, `contact: null`. Stable hash IDs support selecting recipients without guessing an address. Multiple evidence records on one day are not counted as multiple meetings. Name/role labels are not guaranteed unique people.
- Life items add `score` and `reason`. `chart` has `min:-5,max:5,zero:0`, an explicit subjective-interpretation disclaimer and points containing `id,date,dateLabel,title,score,reason`. These are not actual emotion measurements or a health assessment.
- Evidence is text-only `{source,title,quote,url,line}` with safe HTTP(S) URLs, no filesystem path. UI should render all text using `textContent`, not HTML.
- `provenance.freshSync` is false: these are already curated records, not proof of a fresh import or full exhaustive retrieval. Actual conversational answers continue through AutoRAG Agent separately.

Excluded-topic entries are removed. Money-containing sentences, emails, telephone numbers, HTML and local absolute paths are removed/redacted. No contact is guessed. This service does not send messages.

## Verification

Four synthetic tests cover exclusions/privacy, stable distinct identities and day counts, subjective graph labels/date precision, source provenance/section validation.

Read-only smoke on existing local source data returned 6 overview categories, 86 family/life events, 105 confirmed person/role labels, 266 curated events and 39 graph points. All five responses contained no excluded topic or local absolute paths. Coverage ends 2026-12-08, not the end of December. These counts describe source records, not all real-life activity.

Run `node --test tests/recap.test.mjs` from the myselves folder. No network/provider calls or browser operations are needed for this module.
