# Qwen 음성 합성

`server/tts.mjs`는 새로 작성한 Node 내장 API 전용 모듈이다. 기존 프로젝트 구현을 복사하거나 새 의존성을 추가하지 않았다. 실제 사용 제공자는 **Qwen**, 음성 모델은 **qwen3-tts-flash**, 기본 음성은 **Ethan(남성)**, 언어는 **Korean**이다. 대화 모델 설정 `QWEN_MODEL`과 분리했다. Sume로 자동 전환하거나 브라우저 음성을 Qwen처럼 표시하지 않는다.

## 서버 연결

```js
import {synthesize, getTtsStatus} from './tts.mjs';
const result = await synthesize({text: answer, signal});
res.setHeader('Content-Type', result.contentType);
res.setHeader('X-Voice-Provider', result.provider);
res.end(result.audio);
```

반환값: `{audio: Buffer, contentType: 'audio/wav' | 'audio/mpeg', provider: 'qwen'}`. 실제 확인된 형식은 WAV이다. MP3로 라벨만 바꾸지 말고 반환 MIME 그대로 전송한다. URL이나 키는 프런트엔드에 보내지 않는다.

`getTtsStatus()`는 `{configured, provider:'qwen', model:'qwen3-tts-flash', voice?, streaming:true}`를 반환한다. `configured`는 로컬 설정 유효성으로, 공급자 실시간 가용성이나 성공한 합성을 뜻하지 않는다. `qwen.ttsConfigured`에는 configured 값을 매핑할 수 있다. 실제 완료 응답의 `provider`로 제공자를 표시한다.

서버 시작 시 외부 비밀 설정을 process.env로 로드한다. 모듈은 비밀 파일을 직접 읽지 않는다.

- `QWEN_API_KEY`: 필수. 코드/로그/Git/브라우저에 노출하지 않음.
- `QWEN_BASE_URL`: 설정된 Alibaba 리전 origin을 유지하며 native TTS 경로로 전환한다. 중첩 리전 도메인도 유지한다.
- `QWEN_TTS_URL`: native HTTPS endpoint를 명시할 때만 사용. 임의 OpenAI-compatible proxy에서는 native 경로를 추정하지 않는다.
- `QWEN_TTS_VOICE`: 선택, 기본 Ethan(남성). 사용 가능한 preset이어야 한다. 음성복제 없음.

## 동작과 제한

`synthesize()`는 기존 호환용 답변 텍스트 전체→합성 완료→파일 다운로드→Buffer 반환 경로다. `synthesizeStream()`은 동일한 전체 텍스트를 한 번 제출하고, 합성 중 도착하는 SSE 오디오를 즉시 순수 PCM으로 반환한다. 텍스트 델타 입력이나 WebSocket 양방향 realtime API는 아니다. 얼굴 립싱크 기능도 아니다. 사전 생성 표정 영상과 음성을 함께 사용하는 경우 립싱크라고 표시하지 않는다.

```js
import {synthesizeStream} from './tts.mjs';
for await (const chunk of synthesizeStream({text: answer, signal})) {
  // chunk.audio: Buffer, WAV 헤더 없는 signed PCM16 little-endian
  // sampleRate: 24000, channels: 1, format: 'pcm16'
  // provider: 'qwen', model: 'qwen3-tts-flash', voice: 'Ethan'
  // HTTP framing과 연속 재생은 호출자가 담당한다.
}
```

`server/tts-stream.mjs`는 `X-DashScope-SSE: enable`로 요청하고 `output.audio.data`를 디코딩한다. 실제 공급자의 첫 청크에 있는 WAV 헤더를 제거하며, 문서상 raw PCM도 받는다. 청크 경계가 헤더·UTF-8·PCM 샘플 중간을 가로질러도 처리한다. 출력은 항상 완전한 16-bit 샘플 단위다. 최종 URL은 다운로드하지 않는다.

브라우저는 청크별 WAV 재생 대신 한 AudioContext의 시간축에 PCM을 연속 예약해야 한다. 부분 실패는 오류로 전달하고 성공 캐시에 넣지 않는다. 자동 재합성·다른 제공자 fallback은 없다. 호출자 abort와 iterator break 모두 upstream 소비를 중단한다. HTTP 연결과 UI 재생 큐는 통합 서버/UI 소유 범위다.

입력은 빈 문자열을 제외한 최대600 Unicode code points. 길면 `TTS_INVALID_TEXT`로 거절하며 임의 잘라 읽지 않는다. 긴 답변 분절·연속 재생은 호출자 별도 구현 범위다. 기본 전체 제한90초, 최대24MiB 다운로드. 메모리만 사용하고 모듈 자체는 디스크에 쓰지 않는다. 오디오 magic 검사로 HTML/JSON/빈 파일의 성공 처리를 방지한다.

