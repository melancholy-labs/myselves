/** Decode Qwen HTTP SSE into PCM as it arrives; never download the final URL. */
const MAX_EVENT = 4 * 1024 * 1024;
const MAX_PCM = 24 * 1024 * 1024;
const problem = (code, message) => Object.assign(new Error(message), {code});

async function* eventData(body, signal) {
  const decoder = new TextDecoder();
  let pending = '';
  for await (const chunk of body) {
    signal.throwIfAborted();
    pending += decoder.decode(chunk, {stream: true});
    let match;
    while ((match = /\r?\n\r?\n/.exec(pending))) {
      if (match.index > MAX_EVENT) throw problem('TTS_STREAM_TOO_LARGE', 'Speech event exceeds the limit.');
      const event = pending.slice(0, match.index);
      pending = pending.slice(match.index + match[0].length);
      const data = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n');
      if (data) yield data;
    }
    if (pending.length > MAX_EVENT) throw problem('TTS_STREAM_TOO_LARGE', 'Speech event exceeds the limit.');
  }
  pending += decoder.decode();
  // SSE requires an empty line to dispatch. An unterminated final event is incomplete.
  if (pending.trim() && !pending.trim().startsWith(':')) throw problem('TTS_STREAM_INCOMPLETE', 'Speech stream ended inside an event.');
}

function pcmDecoder() {
  let header = Buffer.alloc(0), headerDone = false, odd = Buffer.alloc(0);
  return {
    push(bytes) {
      let pcm = bytes;
      if (!headerDone) {
        header = Buffer.concat([header, bytes]);
        if (header.length < 4) return Buffer.alloc(0);
        if (header.toString('ascii', 0, 4) !== 'RIFF') {
          headerDone = true; pcm = header; header = Buffer.alloc(0);
        } else {
          if (header.length < 12) return Buffer.alloc(0);
          if (header.toString('ascii', 8, 12) !== 'WAVE') throw problem('TTS_INVALID_AUDIO', 'Unsupported speech audio container.');
          let offset = 12, formatSeen = false, dataOffset;
          while (offset + 8 <= header.length) {
            const tag = header.toString('ascii', offset, offset + 4), length = header.readUInt32LE(offset + 4);
            if (tag === 'data') { if (!formatSeen) throw problem('TTS_INVALID_AUDIO', 'Speech WAV format is missing.'); dataOffset = offset + 8; break; }
            if (length > 65536) throw problem('TTS_INVALID_AUDIO', 'Speech WAV header exceeds the limit.');
            if (offset + 8 + length > header.length) break;
            if (tag === 'fmt ') {
              if (length < 16 || header.readUInt16LE(offset + 8) !== 1 || header.readUInt16LE(offset + 10) !== 1 || header.readUInt32LE(offset + 12) !== 24000 || header.readUInt16LE(offset + 22) !== 16) {
                throw problem('TTS_INVALID_AUDIO', 'Expected mono 24 kHz PCM16 speech.');
              }
              formatSeen = true;
            }
            offset += 8 + length + (length % 2);
          }
          if (dataOffset === undefined) {
            if (header.length > 65536) throw problem('TTS_INVALID_AUDIO', 'Incomplete speech WAV header.');
            return Buffer.alloc(0);
          }
          pcm = header.subarray(dataOffset); header = Buffer.alloc(0); headerDone = true;
        }
      }
      if (odd.length) { pcm = Buffer.concat([odd, pcm]); odd = Buffer.alloc(0); }
      if (pcm.length % 2) { odd = pcm.subarray(-1); pcm = pcm.subarray(0, -1); }
      return pcm;
    },
    finish() {
      if (!headerDone || odd.length) throw problem('TTS_INVALID_AUDIO', 'Speech stream ended with incomplete audio.');
    },
  };
}

export async function* streamQwenPcm({endpoint, key, model, voice, text, signal, fetchImpl}) {
  const response = await fetchImpl(endpoint, {
    method: 'POST', signal, redirect: 'error',
    headers: {Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-DashScope-SSE': 'enable'},
    body: JSON.stringify({model, input: {text, voice, language_type: 'Korean'}}),
  });
  if (!response.ok) throw problem('TTS_PROVIDER_ERROR', `Qwen TTS failed (HTTP ${response.status}).`);
  if (!response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') || !response.body) {
    throw problem('TTS_INVALID_RESPONSE', 'Qwen did not return a speech event stream.');
  }
  const pcm = pcmDecoder();
  let total = 0;
  for await (const data of eventData(response.body, signal)) {
    signal.throwIfAborted();
    let terminal = data.trim() === '[DONE]';
    if (!terminal) {
      let event;
      try { event = JSON.parse(data); } catch { throw problem('TTS_INVALID_RESPONSE', 'Invalid speech stream event.'); }
      if (event.code || (event.status_code && event.status_code !== 200)) throw problem('TTS_PROVIDER_ERROR', 'Qwen speech stream reported an error.');
      const encoded = event.output?.audio?.data;
      if (encoded) {
        if (typeof encoded !== 'string' || encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw problem('TTS_INVALID_AUDIO', 'Invalid speech audio encoding.');
        const audio = pcm.push(Buffer.from(encoded, 'base64'));
        total += audio.length;
        if (total > MAX_PCM) throw problem('TTS_AUDIO_TOO_LARGE', 'Speech stream exceeds the audio limit.');
        if (audio.length) yield {audio, sampleRate: 24000, format: 'pcm16', channels: 1, provider: 'qwen', model, voice};
      }
      terminal = event.output?.finish_reason === 'stop';
    }
    if (terminal) {
      signal.throwIfAborted();
      if (!total) throw problem('TTS_INVALID_AUDIO', 'Qwen returned no speech audio.');
      pcm.finish();
      return;
    }
  }
  throw problem('TTS_STREAM_INCOMPLETE', 'Speech stream ended before completion.');
}
