# myselves design

## Surface and direction contract
Operate: a personal reflection conversation, with a persistent photographic presence.
THESIS: meet your past self at human scale while using a familiar text conversation.
OWN-WORLD: dark olive shell, warm ivory workspace, muted green selected states, restrained corners and generous conversational spacing.
STORY: choose a period and subject, write freely, read the answer and its sources, hear Qwen audio, choose your own keywords and goals.
FIRST VIEWPORT: wide personal photograph on the left, conversation and composer on the right. On mobile the photograph becomes a compact upper presence and the working conversation follows. The composer is the primary action.
FORM: seed: none (pinned); “데모처럼 큰본인얼굴+대화, dark olive warm ivory.” Code-led implementation using the explicit request as direction.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Tokens and components
Background #242b21; paper #f6f4eb; text #2d3429; muted text #636959; border #d6d9ca; accent #c7d7a4; error #8c352a. Korean system UI fonts avoid an external font dependency. Portrait title 42–70px desktop, 37px mobile; conversational body 14px. Desktop two-column split changes to a vertical layout at 760px. Focus indicators, reduced-motion support, semantic form labels, live status, and text-based error recovery are provided.

## Honest motion and assets
The only motion is a small voice indicator during successful audio playback. It does not claim audio amplitude measurement or lip synchronization. The portrait is the owner's actual externally supplied image at /api/avatar; no raster is copied into the repository. An unavailable image yields a readable fallback. No generated imagery or third-party portrait is substituted.

## State grammar
Waiting, streaming, completed, cancelled, failed, preparing speech and playing speech are distinct. Completed answers expose citations and invocation evidence. Partial answers never enter conversation history. Selecting a model expresses a request; only a server-returned completed model field identifies actual execution. A blocked autoplay exposes an explicit playback button. Accepted words and goals persist locally; chat does not.

## Verification and remaining limitation
Code reviewed for request cancellation, UTF-8 stream boundaries, terminal-answer requirement, safe DOM text insertion, HTTP-only source links, localStorage failure, audio cleanup, and keyboard composition. Browser interaction/render inspection was explicitly prohibited by the task owner, so no screenshot or visual-verdict claim is made. Visual appearance and actual browser audio remain for a later authorized runtime check.

## Desktop shell adaptation
The native wrapper hosts the same localhost application. At widths above 760px, the app occupies the available viewport, the message log owns flexible scrolling, and the composer remains outside that scroller. Saved items scroll within a capped area. Compact-height desktop windows reduce shell spacing; exceptionally short windows revert to document scrolling to preserve access to all controls. Mobile widths retain the vertical portrait/conversation layout. No native-wrapper files are owned by this UI implementation.

## Review corrections
Period selection includes “전체 기간” (null); past-self defaults to all records and year review defaults to the status-reported current year. Year is a search request, not a guaranteed strict index filter. Configuration availability is labeled 설정됨 and explicitly distinguished from a successful live call. During chat requests, server phase text and actual elapsed seconds replace implied progress; timers stop on completion, failure and cancellation. Final copy separates AutoRAG record retrieval from Qwen answer composition. Goal-mode suggestions are editable goal-acceptance controls and persist with kind=goal.

Qwen speech splits long text at sentence boundaries where possible, falling back to Unicode code-point slices of at most 600. Each chunk is synthesized and played to completion before the next request. Cancellation interrupts the active fetch or playback and prevents future chunks. The visible chunk count describes actual segments, not a fabricated progress estimate. Automated checks: `node --test public/tests/ui.test.mjs` (8 passing); browser operation remains excluded.
Mode switches preserve an existing composer draft. Invocation details open by default to make actual server events visible during a long search. Stopping speech explicitly says completed text and conversation history remain intact; stopping answer generation uses a separate incomplete-answer message.

## Seven-stage demo journey — layout plan
The requested extension keeps the existing desktop portrait/chat split and adds a small journey navigator. It is a local demo over an existing index, not a new ingestion product.

1. **Choose sources.** The conversation workspace initially shows source checkboxes for Slack, Notion, Daylines, WorkFlowy, Gmail, Google Calendar and Kakao. A short visible “기존 인덱스 연결 데모” label accompanies the primary “선택한 기록으로 시작” action. Source availability, counts and connection success must come from the scenario contract; unchecked sources must not be represented as selected.
2. **Prepare the existing index.** Replace the chooser with a compact connection step list and progress display explicitly labeled demo. It demonstrates preparation of already indexed records and must never say new records were collected. Actual API failure offers retry and source selection; simulated demonstration progress is visually and textually separate from actual request status.
3. **Meet the year.** Restore the large portrait left/chat right workspace, with year review selected and current year shown. A short overview answer and a horizontal or wrapped row of topic controls live inside the conversation scroller, leaving the composer fixed and reachable.
4. **Explore memories.** Family/life, people met, events and life-graph entries are content-bearing chat cards. A card opens its supplied evidence and sends a clearly labeled follow-up question to the real Agent endpoint; Qwen reads the resulting answer using the existing cancellable speech queue. The graph must use supplied data and accessible textual points; no invented personal scores or events.
5. **Draft thanks.** A person-related response offers an editable gratitude draft. “초안 확인” reviews it locally; “복사” is the only outward handoff. No send button, email API or delivery claim. Draft text and recipient remain visible for checking.
6. **Choose next year's goals.** Editable suggestions use the existing goal acceptance/save mechanism. Accepted goals remain user-owned choices; no automatic acceptance and no diagnosis.
7. **Name the life I want.** Reflect on values and a chosen direction using the keywords/conversation endpoint semantics defined by the scenario contract. The user edits and accepts their own wording; the closing view shows chosen direction and goals together.

