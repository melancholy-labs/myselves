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
- Node tests: 226 passing with synthetic fixtures; no private dataset required for the test suite.
- Native Swift build succeeded; four native tests passed and one configuration-dependent test skipped.

A generated demo is a reconstruction using real API answers and existing avatar loops, not a screen recording. Generic talking motion is not live lip synchronization. Actual microphone input, speaker playback quality, full visual interaction and arbitrary open-ended questions have not been exhaustively verified.
