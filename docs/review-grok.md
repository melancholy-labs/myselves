# myselves 구현 비판 리뷰 (Grok)

2026-12-10. 코드·문서만 검증. 브라우저 조작 없음. 소스 수정 없음. 키·개인정보 미출력.
범위: `PRODUCT.md`, `docs/CONTRACT.md`, `public/`, `server/`. (`docs/autorag.md`, `DESIGN.md`는 교차확인.)

상태 전제: 연결 검증 중(autorag.md: E2E Agent 성공 미입증). 아래는 **현재 코드가 주장/유도하는 것**과 **실제 동작 계약**의 간극이다.

---

## 1. 실제 버그·계약 위반 가능성

### 1.1 사용자에게 보이는 답은 Agent 답이 아님 (이중 생성)
- `server/index.mjs` 27–28: `runAgent` 후 반드시 `composeReply`(Qwen chat)로 **새 answer**를 emit.
- `server/autorag.mjs` 49–60: Agent CLI 결과의 `answer`를 normalize해 반환하지만, UI에 실리는 최종 문구는 Qwen JSON `answer`(`server/qwen.mjs` 2–14).
- **영향:** 인용과 다른 서사/날짜 해석이 생길 수 있음. 지연·과금이 Agent+Qwen 두 번. 해커톤 영상에서 “Agent가 말했다”고 하면 **근거 없는 주장**.
- **권고:** 답=Agent `answer`를 기본으로 두거나, Qwen은 말투 정리만 하고 **인용 밖 사실 추가 금지**를 스키마/검증으로 강제. Trace에 `agent.answer` vs `qwen.answer` 구분.

### 1.2 CONTRACT의 `type:delta`를 서버가 보내지 않음
- `docs/CONTRACT.md` 5: NDJSON에 `{type:delta,text}` 명시.
- `server/index.mjs` 27–28: `trace` → (블로킹 Agent) → (블로킹 Qwen) → `answer`만. **delta emit 없음.**
- `public/app.js` 97: 클라이언트는 delta를 처리하지만 실사용 경로가 비어 있음.
- **영향:** “입력 즉시 동적 답변” UX는 **전체 파이프 종료 전 스피너 문구뿐**. 180s 타임아웃(`index.mjs` 25) 체감과 충돌.

### 1.3 `/api/status`의 `agent.available`이 과대 표시
- `server/autorag.mjs` 26–32: CLI 파일 존재 + `QWEN_API_KEY`/`QWEN_BASE_URL`만으로 `available: true`, 메시지 `'AutoRAG Agent · 기존 로컬 인덱스 설정됨'`.
- `docs/autorag.md` 11: availability는 **라이브 연결을 증명하지 않음**이라고 스스로 적음.
- `public/app.js` 126–127: UI는 `기록 검색 연결됨`으로 번역.
- **영향:** 키만 있고 TCP/인증/인덱스가 깨져도 “연결됨”. 데모 전 오판.

### 1.4 연도 필터가 soft prompt뿐
- `server/autorag.mjs` 78: `year`를 질의 문장에만 삽입. 인덱스/스코프 강제 없음.
- autorag.md 19도 “해마다 보장하지 않음” 인정.
- UI(`public/index.html` 21, `app.js` 85–91)는 연도를 필수 입력처럼 취급.
- **영향:** 2026 선택해도 다른 해·광고성 메신저 hit가 섞일 수 있음(이전 Twin Lite 실험과 동일 계열 위험).

### 1.5 goals 모드 UX와 저장 의미 불일치
- 모드 `goals`(`app.js` 8, `index.html` 20)인데 서버 키워드 배열은 `renderKeywords`로 **‘키워드 수락’**만 (`app.js` 60–63, `save('keyword',…)`).
- 목표 저장은 하단 수동 폼(`app.js` 140)뿐.
- **영향:** “목표 모드”에서 제안 수락이 목표 컬렉션으로 안 들어가 해커톤 스토리(목표 수락→실행)가 끊김.

### 1.6 CORS allowlist와 listen 포트 불일치 여지
- `server/index.mjs` 19: Origin을 ``http://127.0.0.1:${port}``와 비교. `port`는 41행 `PORT||8870`.
- 테스트(`tests/server.test.mjs` 9)는 `listen(0)`으로 **임의 포트**. 정상 로컬 origin이 8870이 아니면 같은 체크에 걸릴 수 있음(현재 테스트는 evil Origin만 검증).
- **권고:** `server.address().port` 기준 또는 Origin 생략 시 허용 명확화.

### 1.7 TTS 길이 vs 답변 길이
- `server/qwen.mjs` 5: 답변 “3–6문장, 500자 이내”(현재 파일).
- `server/tts.mjs` 57–58: 합성 텍스트 **600자** 상한.
- 클라이언트가 전체 `result.answer`를 TTS에 넣음(`app.js` 108–110). Qwen이 500자 힌트를 어기면 TTS 400.
- JSON URL 분기(`app.js` 73)는 현재 서버가 항상 바이너리 오디오(`index.mjs` 34)라 **죽은 방어 코드**.

### 1.8 기타 견고성
- `autorag.mjs` 99: `findLast` — `engines.node >=22`와 맞음(`package.json`). OK.
- `stream.js` 7: NDJSON 한 줄 `JSON.parse` 실패 시 전체 스트림 throw — 서버가 깨진 줄 내보내면 사용자 메시지가 기술적으로 거칠 수 있음.
- 인용 `date`는 title 정규식만(`autorag.mjs` 58). 본문 날짜와 불일치 가능 → “날짜 혼동” 데모 리스크.