### Implementation boundaries and handoff
`public/` remains the UI owner's scope. The leader owns docs/SCENARIO.md and server integration; the recap worker owns response generation; voice-input/video workers must expose modules or communicate proposed DOM hooks before editing app.js/index.html/styles.css. The current safe step is layout planning. Endpoint payloads, recap card schemas, source semantics and invocation triggers will bind to docs/SCENARIO.md when available, rather than being guessed.

### Verification plan
Preserve the existing 9 UI tests. Add checks for source selection payloads, honest demo labeling, default review state, card-to-question routing, draft-only gratitude, user acceptance and journey state transitions as the contract is implemented. Continue code-only verification; browser interaction remains prohibited.

## Implemented scenario API integration
Source availability now comes from GET /api/sources; unavailable sources are disabled and labeled. POST /api/connect validates the selected existing sources before entry. Preparation stages represent local setup, never newly imported data or strict source-scoped retrieval. A failed connection stays on the chooser with a retry path.

The default workspace is annual review. Topic actions load GET /api/recap and keep its dated curated cards inside the chat while submitting recapSection through the real /api/chat path. Cards expose evidence, paginated records, accessible textual life-graph scores, and follow-up actions. Graph scores retain the server's subjective-interpretation disclaimer. People cards offer email/Kakao as draft formatting only. POST /api/thanks produces an editable draft with local preview and copy, never a send action.

Voice input uses MediaRecorder with a supported MIME type, stops at two minutes or 6 MiB, releases microphone tracks, posts raw audio to /api/transcribe, and appends recognized text for review without auto-submitting. Cancellation stops recording/transcription. An unsupported recording environment offers text input. The portrait remains static; the unrelated prerecorded-video path is not used. New paid-video actions await an explicit endpoint contract.

Verification: 11 UI tests pass, JavaScript syntax checks pass, and all app.js static DOM references resolve to unique HTML IDs. A parallel HTML rewrite was reconciled with the contract and existing visual shell. Read-only HTTP probes at verification time returned 404 for the newly added sources/recap endpoints on port 8870; the server owner was notified to reload the running server. Browser, native microphone and actual speech playback were not operated.
Native speech input prefers `window.webkit.messageHandlers.dictation` (start/finish/cancel). Only completed `myselves-dictation` events append text for user review; cancellation ignores late results and preserves existing input. MediaRecorder remains the browser fallback. A mocked native-bridge behavioral test verifies command order, transcript append and ignored post-cancel completion (12 UI tests passing).

## Answer-specific avatar video
Completed answers offer an explicit paid-video action with up-front maximum $2, maximum 35-second audio and multi-minute processing copy. A stable random turn ID belongs to each answer; the client submits once, never silently retries POST, and polls that ID every five seconds for at most ten minutes. Failures disclose possible continued remote generation. Cancel calls the explicit cancel endpoint and distinguishes confirmed remote cancellation from local-only stopping.

Ready clips require a separate video-view action. The left portrait area shows a native-controls video for precisely that answer, with unrelated overlays hidden. Starting playback stops Qwen audio; starting a new question or audio playback returns to the portrait and stops video. Reset and source navigation also stop playback. Page exit stops polling. No paid generation was performed during verification. Four mocked video-client behavioral tests plus twelve existing UI tests pass (16 total).

## Conversation-only revision (supersedes earlier shell notes)
Removed the portrait headline, emotional introductory copy, four mode tabs and persistent saved-items footer. The working surface is portrait, one conversation, composer and microphone. A small header button opens saved items in a native dialog. Model and year live in settings. Timing, invocation trace, actual model and evidenceMode details default closed. The empty state has one “올해 돌아보기” action. Recap lists initially show three records, with more available explicitly. Follow-ups stay in the conversation and route each request independently; goals and desired-life questions use year=null unless a past-year question explicitly names a year.

Automatic speech no longer disables sending. Typing, sending or starting the microphone interrupts previous speech while preserving completed conversation. Source evidence distinguishes snapshot, agent-cache and agent-live inside the disclosure. Retry directly resends the prior question. The simplification is code-verified (18 tests), not visually inspected.

## Ambient idle video
The latest explicit user request supersedes the previous static-only idle rule. /api/avatar-idle.mp4 plays muted, looped and inline as ambient blinking/breathing; settings explicitly state it is not lip-synchronized. The photo remains beneath it as fallback. Native inline/muted attributes are set. Idle playback pauses when the answer-specific video is shown, the app is hidden, or reduced motion is requested; the two clips cannot overlap. Short spoken acknowledgements and delayed-search responses await the pending-search API contract.

