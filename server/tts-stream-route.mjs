import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {join} from 'node:path';
export async function streamSpeechResponse({res,text,signal,synthesizeStream,status,cacheDir}){
 const key=createHash('sha256').update(JSON.stringify({text,model:status.model,voice:status.voice,format:'pcm16-v1'})).digest('hex');
 const file=join(cacheDir,key+'.pcm');let cached;
 try{cached=await readFile(file);if(!cached.length||cached.length%2||cached.length>24*1024*1024)cached=null;}catch{}
 signal.throwIfAborted();
 res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no','X-Voice-Provider':'qwen'});
 const emit=async event=>{signal.throwIfAborted();if(!res.write(JSON.stringify(event)+'\n'))await once(res,'drain',{signal});};
 await emit({type:'start',sampleRate:24000,format:'pcm16',channels:1,voice:status.voice,cacheHit:!!cached});
 const chunks=[];let total=0;
 try{
  if(cached){for(let offset=0;offset<cached.length;offset+=32768)await emit({type:'audio',data:cached.subarray(offset,offset+32768).toString('base64')});}
  else{
   for await(const chunk of synthesizeStream({text,signal})){
    if(chunk.sampleRate!==24000||chunk.format!=='pcm16'||chunk.audio.length%2)throw Error('Unexpected audio format');
    total+=chunk.audio.length;if(total>24*1024*1024)throw Error('Audio limit exceeded');
    chunks.push(chunk.audio);await emit({type:'audio',data:chunk.audio.toString('base64')});
   }
   if(!total)throw Error('Empty audio');
   try{await mkdir(cacheDir,{recursive:true,mode:0o700});const temp=file+'.'+randomUUID();await writeFile(temp,Buffer.concat(chunks),{mode:0o600});await rename(temp,file);}catch{}
  }
  await emit({type:'end'});
 }catch(error){if(!signal.aborted&&!res.destroyed)await emit({type:'error',code:error.code||'TTS_STREAM_FAILED',error:'음성 연결이 중단됐어요. 텍스트로 확인해 주세요.'});}
 finally{res.end();}
}
