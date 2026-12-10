# `myselves` 구현 코드 비판 리뷰 (Antigravity)

- **검토 일시:** 2026-12-10 13:36 KST
- **검토 범위:** `PRODUCT.md`, `docs/CONTRACT.md`, `docs/autorag.md`, `docs/tts.md`, `server/*.mjs`, `public/*`, `tests/*.mjs` (정적 코드 검토 전용 — 브라우저 조작 없음, 소스 수정 없음, 비밀키·개인 원문 미출력)

---

## 1. 즉시 수정해야 할 치명적 런타임 버그 (P0)

### 1.1 `[P0]` 긴 답변에서 `/api/tts` 자동 재생이 `500 SERVER_ERROR`로 터지는 길이 한도 불일치
- **위치:** `server/index.mjs#L32-L35`, `server/tts.mjs#L57-L59`, `server/qwen.mjs#L7`, `public/app.js#L110`
- **현상 및 원인:**
  - `server/index.mjs#L32`는 `b.text.length > 5000`까지 허용하지만, `server/tts.mjs#L57-L58`은 `[...text].length > 600`을 넘으면 즉시 `TTS_INVALID_TEXT` 예외를 던진다.
  - 더욱이 `server/index.mjs#L34-L39`에서 `TTS_INVALID_TEXT`를 `400`으로 변환하지 않고 바깥 `catch`로 넘겨 **`500` (`"요청을 처리하지 못했어요."`)**를 반환한다.
  - `qwen.mjs#L7`은 `max_tokens: 1600`이라 한국어 4~6문장 회고 답변이 600자를 넘는 경우가 흔하며, 기본 설정이 `#voice` 체크 활성화(`public/index.html#L19`, `public/app.js#L110`)이므로 정상 답변 직후 빨간 에러 배너가 뜨게 된다.
- **개선:** 프런트엔드 `speak()`(또는 서버 `/api/tts`)에서 문장 경계 기준 550~600자 단위 분할 재생을 지원하거나 답변 글자 수를 550자 이내로 강제하고, `index.mjs#L34`에서 `TTS_INVALID_TEXT`·`TTS_NOT_CONFIGURED` 등 클라이언트/설정 오류의 상태코드와 메시지를 명확히 전달할 것.

### 1.2 `[P0]` 동적 포트(Desktop Wrapper / 임의 포트 바인딩)에서 Same-Origin `POST`가 `403`으로 차단됨
- **위치:** `server/index.mjs#L18`, `server/index.mjs#L41`, `tests/server.test.mjs#L9-L15`
- **현상 및 원인:**
  - `server/index.mjs#L18`의 Origin 검사가 실제 바인딩된 소켓 포트가 아니라 파일 하단 상수 `port`(`Number(process.env.PORT || 8870)`)만 허용한다.
  - Desktop Wrapper(WKWebView)나 테스트처럼 `PORT` 환경변수 없이 동적 포트로 띄우거나 WebView가 `Origin: null` / 다른 로컬 포트를 보낼 경우 브라우저의 모든 `POST /api/chat`, `POST /api/tts`가 **`403 허용되지 않는 요청입니다.`**로 거부된다. (`tests/server.test.mjs#L15`는 `Origin` 헤더를 생략한 Node `fetch`라서 이 버그를 잡지 못함.)
- **개선:** `const actualPort = server.address()?.port || port;` 기준으로 검사하고, 진행 중인 `desktop/` 래퍼가 전송하는 실제 `Origin` 헤더 형식(`http://127.0.0.1:<actualPort>` vs `null`)과 반드시 맞출 것.

### 1.3 `[P0]` `qwen.env`의 `QWEN_MODEL`이 하드코딩된 4개 ID 밖이면 Agent가 끝난 뒤 `composeReply`에서 실패
- **위치:** `server/qwen.mjs#L1-L3`, `server/index.mjs#L15`, `public/index.html#L19`, `public/app.js#L91`
- **현상 및 원인:**
  - 클라이언트의 기본 모델 값은 `""` → `null`이다. `validateChat`(`server/index.mjs#L15`)은 `b.model`이 `null`이면 검사를 건너뛴 뒤 반환 객체에 `process.env.QWEN_MODEL || 'qwen3.7-plus'`를 넣는다.
  - 만약 `qwen.env`의 `QWEN_MODEL`이 `server/qwen.mjs#L1`의 고정 배열(`qwen3.7-plus`, `qwen3.8-flash`, `qwen3.8-max`, `qwen4-max`)에 없는 실제 Alibaba 제공 모델 ID(예: `qwen-plus`, `qwen-max`, `qwen-turbo` 등)이면, **`runAgent`가 수십 초 동안 성공적으로 돌고 난 직후 `composeReply`(`server/qwen.mjs#L3`)에서 `INVALID_MODEL`로 터진다.**
