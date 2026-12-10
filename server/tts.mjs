import {streamQwenPcm} from './tts-stream.mjs';
/** Qwen native HTTP speech synthesis. No disk writes or browser speech fallback. */
const NATIVE_PATH = '/api/v1/services/aigc/multimodal-generation/generation';
const MODEL = 'qwen3-tts-flash';
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

function failure(code, message) {
  return Object.assign(new Error(message), {code});
}

function configuration(env) {
  if (!env.QWEN_API_KEY) throw failure('TTS_NOT_CONFIGURED', 'Qwen TTS API key is not configured.');
  let endpoint;
  try {
    if (env.QWEN_TTS_URL) endpoint = new URL(env.QWEN_TTS_URL);
    else {
      const base = new URL(env.QWEN_BASE_URL);
      if (!base.hostname.endsWith('.aliyuncs.com')) throw Error();
      endpoint = new URL(NATIVE_PATH, base.origin);
    }
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw Error();
  } catch {
    throw failure('TTS_NOT_CONFIGURED', 'Configure a native Qwen TTS HTTPS endpoint for this region.');
  }
  return {endpoint, key: env.QWEN_API_KEY, model: MODEL, voice: env.QWEN_TTS_VOICE || 'Ethan'};
}

async function readAudio(response, signal) {
  if (!response.ok) throw failure('TTS_AUDIO_DOWNLOAD_FAILED', `Qwen audio download failed (HTTP ${response.status}).`);
  if (Number(response.headers.get('content-length')) > MAX_AUDIO_BYTES) throw failure('TTS_AUDIO_TOO_LARGE', 'Qwen audio exceeds the download limit.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    size += chunk.byteLength;
    if (size > MAX_AUDIO_BYTES) throw failure('TTS_AUDIO_TOO_LARGE', 'Qwen audio exceeds the download limit.');
    chunks.push(chunk);
  }
  const audio = Buffer.concat(chunks);
  // Provider downloads can be application/octet-stream; inspect the media itself.
  const wav = audio.length >= 44 && audio.toString('ascii', 0, 4) === 'RIFF' && audio.toString('ascii', 8, 12) === 'WAVE';
  const mp3 = audio.length > 4 && (audio.toString('ascii', 0, 3) === 'ID3' || (audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0));
  if (!wav && !mp3) throw failure('TTS_INVALID_AUDIO', 'Qwen returned no supported audio file.');
  return {audio, contentType: wav ? 'audio/wav' : 'audio/mpeg'};
}

export function createTtsClient({env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 90000} = {}) {
  function getTtsStatus() {
    try {
      const {model, voice} = configuration(env);
      return {configured: true, provider: 'qwen', model, voice, streaming: true};
    } catch {
      return {configured: false, provider: 'qwen', model: MODEL, streaming: true};
    }
  }

  async function synthesize({text, signal} = {}) {
    if (typeof text !== 'string' || !text.trim() || [...text].length > 600) {
      throw failure('TTS_INVALID_TEXT', 'Speech text must contain 1–600 characters.');
    }
    const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    try {
      combined.throwIfAborted();
      const {endpoint, key, model, voice} = configuration(env);
      // No generation retry: a timeout can occur after the provider accepted billing.
      const response = await fetchImpl(endpoint, {
        method: 'POST', redirect: 'error', signal: combined,
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${key}`},
        body: JSON.stringify({model, input: {text, voice, language_type: 'Korean'}}),
      });
      if (!response.ok) throw failure('TTS_PROVIDER_ERROR', `Qwen TTS failed (HTTP ${response.status}).`);
      const result = await response.json().catch(() => { throw failure('TTS_INVALID_RESPONSE', 'Qwen TTS returned invalid JSON.'); });
      if (result.code || (result.status_code && result.status_code !== 200)) throw failure('TTS_PROVIDER_ERROR', 'Qwen TTS did not complete successfully.');
      let audioURL;
      try {
        audioURL = new URL(result.output.audio.url);
        // Native Qwen may return an HTTP OSS link. Use its HTTPS equivalent.
        if (!/^[a-zA-Z0-9.-]+\.aliyuncs\.com$/.test(audioURL.hostname) || audioURL.username || audioURL.password || audioURL.port) throw Error();
        if (!['http:', 'https:'].includes(audioURL.protocol)) throw Error();
        audioURL.protocol = 'https:';
      } catch {
        throw failure('TTS_INVALID_RESPONSE', 'Qwen TTS returned no trusted audio URL.');
      }
      const media = await fetchImpl(audioURL, {signal: combined, redirect: 'error'});
      return {...await readAudio(media, combined), provider: 'qwen'};
    } catch (error) {
      if (signal?.aborted) throw Object.assign(new Error('Speech synthesis was canceled.'), {name: 'AbortError', code: 'TTS_ABORTED'});
      if (combined.aborted) throw failure('TTS_TIMEOUT', 'Speech synthesis timed out.');
      if (typeof error.code === 'string' && error.code.startsWith('TTS_')) throw error;
      // Never forward fetch errors, provider bodies, URLs or secret configuration.
      throw failure('TTS_NETWORK_ERROR', 'Could not reach Qwen TTS or download its audio.');
    }
  }
  async function* synthesizeStream({text, signal} = {}) {
    if (typeof text !== 'string' || !text.trim() || [...text].length > 600) {
      throw failure('TTS_INVALID_TEXT', 'Speech text must contain 1–600 characters.');
    }
    const consumer = new AbortController();
    const sources = [consumer.signal, AbortSignal.timeout(timeoutMs)];
    if (signal) sources.push(signal);
    const combined = AbortSignal.any(sources);
    try {
      combined.throwIfAborted();
      const config = configuration(env);
      yield* streamQwenPcm({...config, text, signal: combined, fetchImpl});
    } catch (error) {
      if (signal?.aborted) throw Object.assign(new Error('Speech synthesis was canceled.'), {name: 'AbortError', code: 'TTS_ABORTED'});
      if (combined.aborted) throw failure('TTS_TIMEOUT', 'Speech synthesis timed out.');
      if (typeof error.code === 'string' && error.code.startsWith('TTS_')) throw error;
      throw failure('TTS_NETWORK_ERROR', 'Could not receive Qwen speech audio.');
    } finally {
      // A caller breaking the iteration must stop the upstream response too.
      consumer.abort();
    }
  }
  return {synthesize, synthesizeStream, getTtsStatus};
}

export const {synthesize, synthesizeStream, getTtsStatus} = createTtsClient();
