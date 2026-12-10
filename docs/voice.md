# 녹음 입력과 답변 아바타

두 경로는 구분된다. 녹음을 끝낸 후 Qwen ASR로 텍스트를 얻고, 기존 대화 서버로 새 답변을 만든다. Qwen TTS로 만든 **그 답변의 동일 오디오**를 재생한다. 사용자가 별도 영상 버튼을 누른 경우에만 그 오디오로 Sume MP4를 만든다. 파일 생성 대기 동안 실시간 얼굴 대화가 진행된다고 표시하지 않는다.

## 음성 인식 서버 계약

```js
import {transcribe, getVoiceStatus, MAX_VOICE_BYTES} from './voice.mjs';
const result = await transcribe({audio: rawBuffer, contentType: requestContentType, signal});
// {text, provider:'qwen', model:'qwen3-asr-flash', realtime:false}
```

`audio`는 Buffer, Uint8Array 또는 Blob이다. Blob이면 MIME 생략 시 blob.type을 사용한다. HTTP 라우트는 **raw body**를 최대6MiB로 제한하고 Content-Type을 전달한다. JSON/base64로 받은 문자열을 audio에 넣지 않는다. 모듈 내부에서 native ASR Data URI로 인코딩한다.

지원 MIME: audio/wav, audio/mpeg, audio/webm, audio/ogg, audio/flac, audio/aac. `;codecs=opus` 같은 파라미터는 제거하며 audio/x-wav는 audio/wav로 정규화한다. audio/mp4는 현재 계약에 없다. 브라우저는 MediaRecorder.isTypeSupported로 지원되는 녹음 형식을 선택하고, 녹음이 종료된 뒤 완전한 Blob을 전달한다. UI의 마이크 권한·녹음·Stop 관리는 UI/루트 담당이다. 현재 모듈은 마이크에 직접 접근하지 않는다.

`getVoiceStatus()`는 configured, provider, model, realtime:false, maxBytes, contentTypes를 반환한다. configured는 키/endpoint 설정 검사이며 공급자 가용성 보장이 아니다. 기존 `QWEN_API_KEY`와 `QWEN_BASE_URL`을 사용하며 설정된 Alibaba origin을 보존한다. 필요하면 `QWEN_ASR_URL`로 native HTTPS endpoint를 명시할 수 있다. 대화 모델 `QWEN_MODEL`은 음성 모델을 바꾸지 않는다.

입력은 1byte~6MiB, 요청 제한60초, 언어ko. 실패·무음·불완전 응답은 텍스트를 만들어내지 않고 오류를 반환한다. 자동 재시도 없음. caller signal을 요청에 전달하고 취소 후 늦은 텍스트도 반환하지 않는다. 코드: VOICE_NOT_CONFIGURED, VOICE_UNSUPPORTED_TYPE, VOICE_INVALID_AUDIO, VOICE_PROVIDER_ERROR, VOICE_INVALID_RESPONSE, VOICE_NO_SPEECH, VOICE_ABORTED, VOICE_TIMEOUT, VOICE_NETWORK_ERROR. 원문 공급자 오류/비밀URL/키/오디오를 로그에 출력하지 않는다. 모듈 자체 파일 저장 없음.

## 답변 영상 서버 계약

```js
import {generateAvatarVideo, getAvatarVideo, cancelAvatarVideo} from './avatar-video.mjs';
const job = await generateAvatarVideo({
  turnId, audio: sameQwenTtsBuffer, contentType:'audio/wav',
  userRequested:true, maxUsd:2, signal,
});
const state = await getAvatarVideo({turnId, signal});
// 완료일 때만 state.videoUrl 반환
const canceled = await cancelAvatarVideo({turnId, signal});
```

`generateAvatarVideo`는 접수 결과만 반환한다. 내부 폴링/자동 모든 턴 영상 생성 없음. UI의 명시적인 해당 턴 버튼에서만 호출한다. 서버는 실제 완료한 답변 턴과 TTS Buffer를 묶어 보관하고 영상 요청에 재사용해야 한다. 텍스트를 다시 합성해 다른 음성을 만들거나, 브라우저가 보낸 임의 MP4를 현재 답변으로 대체하지 않는다. 현재 TTS는 별도 모듈로 유지한다.

입력은 PCM WAV(최대24MiB, 실제2~35초), maxUsd는 최대2. WAV의 물리적 data 바이트와 byteRate로 길이를 측정한다. durationSeconds는 전달해도 무시하며 생략 가능하다. caller duration으로 비용을 낮출 수 없다. Qwen의 스트리밍형 RIFF/data 길이 헤더는 실제 파일 길이로 정규화하되 PCM 샘플과 호출자의 원본 Buffer는 바꾸지 않는다.

모든 결과는 provider:'sume', model:'kling-avatar-2.0', realtime:false, turnId, jobId, status, estimatedUsd를 포함한다. 상태 조회는 cancelable/resultReady를 추가하고 COMPLETED + result_ready일 때만 videoUrl을 포함한다. 실패한 영상은 재생 준비로 표시하지 않는다. 라우트는 이 URL을 JSON으로 반환하거나 서버에서 MP4를 중계할 수 있으며, 비밀 키나 영수증을 반환하면 안 된다.

설정:

- SUME_API_KEY: 기존 외부 비밀 설정을 서버가 환경변수로 로드.
- AVATAR_PHOTO_RECEIPT: 이미 업로드된 본인 사진의 외부 JSON 영수증 절대 경로. 모듈은 `.data.public_url`을 읽어 재사용하고 사진 재업로드 안 함.
- AVATAR_STATE_DIR: Git 제외된 영수증 디렉터리의 절대 경로 권장. 기본 `.data/avatar`는 프로세스 cwd 기준.