- **개선:** `process.env.QWEN_MODEL`이 존재하면 `models` 목록에 동적으로 병합하고 `validateChat`에서 최종 결정된 `model` 값을 즉시 검증할 것.

### 1.4 `[P0]` `QWEN_BASE_URL` 누락 시 `TypeError` 크래시 및 서버 기동 후 `qwen.env` 반영 불일치
- **위치:** `server/qwen.mjs#L4-L7`, `server/index.mjs#L11`, `server/index.mjs#L21`, `server/autorag.mjs#L14-L24`
- **현상 및 원인:**
  - `server/qwen.mjs#L4`는 `QWEN_API_KEY`만 확인하고 `L7`에서 `process.env.QWEN_BASE_URL.replace(...)`를 바로 호출해 `QWEN_BASE_URL` 미설정 시 `TypeError`(코드 없음)로 추락한다. `/api/status`(`index.mjs#L21`)도 `QWEN_API_KEY`만 검사해 `qwen.configured: true`로 오보고한다.
  - 또한 `index.mjs#L11`은 프로세스 시작 시 1회만 `.env`를 읽는 반면 `autorag.mjs#L17`은 매 요청 시 파일을 다시 읽는다. 서버 기동 후 설정 파일을 갱신하면 `autorag`만 되고 `qwen`/`tts`는 실패한다.

---

## 2. 근거 정확성 및 심사 요건(AutoRAG Agent 증빙) 결함

### 2.1 `[P0]` Citation 날짜(`date`) 정규식이 월별 문서 제목(`YYYY-MM`)을 놓쳐 과거 11년 근거 날짜가 거의 전부 `null`로 누락됨
- **위치:** `server/autorag.mjs#L56-L60`, `public/app.js#L58`
- **현상 및 원인:**
  - `autorag.mjs#L57`이 `String(r.title || '').match(/(?:19|20)\d{2}[-./]\d{2}[-./]\d{2}/)`로 **`r.title`에서만 `YYYY-MM-DD`를 찾는다.**
  - 그러나 실제 색인된 `2015–2025` historical 문서 106개(`WorkFlowy Daily Note — 2018-12`, `Notion Daily 기록 — 2025-04`)와 `2026` 월간 회고(`26년 3월 · Monthly Review`)의 문서 제목은 `YYYY-MM` 형식이며, 실제 사건 일자(`## 2018-12-19`, `- Date: 2025-04-14`)는 **`excerpt` 본문 또는 섹션 헤더**에 들어 있다.
  - 결과적으로 화면 근거 카드(`public/app.js#L58`)에 날짜가 빈칸으로 렌더링되어 12년 종단 데이터의 핵심 설득력이 크게 떨어진다.
- **개선:** `r.title`에 `YYYY-MM-DD`가 없으면 `excerpt`(내부 `Date: YYYY-MM-DD` 또는 `## YYYY-MM-DD`) → `r.title`/`r.source`의 `YYYY-MM` 순으로 fallback 추출할 것(파일 수정일 `mtime`이 아닌 본문·제목 명시 날짜이므로 안전함).

### 2.2 `[P0]` 타인 메신저 발언 오염 및 `data/notion` 2026 역오염에 대한 코드 레벨 필터 부재
- **위치:** `server/autorag.mjs#L53-L61`, `server/autorag.mjs#L78`
- **현상 및 원인:**
  - `L78` 프롬프트에 *"타인의 말을 사용자의 경험으로 혼동하지 마세요"*라고 적었으나, 사전 검색 실험에서 확인됐듯 전역 검색 시 단체 카톡방·슬랙 공지방의 타인 홍보글과 `mtime=2026-12-08`로 저장된 200KB 통합 파일(`3d5b441b06364eb8a91330922c39e8bc.md`)이 상위 근거 슬롯(`--top-k 5`)을 차지한다.
  - 또한 사용자가 UI에서 `year`(예: `2017`)를 지정해도 프롬프트 문구만 추가될 뿐, 반환된 `citations`에 2026년 문서가 그대로 섞여 나가 UI에서 *"2017년의 나"*가 2026년 문서를 근거로 제시하는 시대착오(Anachronism) 위험이 남아 있다.
- **개선:** `normalizeResult` 단계에서 ① `3d5b441b06364eb8a91330922c39e8bc.md` 단일 통합본이 월별 분할본(`notion-daily-YYYY-MM.md`)과 중복 회수될 때 중복 제거, ② `mode === 'conversation'`에서 특정 과거 `year`가 선택된 경우 본문 명시 연도가 `year`보다 미래인 근거는 경고 표시 또는 필터링할 것.

