import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';

const canceled = () => Object.assign(new Error('요청이 취소되었습니다.'), {code:'ABORT_ERR'});
export function flashModel(model) {
  return {...model,id:'qwen3.8-flash',reasoning:false,samplingParams:{...model.samplingParams,enable_thinking:false}};
}

// One unbound SDK Agent, serial independent searches. The SDK clears each run's
// conversation/evidence state; we never bind its interactive/TUI session.
export function createResidentAgent({initialize}) {
  let instance, initialization, tail=Promise.resolve(), closed=false;
  async function warm() {
    if(closed) throw Object.assign(new Error('AutoRAG Agent is closed'),{code:'AUTORAG_CLOSED'});
    if(!initialization) initialization=Promise.resolve().then(initialize).then(value => (instance=value)).catch(error=>{initialization=undefined;throw error;});
    return initialization;
  }
  async function search(query,options={}) {
    const previous=tail; let release;
    tail=new Promise(resolve=>{release=resolve;});
    try {
      await previous;
      if(options.signal?.aborted) throw canceled();
      const state=await warm();
      if(options.signal?.aborted) throw canceled();
      const abort=()=>state.agent.abort();
      options.signal?.addEventListener('abort',abort,{once:true});
      try {
        let response;
        for await (const event of state.agent.searchDocumentsStream(query,{topK:options.topK??4,scope:options.scope,signal:options.signal,routeOverride:'local'})) {
          if(options.signal?.aborted) throw canceled();
          options.onEvent?.(event);
          if(event.type==='complete') response=event.response;
        }
        if(options.signal?.aborted) throw canceled();
        if(!response) throw Object.assign(new Error('AutoRAG 최종 응답이 없습니다.'),{code:'AUTORAG_INVALID_RESPONSE'});
        const memory=state.memoryPath ? await readFile(state.memoryPath,'utf8').then(JSON.parse).catch(()=>({})) : {};
        return {response,memory,memoryPath:state.memoryPath};
      } finally { options.signal?.removeEventListener('abort',abort); }
    } finally {release();}
  }
  async function close() {
    closed=true;
    if(initialization) { try { await initialization; } catch {} }
    instance?.agent.abort();
    await tail;
    instance?.agent.stopAutoRefresh?.();
    instance=undefined; initialization=undefined;
  }
  return {warm,search,close};
}

export async function initializeSdk({lab,config,env}) {
  const sdk=await import(pathToFileURL(resolve(lab,'node_modules/@autorag/librarian/dist/index.js')).href);
  const core=await import(pathToFileURL(resolve(lab,'node_modules/@autorag/librarian/dist/core.js')).href);
  const resolved=await core.resolveAgentModel(config,{env});
  const model=flashModel(resolved.model);
  const agent=new sdk.AutoRAGAgent({...sdk.buildAgentOptions(config),...resolved,model,
    thinking:{fast:'off',final:'off'},
    queryDecomposition:{model,apiKey:resolved.apiKey},
    jev:{backend:'sllm',sllm:{model,apiKey:resolved.apiKey}},
    persistPiSessions:false,routeMode:'local',webSearch:false,
    imageGeneration:false,messaging:undefined,selfConfig:undefined,
  });
  return {agent,memoryPath:config.memoryPath};
}