`turnId`는 영문/숫자/밑줄/하이픈1~100자. 턴 영수증과 파일 배타 생성, 동일 오디오 hash 및 멱등 키로 중복 제출을 막는다. 같은 턴에 다른 오디오는 충돌 오류. 접수 응답 유실 시 새 키로 반복 제출하지 않고 기존 영수증으로 운영자가 조정해야 한다. 업로드/생성 POST 자동 재시도 없음.

signal 취소는 로컬 네트워크 중단이다. 이미 접수된 원격 생성/과금 중단을 보장하지 않는다. cancelAvatarVideo는 공급자가 cancelable이라고 보고할 때만 취소 요청하며, 처리 시작/종료 후에는 remoteCanceled:false와 설명을 반환한다. 이미 취소된 signal로 원격취소 요청까지 보내지 말고 별도 살아 있는 signal을 사용한다. 새 턴 시작/Stop 시 기존 오디오/비디오 재생도 별도로 중단해야 한다.

## 공식 지원과 구현 범위

- [Qwen-ASR HTTP API](https://www.alibabacloud.com/help/en/model-studio/qwen-asr-api-reference): native 경로 `/api/v1/services/aigc/multimodal-generation/generation`, qwen3-asr-flash, input.messages의 audio Data URI, parameters.asr_options를 사용. 한국어 및 녹음 인식 지원 확인.
- [Qwen ASR Realtime 연결](https://www.alibabacloud.com/help/en/model-studio/qwen-asr-realtime-interaction-process): 별도 인증 WebSocket과 오디오 버퍼 이벤트, VAD/manual 경계 프로토콜이다. 이번 녹음완료 HTTP 인식과 다르며 **realtime WebSocket은 구현·계정 실호출 검증하지 않았다**.
- [실시간 인식 입력 조건](https://help.aliyun.com/en/model-studio/real-time-speech-recognition-user-guide): qwen3-asr-flash-realtime는 mono PCM/Opus 8/16kHz 입력이다. 브라우저 WebM Blob을 그대로 해당 실시간 프로토콜에 넣는 구현은 아님.
- [Sume OpenAPI](https://api.sume.com/reference/json): 업로드→비동기 영상 job→상태/결과/가능 시 취소. 실시간 얼굴 스트림이 아니다.

## 검증 기록

- 기존 Qwen 생성 3.44초 WAV를 재사용한 ASR 실제 호출 성공: `안녕하세요 오늘은 어떤 이야기를 나눠볼까요.` 반환, 관측9.569초. 마이크 사용자 녹음이나 모든 브라우저 포맷까지 검증했다고 주장하지 않는다.
- ASR 단위테스트6개: Blob/파라미터 MIME, native 요청, 크기/설정/형식 거절, 무음/불완전 결과, 실패 비재시도/오류 비노출, 취소, 제한시간.
- 아바타 실검증의 첫 두 요청은 입력 오류로 FAILED, 최종 captured0/refund 확인. WAV 헤더 수정만으로는 해결되지 않았고, 명시적인 자연스러운 동작 prompt를 추가한 요청이 접수됐다. Sume catalog가 prompt optional로 설명해도 관측된 route에서 이 값이 필요했으므로 모듈이 기본 prompt를 항상 보낸다.
- 생성 샘플은 기존 TTS 오디오를 재사용해 새 음성 과금 없음. 성공 접수1개 견적$0.224, 최대$2 제한. 실제 영상 완료·검사 결과는 아래 추가 기록한다.

- 브라우저 형식 최소 확인: 같은 기존 음성을 WebM/Opus로 변환한 14694-byte 파일도 실제ASR 성공, 같은 한국어 문장 반환, 관측1.526초. 실제 마이크/권한 UI 검증은 루트 담당이다.

### 최종 실제 아바타 결과

- `.data/avatar/qwen-avatar-sample.mp4`: **3.467007초**, **816×1104**, H.264 영상 + AAC 오디오, **2864396bytes**. ffprobe 및 ffmpeg 전체 디코딩 통과.
- 입력 Qwen PCM **3.44초**는 바꾸지 않고 RIFF/data 길이 필드만 정상화했다. `sample-verification.json`에 PCM SHA256과 정규화 범위를 기록했다.
- 마지막 요청 COMPLETED, 정산 final/captured **23 US cents($0.23)**. 견적$0.224와 표시 반올림 차이가 있다. 이전 실패2건 최종captured0/refund 확인. 총 유료 성공샘플1개, 순과금$0.23로 $2 이내.
- 0/1/2초 프레임에서 원본 얼굴 유지와 입 모양 변화 확인. 음성과 입의 정밀한 동기화/발음에 대한 사람 수준의 품질검증까지 완료했다고 주장하지 않음.
- 아바타 테스트8개+ASR테스트6개 **총14/14 통과**, 두 새 모듈 node --check 통과. `.data/` 영수증·결과음성·영상은 Git 제외. 소유 코드/테스트/문서 외 기존 TTS·UI·서버 라우트는 수정하지 않았다.

실행 순서는 녹음종료→ASR→대화응답→TTS→동일오디오재생이며, 추가 영상 버튼은 별도 비동기 생성이다. 실제 마이크 권한/UI/라우트 통합은 루트 담당으로 남아 있다.
