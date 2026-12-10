/** Consume UTF-8 NDJSON, including split multibyte characters and a final line without LF. */
export async function readEvents(body, onEvent) {
  if (!body) throw new Error('응답 스트림이 비어 있어요. 다시 시도해 주세요.');
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const consume = line => { if (line.trim()) onEvent(JSON.parse(line)); };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) consume(line);
      if (done) { consume(buffer); break; }
    }
  } finally { reader.releaseLock(); }
}
export function safeSource(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; }
  catch { return null; }
}
export function normalizeSaved(value) {
  return Array.isArray(value) ? value.filter(item => item && ['keyword', 'goal'].includes(item.kind) && typeof item.text === 'string' && item.text.trim()).map(item => ({kind:item.kind,text:item.text.slice(0,300),...(/^\d{4}-\d{2}-\d{2}$/.test(item.date||'')?{date:item.date}:{})})).slice(0,100) : [];
}
/** Keep complete recent pairs within the server's turn, character and request byte limits. */
export function boundedHistory(history) {
  const result=[];
  for(let i=history.length-2;i>=0 && result.length<30;i-=2){
    const pair=history.slice(i,i+2).map(item=>({role:item.role,content:item.content.slice(0,6000)}));
    const next=[...pair,...result];
    if(new TextEncoder().encode(JSON.stringify(next)).length>45000)break;
    result.unshift(...pair);
  }
  return result;
}
/** Preserve sentence boundaries when possible; never split a Unicode code point. */
export function speechChunks(text, limit = 600) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid speech limit');
  const sentences = String(text).match(/[^.!?。！？\n]+[.!?。！？\n]*|[.!?。！？\n]+/gu) || [];
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    const chars = Array.from(sentence);
    if (Array.from(current).length + chars.length <= limit) { current += sentence; continue; }
    if (current.trim()) chunks.push(current.trim());
    current = '';
    while (chars.length > limit) { const part = chars.splice(0, limit).join('').trim(); if (part) chunks.push(part); }
    current = chars.join('');
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}
export async function playSpeechSequence(chunks, signal, synthesize, play) {
  for (let index = 0; index < chunks.length; index++) {
    signal.throwIfAborted();
    const media = await synthesize(chunks[index], index, chunks.length);
    signal.throwIfAborted();
    await play(media, index, chunks.length);
  }
}
