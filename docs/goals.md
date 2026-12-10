# Goal evidence labels

`GET /api/goals?year=2026` can expose `getGoalEvidence({year})` from `server/goal-evidence.mjs`.

The reader only links original **Daylines and Notion** records for the selected year. KakaoTalk, Slack, Git, WorkFlowy and Daylines AI conversations are excluded. This is a deterministic, cached matching layer over collected records; it neither recollects data nor invokes AutoRAG or an LLM on every goal tab visit.

## Private configuration

Create `.data/goal-profile.json` (or use `MYSELVES_DATA_DIR`) with mode 0600. No personal goals or source excerpts are stored in tracked defaults. A missing/malformed profile returns `configured:false` and an empty goal list.

```json
{
  "schemaVersion": 1,
  "goals": [{
    "id": "reading",
    "title": "꾸준히 읽기",
    "description": "읽는 시간을 만들기",
    "year": 2026,
    "matchAny": ["독서", "책 읽"],
    "matchAll": [],
    "effortTerms": ["읽었다", "완독"],
    "excludeTerms": []
  }]
}
```

- `matchAny`: at least one literal term in a local passage.
- `matchAll`: every group must have at least one literal term in that same passage. Useful for a family + travel conjunction.
- `effortTerms`: optional explicit evidence terms; without them generic action phrases are used.
- `excludeTerms`: matching passages are excluded.
- `familyGoal:true`: allows family activities rather than requiring a first-person actor.
- `year`: optional restriction on the goal definition.

## Response

`{year, configured, goals, coverage, notice, cached}`. Each goal has `id`, `title`, `description`, `counts`, `evidence`, and `assessment:'not_assessed'`.

Evidence preserves `recordId`, `date`, `source`, `title`, `excerpt`, `sourceValues`, original record labels, and matched literal terms. `kind` is one of:

| kind | label | Interpretation |
|---|---|---|
| declaration | 목표 | An expressed desire or goal candidate |
| effort | 목표를 위한 노력 | Activity connected to the goal |
| planned | 계획 | Future action or intention, not completion |
| ambiguous | 확인 필요 | Negative, uncertain, other-person or unclear context |

All matches are retained, newest first. Counts are linked passages, **not activity frequency, revenue earned, skill improvement, or goal completion**. Sparse/ambiguous Korean prose and collapsed source formatting can still misclassify passages; original excerpts remain visible for review. In particular repeated monthly phrases are not repeated achievements. A goal with no matches stays visible with zero counts and an unmatched ID.

The cache key includes goal definitions, source fingerprint, label overlay revision and algorithm version. Private cache files are written atomically with mode 0600. Editing a goal definition or source invalidates the derived cache.
