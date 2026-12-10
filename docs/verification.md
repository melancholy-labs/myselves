# Scenario verification — 2026-12-10

The private local dataset was used for real API smoke tests. Personal responses, media and API credentials are deliberately excluded from this repository.

- Source selection and existing-index connection: passed for five available local sources. Gmail/Calendar are unavailable in this dataset.
- Overview, family, people, events and life-chart card endpoints: passed.
- Annual overview uses previously completed whole-year review evidence; goals reuse that evidence rather than launching another broad search.
- Historical reflection uses verified prepared excerpts when available. Explicit live-search bypass remains available.
- Uncached AutoRAG Agent query scoped to a historical month: completed with citations in 16.7 seconds in this environment. This is one measurement, not a general latency guarantee.
- Email/message gratitude drafts: passed, including email subject; no messages sent.
- Male Qwen PCM speech response and idle/talking video range serving: passed.
- Model response parsing rejects malformed/raw evidence JSON, with one bounded format-repair attempt.
- Node tests use synthetic fixtures and do not require private data. The optional provider-serializer integration test runs when the external AutoRAG provider SDK file is installed; otherwise it is explicitly skipped. A missing transitive dependency or an assertion failure in an installed SDK still fails the test. Standalone checkout validation is recorded below.
- Native Swift build succeeded; four native tests passed and one configuration-dependent test skipped.

A generated demo is a reconstruction using real API answers and existing avatar loops, not a screen recording. Generic talking motion is not live lip synchronization. Actual microphone input, speaker playback quality, full visual interaction and arbitrary open-ended questions have not been exhaustively verified.

## Standalone source-checkout test (2026-12-10)

A temporary `git clone --no-local` outside this workspace was tested with Node 24, without a sibling `playground/autorag`, private `.data`, or installed SDK. The provider-test fix was overlaid before running the complete suite: **226 passed, 1 explicitly skipped, 0 failed** (227 total). The skip is only the optional installed-provider serializer integration.

In the development workspace where the provider SDK is installed, all five resident-Agent tests passed, including that serializer integration. A separate deliberate broken-provider fixture (entry point present, transitive import missing) failed with `ERR_MODULE_NOT_FOUND`, confirming that the skip does not hide a broken installation.

## Unified app and goal features

The canonical source, development app and Git remote now use the single `myselves` folder. Previous copies are archived outside the workspace. The public README was preserved byte-for-byte during consolidation. Source datasets, private goals, avatar media and generated videos remain ignored under `.data`. The user-added README screenshots/GIF already committed to the public repository are preserved unchanged.

- Goal evidence: five locally configured goals; only Daylines and Notion, with declaration/effort/planned/ambiguous labels. Counts are passages, not achievements. The existing completed evidence cache is reused.
- People: gratitude prompt and recipient selection, editable email draft, explicit `mailto:` link. Native shell permits mail-app handoff only on user-activated links; no mail sending endpoint.
- Avatar: prerecorded applause once when annual-overview speech starts, cancelable and followed by normal talking/idle behavior.
- Brand: small SVG m mark and favicon.
- Validation: 253 Node tests and six native Swift tests pass; build succeeds. App audio/visual and the user's configured mail handler were not manually operated.