## Nonblocking retrieval and acknowledgements
The client accepts snapshot/cache/live answers or a pending job event. Pending closes the initial request, unlocks input, speaks the short supplied acknowledgement and polls /api/retrieval every three seconds with a hard three-minute deadline. Each pending card has local stop/retry controls; cancellation stops local polling, not an asserted remote cancellation. Only ready answers enter conversation history, ordered by original question sequence rather than completion time.

A separate short-audio channel requests “응, 확인해볼게.” immediately after submitting, without delaying chat. A pending event replaces it with the supplied search acknowledgement. New typing, microphone use, question submission, answer playback, reset and page exit stop acknowledgement audio. Prior pending jobs may update their original cards after a new question, but cannot autoplay or force scrolling. Their errors use plain retry instructions. Main elapsed-time progress remains hidden inside evidence details; ambient idle video continues independently. Four retrieval tests validate interval, deadline, late result cancellation and user-facing error handling; all 22 UI tests pass.

## Reusable video default (latest priority)
The default app no longer imports or attaches the paid answer-video UI. Normal answers use reusable ambient video plus Qwen speech, with no video-generation wait. Idle remains active while TTS plays, subject only to visibility, accessibility and playback fallback. The existing settings disclosure explains the absence of lip synchronization. `prepared` evidence is labeled as source-checked prepared material, explicitly not a live Agent search. The separate paid-video module remains dormant and is not reachable from the conversation. No index.html or server files changed in this revision; 23 UI tests pass.

## Prepared expression variants
Speech may select a prerecorded smile for gratitude/happy recollections or a serious expression for worries, desired-life discussion and goals. The small deterministic rule uses the user's question and answer, with neutral idle as the default. Only /api/avatar-idle.mp4?expression=... is requested; no generation API is used. Clips are created lazily and retained for reuse. The old visible clip remains until the requested clip emits playing, then it pauses; failed variants return to idle. Speech completion or interruption returns to idle. Expression-selection tests bring the code-only UI suite to 24 passing tests.

## Self-management navigation and record notes
The latest user request adds compact event, people, finance and goal buttons beside the wordmark. Events and people open the existing recap data in a closable native dialog; goals reuse saved local choices. Keyboard activation, Escape and focus return use native button/dialog behavior; the header wraps on narrow screens. Finance has no verified balance or connected-account claim: only user-entered whole-won assets, liabilities and as-of date are saved locally, with a derived arithmetic difference and explicit manual-entry label. No old income data is read or inferred.

Records use calm ivory note surfaces, in date/title/body order, including goal notes. Old goals without dates remain labeled 날짜 미기록; newly saved choices record today's local date. Every “이 기록으로 이야기하기” action has been removed from shipping UI; gratitude draft actions remain on people notes. `generationFallback:true` labels the response 원문 표시 and shows the warning rather than suggesting successful generation. Root's error-cause forwarding edit was preserved. All 26 UI tests and syntax checks pass; repository search confirms the removed action text appears only in its regression test.

## PCM streaming voice
Normal answer playback now uses POST /api/tts/stream: NDJSON start (24 kHz pcm16), base64 audio chunks and end/error. WebAudio (including webkitAudioContext) decodes signed little-endian PCM, schedules buffers on one audio timeline and closes/stops resources on completion or abort. The player never retries after partial playback. Only explicit server-unsupported HTTP statuses expose a separate user-triggered whole-audio fallback button.

`speechText` takes precedence over the displayed answer. A generation fallback reads only a short source-display acknowledgement. First audio scheduling selects the prepared talking expression; completion and interruption return to idle. The talking loop is generic mouth movement, not exact lip synchronization. Backend owns male voice selection and concise response generation. Five mocked PCM tests verify signed decoding, continuous scheduling, unsupported fallback classification, partial failure and cancellation; the total frontend suite has 31 passing tests. Browser/native audio output remains unoperated by request.

## ESSEM archive-inspired management views
The requested reference is the existing `web/public` year-review site. Management now uses its restrained green/white archive language within a wide reading dialog: monthly navigation, combined text/month/category filters, month-grouped ivory record notes, and a searchable people grid. The latest header contains only events / people / goals; finance is no longer shown and existing finance storage is untouched. Saved goals retain the established local choices editor while receiving the same note surface treatment.

The life graph is exported for inline conversation rendering, not exposed as a management tab. It keeps 0 centered, pale green above/pale terracotta below, supplied scores clamped to -5…5, and a selectable scene list beside the selected explanation and source disclosure. SVG points support Enter/Space; textual buttons offer the same operation. Unknown dates are marked and use ordering only for horizontal placement. No emotion measurement claim, fabricated scene or new conversation action is introduced. The avatar/conversation stays untouched behind the reading surface. Validation is code-only as requested: filtering/date/graph tests plus syntax and safe textContent rendering; no rendered-screen visual verification claimed.