### 2.3 `[P1]` 이중 LLM 직렬 호출로 인한 긴 무응답 대기 & `--debug` 실제 Agent 도구 트레이스 미노출
- **위치:** `server/autorag.mjs#L85`, `server/autorag.mjs#L92`, `server/autorag.mjs#L107`, `server/index.mjs#L27`, `server/qwen.mjs#L7`
- **현상 및 원인:**
  - `autorag search` 자체가 내부에서 Qwen(`jev sllm` + 질의 분해 + 도구 루프 + 1차 답변 생성)을 여러 번 호출한 뒤 끝나는데, 그 결과를 받아 `composeReply`(`qwen.mjs#L7`)가 또 non-streaming으로 전체 JSON을 생성한다(`{type:'delta'}` 이벤트 미사용). 첫 글자가 뜨기까지 체감 대기 시간이 매우 길고 타임아웃 위험이 높다.
  - 특히 `--debug`로 실행하면서도(`autorag.mjs#L85`) `stdout`이 끝날 때까지 모았다가 마지막 결과만 쓰고(`L107`), 화면 `trace`에는 고정 문자열 2줄만 보낸다(`L81`, `L109`). **데모 영상에서 심사위원에게 "AutoRAG Agent가 실제로 `search`→`read` 도구를 호출했다"는 가산점(+10) 증거를 보여주려면** `--debug`가 출력하는 중간 도구/검색 이벤트를 실시간 `onEvent({type:'trace'})`로 흘려주는 것이 훨씬 유리하다.

### 2.4 `[P1]` 호출 과정(`trace`) 화면 2회 중복 출력 버그
- **위치:** `server/index.mjs#L27`, `server/autorag.mjs#L80`, `public/app.js#L96`, `public/app.js#L103`
- **현상 및 원인:** `autorag.mjs#L80`이 실시간 `onEvent(event)`로 보낸 트레이스를 `public/app.js#L96`이 이미 렌더링한 뒤, 최종 `answer` 이벤트의 `trace: evidence.trace`(`index.mjs#L27`)를 `public/app.js#L103`이 다시 순회하며 추가하여 **동일한 AutoRAG 트레이스가 화면에 두 번씩 중복 표시되고 Qwen 트레이스와 순서도 뒤섞인다.**
- **개선:** `index.mjs#L27`의 최종 `answer` 페이로드에서 이미 스트리밍한 `trace`를 빼거나, `public/app.js#L103`에서 `!traceList.children.length`일 때만 `result.trace`를 렌더링할 것.

---

## 3. 사용자 경험(UX) · 리소스 관리 개선점 (P1~P2)

1. **모드 탭 클릭 시 작성 중인 입력창 내용을 강제로 덮어씀 (`public/app.js#L139`):**
   - 첫 대화 이후(`#welcome.hidden === true`) 사용자가 입력창에 글을 쓰다가 상단 모드 탭을 누르면 `$('#message').value = modes[mode].prompts[0]`이 실행되어 작성 중이던 텍스트가 유실된다. `!$('#message').value.trim()`일 때만 기본 프롬프트를 채워야 한다.
2. **음성 체크박스 해제 시 오해 소지가 큰 중단 경고 노출 및 음성 재생 중 전체 UI 잠금 (`public/app.js#L68`, `L134`):**
   - 답변 텍스트는 이미 완료되어 `history`에 저장됐는데(`L102`), 오디오 재생 중 `#voice` 체크를 끄면 `stop()`(`L134`→`L27`)을 호출해 *"완료되지 않은 답변은 대화 맥락에 포함하지 않아요"*라는 사실과 다른 안내를 띄운다(오디오만 멈출 때는 `clearAudio()` + 상태 복귀만 수행해야 함).
   - 또한 `speak()` 동안 `setBusy(true)`로 입력·모드·연도까지 전부 잠그면 음성을 들으면서 다음 질문을 타이핑하거나 근거를 탐색하는 흐름이 끊긴다.
3. **근거·호출 트레이스의 영상 가시성 및 지인 개인정보 마스킹 (`public/app.js#L56`, `L88`):**
   - `<details>`가 모두 기본 접힘 상태라 3분 데모 영상 촬영 시 AutoRAG Agent 호출 로그와 원문 근거가 화면에 바로 보이지 않는다(최신 응답 1개는 `traceBox.open = true` 또는 근거 요약 배지 기본 노출 권장).
   - `citations.excerpt`에 카톡·일기 속 지인 실명이나 연락처가 그대로 노출될 수 있으므로 데모 촬영용 마스킹 토글(전화번호·이메일 정규식 마스킹 등) 추가를 권장한다.
4. **요청별 임시 설정·메모리 파일 미정리 및 연결 종료 감지 보완 (`server/autorag.mjs#L73-L76`, `server/index.mjs#L25`):**
   - 매 턴 `.data/autorag/config-${id}.json`을 생성만 하고 `finally`에서 `unlink`하지 않아 파일이 계속 누적된다(`config-${id}.json`은 `finally`에서 즉시 삭제 권장).
   - `index.mjs#L25, L33`의 `res.on('close', ...)`는 정상 `res.end()` 직후에도 발화하므로 `if (!res.writableEnded) controller.abort()` 조건을 붙여 정상 종료와 클라이언트 중단을 구분하는 편이 안전하다.