호출자 signal을 생성 요청과 다운로드 양쪽에 전달한다. 취소는 `AbortError`/`TTS_ABORTED`, 시간 초과는 `TTS_TIMEOUT`. 서버는 클라이언트 연결 중단 시 같은 signal을 abort해야 한다. 이미 제공자에 제출된 과금/합성이 원격 취소된다고 보장하지 않는다. 생성 요청 자동 재시도 없음.

오류 코드: `TTS_NOT_CONFIGURED`, `TTS_INVALID_TEXT`, `TTS_PROVIDER_ERROR`, `TTS_INVALID_RESPONSE`, `TTS_AUDIO_DOWNLOAD_FAILED`, `TTS_AUDIO_TOO_LARGE`, `TTS_INVALID_AUDIO`, `TTS_NETWORK_ERROR`, `TTS_TIMEOUT`, `TTS_ABORTED`, `TTS_STREAM_TOO_LARGE`, `TTS_STREAM_INCOMPLETE`. 공급자 원문 오류·설정 URL·키를 오류 메시지에 포함하지 않는다. 다운로드에는 인증 헤더를 보내지 않으며 반환된 Alibaba HTTPS 미디어만 허용한다.

## 공식 계약 확인

[Alibaba Cloud Qwen-TTS HTTP API](https://www.alibabacloud.com/help/en/model-studio/qwen-tts-api)를 2026-12-10 확인했다. native POST 경로는 `/api/v1/services/aigc/multimodal-generation/generation`, body는 `{model, input:{text,voice,language_type}}`. 한국어 language_type과 비스트리밍 응답의 `output.audio.url` 다운로드 계약을 사용한다. API 문서상 HTTP 미디어 링크가 반환될 수 있어 같은 주소의 HTTPS로 다운로드한다. 저장 URL은 사용자에게 노출하거나 기록하지 않는다.

[공식 음성 목록](https://www.alibabacloud.com/help/en/model-studio/qwen-tts-voice-list)에서 Ethan은 남성이고 한국어를 지원한다. HTTP API 문서의 SSE 계약은 중간 Base64 오디오와 마지막 `finish_reason: stop` 응답이며, PCM 형식은 24 kHz·mono·16-bit다.

## 스트리밍 검증 (2026-12-10)

- Ethan 한국어 실제 SSE HTTP200: 첫 오디오 1.349초, 11개 오디오 청크, 완료 2.391초. 첫 청크 WAV 헤더 확인 후 제거 대상임을 검증했다. 오디오 길이 3.52초.
- 통합 담당자의 실제 `POST /api/tts/stream` 검증: 첫 PCM 1.284초, 14청크, 완료 1.828초, 총203520 PCM bytes. 재요청 캐시 6.6ms, 같은 바이트 수. 이는 관측값이며 지연 보장이 아니다.
- `node --test tests/tts*.test.mjs`: 17/17 통과(통합 담당자 캐시 테스트 포함). SSE 분할, WAV 제거, raw PCM, 음성 override, 중간 실패 비재시도, 불완전 종료, 잘못된 형식, 취소, timeout을 검증한다.
- 실제 음성/진단 자료는 Git 제외 `.data/tts-check/`에만 저장한다. 통합 서버 검증을 재사용해 추가 유료 probe는 하지 않았다. 브라우저에서 들리는 끊김 개선 정도는 UI 재생 검증 범위다.

## 이전 비스트리밍 검증 (Cherry)

- 짧은 한국어 문장으로 실제 native API HTTP200 확인. 첫 요청 응답 약2.263초(다운로드 제외), 165164-byte WAV.
- ffprobe: 3.44초, pcm_s16le, 24000Hz, mono. 이는 한 번의 관측값이며 일반적인 지연 보장이 아니다.
- 실제 합성 검사용 음성은 Git 제외 `.data/tts-check/` 안에만 저장. 키/비밀 endpoint/반환 미디어 URL은 저장하지 않음.
- 테스트: `node --test tests/tts.test.mjs`. 요청 계약, 리전 유지, 인증 비전파, 입력/설정 오류, 공급자 오류, 실패 비재시도, 불신 URL, 잘못된/과대 오디오, 취소, 시간 제한 포함.

- 최종 모듈 실제 호출도 성공: 합성 HTTP200 약1.002초 + 오디오 다운로드 HTTP200 약1.205초, WAV49964bytes 반환. 짧은 확인 문장 1.04초 오디오를 ffprobe/전체 디코딩으로 검증했다.
- 검증 중 한 차례 TTS_NETWORK_ERROR를 관측했다. 이후 최소 진단 호출은 성공했으며 자동 재생성/무음 대체는 넣지 않았다. 네트워크 안정성이나 모든 문장의 지연/발음 품질을 보장하지 않는다.
- 최종 단위테스트 8/8, node --check 통과. 산출3파일에 실제 API 키/비밀 base URL이 없고, 실제 음성은 git check-ignore로 제외됨을 확인했다.
