/** Recorded-utterance ASR. This is not a live microphone/WebSocket session. */
export const MAX_VOICE_BYTES = 6 * 1024 * 1024;
const ASR_MODEL = 'qwen3-asr-flash';
const MIME = new Set(['audio/wav', 'audio/mpeg', 'audio/webm', 'audio/ogg', 'audio/flac', 'audio/aac']);
const error = (code, message) => Object.assign(new Error(message), {code});

export function createVoiceClient({env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 60000} = {}) {
  function endpoint() {
    try {
      if (!env.QWEN_API_KEY) throw Error();
      const base = new URL(env.QWEN_ASR_URL || env.QWEN_BASE_URL);
      if (base.protocol !== 'https:' || base.username || base.password) throw Error();
      if (!env.QWEN_ASR_URL && !base.hostname.endsWith('.aliyuncs.com')) throw Error();
      return env.QWEN_ASR_URL ? base : new URL('/api/v1/services/aigc/multimodal-generation/generation', base.origin);
    } catch {
      throw error('VOICE_NOT_CONFIGURED', 'Configure the Qwen API key and native ASR endpoint.');
    }
  }
  function getVoiceStatus() {
    let configured = false;
    try { endpoint(); configured = true; } catch {}
    return {configured, provider: 'qwen', model: ASR_MODEL, realtime: false, maxBytes: MAX_VOICE_BYTES, contentTypes: [...MIME]};
  }
  async function transcribe({audio, contentType, signal} = {}) {
    const operation = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    try {
      operation.throwIfAborted();
      const isBlob = audio instanceof Blob;
      const type = String(contentType || (isBlob ? audio.type : '')).split(';')[0].trim().toLowerCase().replace(/^audio\/x-wav$/, 'audio/wav');
      if (!MIME.has(type)) throw error('VOICE_UNSUPPORTED_TYPE', 'Record WAV, MP3, WebM, Ogg, FLAC or AAC audio.');
      const size = isBlob ? audio.size : audio instanceof Uint8Array ? audio.byteLength : 0;
      if (!size || size > MAX_VOICE_BYTES) throw error('VOICE_INVALID_AUDIO', 'Audio must contain 1 byte to 6 MiB.');
      const bytes = isBlob ? Buffer.from(await audio.arrayBuffer()) : Buffer.from(audio);
      operation.throwIfAborted();
      const url = endpoint();
      const response = await fetchImpl(url, {
        method: 'POST', redirect: 'error', signal: operation,
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${env.QWEN_API_KEY}`},
        body: JSON.stringify({
          model: ASR_MODEL,
          input: {messages: [{role: 'user', content: [{audio: `data:${type};base64,${bytes.toString('base64')}`}]}]},
          parameters: {result_format: 'message', asr_options: {language: 'ko', enable_itn: false}},
        }),
      });
      if (!response.ok) throw error('VOICE_PROVIDER_ERROR', `Qwen recognition failed (HTTP ${response.status}).`);
      const result = await response.json().catch(() => { throw error('VOICE_INVALID_RESPONSE', 'Qwen returned invalid recognition data.'); });
      if (result.code || (result.status_code && result.status_code !== 200)) throw error('VOICE_PROVIDER_ERROR', 'Qwen did not complete recognition.');
      const choice = result.output?.choices?.[0];
      if (choice?.finish_reason !== 'stop' || !Array.isArray(choice.message?.content)) throw error('VOICE_INVALID_RESPONSE', 'Qwen returned no completed transcript.');
      const text = choice.message.content.filter(item => typeof item.text === 'string').map(item => item.text).join('').trim();
      if (!text) throw error('VOICE_NO_SPEECH', 'No speech was recognized. Please record again.');
      operation.throwIfAborted();
      return {text, provider: 'qwen', model: ASR_MODEL, realtime: false};
    } catch (cause) {
      if (signal?.aborted) throw Object.assign(error('VOICE_ABORTED', 'Recognition was canceled.'), {name: 'AbortError'});
      if (operation.aborted) throw error('VOICE_TIMEOUT', 'Recognition timed out.');
      if (typeof cause.code === 'string' && cause.code.startsWith('VOICE_')) throw cause;
      throw error('VOICE_NETWORK_ERROR', 'Could not reach Qwen speech recognition.');
    }
  }
  return {transcribe, getVoiceStatus};
}
export const {transcribe, getVoiceStatus} = createVoiceClient();
