# myselves

## Platform
web

## Product
A personal conversation with your past selves, grounded in your own records. Korean-first, type-to-talk interaction; real AutoRAG Agent retrieval and Qwen voice playback.

## Audience and job
The owner reflects on a year, speaks to a past self, considers life keywords, and chooses a next goal. Suggestions are interpretations for the owner to accept or revise, never diagnoses.

## Stack
New implementation using vanilla HTML, CSS, and JavaScript with no dependencies. Server endpoints are specified in docs/CONTRACT.md. Embeddings and the private portrait remain outside this repository.

## Brand commitments
Large personal portrait beside conversation. Dark olive and warm ivory. Quiet, direct, personal language.

## Evidence and constraints
/api/avatar supplies the owner's photograph. Answers, citations and invocation traces come from the server; never fabricate evidence or successful model execution. Qwen audio only; a static portrait does not claim lip synchronization. Browser operation was explicitly excluded from verification.

## Privacy
Conversation stays in memory on the client. Only explicitly accepted keywords and saved goals enter localStorage. No API keys in the client.

## Guided demo journey
The requested next surface starts with selecting Slack, Notion, Daylines, WorkFlowy, Gmail, Google Calendar and Kakao sources, then demonstrates connecting an existing index (not new collection). A year overview leads to family/life, people, events and life-graph material; topic exploration continues through actual Agent questions and Qwen speech. The user can review a gratitude message draft without sending it, choose next-year goals and express the life they want. Source availability and personal recap content must come from the scenario API, never fabricated in the frontend. The seven stages are source choice, index preparation, annual overview, memory exploration, gratitude draft, goals and desired life.

## Scenario implementation
The frontend now consumes sources/connect/recap/thanks endpoints from docs/SCENARIO.md. Available sources are verified by the local API, curated snapshots are labeled, and recap exploration still invokes the real Agent. Gratitude drafts are reviewed and copied only. Audio recordings are transcribed via the server (6 MiB maximum), then reviewed in the composer before sending. No unrelated prerecorded portrait video accompanies newly generated speech. Desktop packaging remains the wrapper owner's responsibility.

## Current interaction priority
The user requested plain, concise UI: one conversation beside the avatar, no mode tabs or emotional hero copy. Saved content opens separately. Natural language and in-message follow-ups guide the scenario. A muted ambient idle avatar is explicitly desired; it is labeled as unsynchronized background expression in settings and falls back to the photo. Current-answer video remains separate.

## Self-management views
Compact events, people, finance and goals views are now part of the requested service. The avatar conversation remains primary. Records appear as date/title/body notes. Finance records consist only of amounts and dates entered by the user; there is no verified live balance, inferred income or restored historical income data. Goals continue to use explicitly accepted local choices.