---

## 2. 사용 흐름 비판

| 단계 | 코드상 흐름 | 문제 |
|---|---|---|
| 입장 | 초상화 `/api/avatar` + 모드 4개 | 기본 연도 2026 + “과거의 나”는 스토리 충돌 가능 |
| 질문 | NDJSON chat | Agent 완료 전 본문은 placeholder뿐(`app.js` 88) |
| 답 | Qwen 재작성 + citations | Agent 원문 답 비표시 |
| 근거 | collapsible evidence | source가 basename/`safeSource` http만 — 로컬 파일은 링크 없음(의도적일 수 있음) |
| 음성 | 체크 시 자동 TTS | 자동재생 차단 시 안내 있음(`app.js` 80) — 좋음. 말하는 중 busy로 입력 잠금 |
| 키워드/목표 | 수락→localStorage | goals 모드 약함(위 1.5) |
| 중단 | abort + history 미포함 | `app.js` 27–28, 102 조건 — CONTRACT와 대체로 일치 |

**해커톤 데모 흐름과의 간극:** PRODUCT/대화에서 약속한 연말회고·키워드·목표는 UI 모드로만 존재하고, **도메인 특화 플랜(영어/인맥 등)이나 Working Twin은 코드에 없음.** 지금은 범용 페르소나 챗 + 저장 슬롯.

---

## 3. 근거 없는 / 과한 주장 (문서·UI 카피)

| 주장·인상 | 위치 | 판정 |
|---|---|---|
| “Real AutoRAG Agent retrieval and Qwen voice” | `PRODUCT.md` 7 | **의도**는 맞음. 런타임 E2E는 autorag.md상 **미검증** — 제출 전 성공 trace 필수 |
| UI “기록 검색 연결됨” | `app.js` 126 | 설정 존재 ≠ 검색 성공 (1.3) |
| Trace “AutoRAG Agent가 과거 기록을 확인하고 있어요” | `index.mjs` 27 | 호출 **시작** 고지로는 OK. 성공 전에 완료처럼 읽히지 않게 |
| “실제 응답 모델 · …” | `app.js` 106–107 | Qwen `composeReply`의 model — **Agent 내부 모델과 동일 보장 아님**(별도 config 복사지만 답은 두 번째 호출) |
| 파형/speaking 클래스 | `app.js` 54, CSS | DESIGN.md대로 립싱크 주장 없음 — OK. batch 아바타 영상 없음 — Twin 리뷰와 정합 |
| keywords를 객관적 자아 진단으로 오해 | PRODUCT/CONTRACT는 금지 | UI disclaimer(`index.html` 26) 있음 — OK. goals 카피가 약하면 다시 진단처럼 보임 |

---

## 4. 해커톤 데모 개선 (코드 기준, 우선순위)

### P0
1. **Agent 실호출 E2E 성공**을 영상·trace에 고정. status `available`과 분리된 “마지막 성공 시각/에러코드” 표시.
2. **첫 토큰/중간 피드백:** CONTRACT delta를 지키거나, Agent 단계별 trace만으로도 “검색 중→생성 중”을 초 단위로 갱신. 빈 화면 60–180초 금지.
3. **답변↔근거의 단일 진실:** Agent answer를 주 답으로 쓰거나 Qwen이 citation id만 참조하도록 제한.
4. **일기/노션 스코프 또는 광고·메신저 제외**를 Agent 질의/config에 명시(연도 soft prompt만으로 부족 — Twin q6/q8 교훈).
5. goals 모드: 제안 수락 시 `save('goal', …)` 또는 목표 전용 카드.

### P1
6. 기본 연도: “과거의 나”는 빈 값/최근 활동 연도, 회고 모드만 2026 기본.
7. TTS 실패해도 텍스트 완료를 성공 시연으로 분리(음성은 가산·연출).
8. 데스크톱 래퍼(`DESIGN.md` 25)와 web `PRODUCT.md` platform web — 제출 README에 **실행 진입점 하나**로 통일.

### P2 / 빼기
9. 대화 턴마다 외부 batch 얼굴 영상 생성 — 현재 코드에 없음(유지). 정적 초상+Qwen 음성이 정직한 중간 상태.
10. 인맥 CRM·영어 커리큘럼 풀앱 — 모드 카피/프롬프트 한 줄로만 암시 가능, 새 서브시스템 비권장.

---

## 5. 잘 된 점 (균형)

- Lite 폴백 없이 Agent CLI `search` 강제(`autorag.mjs` 85, CONTRACT).
- 실패 시 가짜 성공 금지, diagnostic 코드 매핑(98–102).
- 클라이언트에 키 없음; env는 홈 config / 서버만(`index.mjs` 11, PRODUCT 22).
- 중단 시 미완료 답을 history에 안 넣음(`app.js` 102).
- 인용 DOM `textContent` 위주 — XSS면 상대적 안전.
- Avatar는 외부 private JPEG 경로만 서빙(`index.mjs` 37).

---

## 6. 한 줄

**골격(초상+모드+Agent 어댑터+Qwen TTS)은 해커톤 스토리에 맞지만, ‘연결됨’ 카피·delta 미구현·Agent답 폐기 후 Qwen 재작성·연도 soft filter·goals 저장 단절이 데모 신뢰와 필수 Agent 서사를 약화한다.**
연결 검증이 끝나기 전에는 시연 스크립트를 **실패/재시도 포함**으로 짜고, 성공 전에는 “완료된 Twin”으로 포장하지 말 것.
