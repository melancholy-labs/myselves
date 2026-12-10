const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
export const splitLabelValues=value=>[...new Set(String(value||'').split(/[,\n]/).map(s=>s.trim()).filter(Boolean))];
export function labelDraftError(label){
 if(!String(label.name||'').trim()||String(label.name).length>60)return '소분류 이름은 1~60자로 입력해 주세요.';
 const values=[label.keywords||[],label.sourceValues||[]];
 if(!values.flat().length)return '연결할 단어나 Daylines 특성을 하나 이상 입력해 주세요.';
 if(values.some(items=>items.length>50||items.some(word=>word.length>80)))return '단어와 특성은 각각 50개, 항목당 80자 이내로 입력해 주세요.';
 return '';
}
export function indexingProgress(job={}){
 const total=Math.max(0,Number(job.total)||0),processed=Math.max(0,Number(job.processed)||0);
 return {total,processed,percent:total?Math.min(job.status==='running'?99:100,Math.floor(processed/total*100)):0,indeterminate:job.status==='running'&&!total};
}
export function createLabelingClient({fetcher=fetch,onConfig=()=>{},onJob=()=>{},onError=()=>{},onBusy=()=>{},onCompleted=()=>{},schedule=setTimeout,unschedule=clearTimeout,pollMs=1000}={}){
 let disposed=false,timer=null,pollController=null,actionController=null,revision=0,job=null,busy=false;
 const completed=new Set();
 async function request(url,init={}){const response=await fetcher(url,init);let data;try{data=await response.json();}catch{throw Error('라벨 관리 응답을 읽지 못했어요. 다시 시도해 주세요.');}if(!response.ok)throw Error(typeof data.error==='string'?data.error:data.error?.message||'라벨 작업을 처리하지 못했어요. 다시 시도해 주세요.');return data;}
 function accept(next){job=next;onJob(next);if(next.status==='completed'&&next.id&&!completed.has(next.id)){completed.add(next.id);onCompleted(next);}}
 function queue(){unschedule(timer);if(!disposed&&job?.status==='running')timer=schedule(()=>refresh(),pollMs);}
 async function refresh(){if(disposed)return;pollController?.abort();pollController=new AbortController();const own=++revision,signal=pollController.signal;try{const next=await request('/api/indexing',{signal});if(disposed||signal.aborted||own!==revision)return;accept(next);}catch(error){if(!disposed&&!signal.aborted&&own===revision)onError(error.message,{phase:'refresh'});}finally{if(!disposed&&own===revision)queue();}}
 async function load(){if(disposed)return;actionController?.abort();actionController=new AbortController();const signal=actionController.signal;try{const config=await request('/api/labels',{signal});if(disposed||signal.aborted)return;onConfig(config);await refresh();}catch(error){if(!disposed&&!signal.aborted)onError(error.message,{phase:'load'});}}
 async function action(kind,{config,year=2026}={}){
  if(disposed||busy)return;busy=true;onBusy(true);onError('');unschedule(timer);pollController?.abort();revision++;actionController=new AbortController();const signal=actionController.signal;
  try{
   if(kind==='save'){const saved=await request('/api/labels',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(config),signal});if(disposed||signal.aborted)return;onConfig(saved);}
   const next=await request(kind==='cancel'?'/api/indexing/cancel':'/api/indexing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(kind==='cancel'?{}:{year}),signal});if(disposed||signal.aborted)return;accept(next);
  }catch(error){if(!disposed&&!signal.aborted)onError(error.message,{phase:kind});}
  finally{busy=false;if(!disposed){onBusy(false);queue();}}
 }
 return {load,refresh,start:year=>action('start',{year}),saveAndStart:(config,year)=>action('save',{config,year}),cancel:()=>action('cancel'),dispose(){disposed=true;revision++;unschedule(timer);pollController?.abort();actionController?.abort();}};
}
export function installLabeling(container,{signal,getYear=()=>2026,onCompleted=()=>{}}={}){
 const panel=el('section',null,'labeling-panel'),head=el('div',null,'labeling-header'),title=el('h3','라벨과 인덱싱'),start=el('button','기록 다시 정리','archive-button');start.type='button';head.append(title,start);
 const status=el('p','라벨 설정 불러오는 중…','labeling-status');status.setAttribute('role','status');
 const progress=el('progress');progress.max=100;progress.hidden=true;progress.setAttribute('aria-label','기록 인덱싱 진행률');
 const stats=el('p','', 'labeling-stats'),actions=el('div',null,'labeling-actions'),cancel=el('button','정리 중단','archive-button'),retry=el('button','다시 시도','archive-button');cancel.type=retry.type='button';cancel.hidden=retry.hidden=true;actions.append(cancel,retry);
 const error=el('p','', 'labeling-error');error.setAttribute('role','alert');error.hidden=true;
 const details=el('details',null,'labeling-settings');details.append(el('summary','라벨 관리'));
 const majors=el('div',null,'labeling-majors'),description=el('p','대분류는 공통으로 유지합니다. 소분류와 연결할 단어·Daylines 특성을 수정할 수 있어요.','archive-description'),rows=el('div',null,'labeling-labels');
 const form=el('form',null,'labeling-add');
 function field(text,type='text'){const label=el('label',text),input=el(type==='select'?'select':'input');if(type!=='select')input.type=type;label.append(input);form.append(label);return input;}
 const name=field('새 소분류'),parent=field('대분류','select'),words=field('연결할 단어'),traits=field('Daylines 특성');name.maxLength=60;words.placeholder='예: 달리기, 러닝';traits.placeholder='예: 운동';
 const add=el('button','소분류 추가','archive-button');add.type='submit';form.append(add);
 const save=el('button','라벨 저장 후 다시 정리','archive-button labeling-save');save.type='button';
 const note=el('p','정리가 끝날 때까지 기존 기록은 계속 볼 수 있어요.','labeling-note');details.append(description,majors,rows,form,save,note);panel.append(head,status,progress,stats,actions,error,details);container.append(panel);
 let config=null,job={status:'idle'},busy=false,loaded=false,retryPhase='load';
 function disabled(){const running=job.status==='running';start.disabled=busy||running||!loaded;save.disabled=busy||running||!loaded;add.disabled=busy||running||!loaded;for(const input of panel.querySelectorAll('input,select'))input.disabled=busy||running||!loaded;for(const button of rows.querySelectorAll('button'))button.disabled=busy||running;cancel.disabled=busy;}
 function drawLabels(){rows.replaceChildren();for(const label of config.labels){const row=el('details',null,'labeling-label'),summary=el('summary',`${label.name} · ${config.majors.find(m=>m.id===label.parentId)?.name||''}`),fields=el('div',null,'labeling-label-fields');const enabledWrap=el('label'),enabled=el('input');enabled.type='checkbox';enabled.checked=label.enabled!==false;enabled.addEventListener('change',()=>label.enabled=enabled.checked);enabledWrap.append(enabled,document.createTextNode('사용'));fields.append(enabledWrap);
   for(const [key,text]of [['keywords','연결할 단어'],['sourceValues','Daylines 특성']]){const wrap=el('label',text),input=el('input');input.value=(label[key]||[]).join(', ');input.addEventListener('input',()=>label[key]=splitLabelValues(input.value));wrap.append(input);fields.append(wrap);}
   const remove=el('button','삭제','archive-button');remove.type='button';remove.addEventListener('click',()=>{config.labels=config.labels.filter(x=>x.id!==label.id);drawLabels();disabled();});fields.append(remove);row.append(summary,fields);rows.append(row);}disabled();}
 const client=createLabelingClient({onConfig:value=>{config=structuredClone(value);loaded=true;majors.replaceChildren(...config.majors.map(m=>el('span',m.name,'archive-tag')));parent.replaceChildren(...config.majors.map(m=>{const option=el('option',m.name);option.value=m.id;return option;}));drawLabels();},onJob:value=>{job=value;if(!job.error){error.hidden=true;error.textContent='';}const amount=indexingProgress(job);const titles={idle:'아직 정리 작업을 시작하지 않았어요.',running:'기록을 정리하고 있어요.',completed:'기록 정리가 끝났어요.',canceled:'정리를 중단했어요. 기존 기록은 유지됩니다.',interrupted:'이전 정리가 중단됐어요. 다시 시작할 수 있어요.',failed:'정리를 마치지 못했어요. 기존 기록은 유지됩니다.'};status.textContent=titles[job.status]||'작업 상태 확인 중';if(job.status==='running')status.textContent+=` ${amount.processed.toLocaleString()} / ${amount.total.toLocaleString()}개${job.stage?' · '+job.stage:''}`;progress.hidden=job.status!=='running';if(amount.indeterminate)progress.removeAttribute('value');else progress.value=amount.percent;const s=job.stats||{};stats.textContent=job.status==='idle'?'':`분류 ${Number(s.labeled||0).toLocaleString()} · 재사용 ${Number(s.skipped||0).toLocaleString()} · 확인 필요 ${Number(s.reviewRequired||0).toLocaleString()}`;cancel.hidden=job.status!=='running';retry.hidden=!['failed','interrupted','canceled'].includes(job.status);if(!retry.hidden)retryPhase='start';if(job.error){error.hidden=false;error.textContent=typeof job.error==='string'?job.error:job.error.message||'정리 작업에 실패했어요.';}disabled();},onBusy:value=>{busy=value;disabled();},onError:(message,{phase='load'}={})=>{error.textContent=message;error.hidden=!message;if(message){retry.hidden=false;retryPhase=phase;}},onCompleted});
 const chosenYear=()=>getYear()??2026;
 const updateYear=()=>{start.textContent=`${chosenYear()}년 기록 정리`;};updateYear();
 start.addEventListener('click',()=>client.start(chosenYear()));cancel.addEventListener('click',()=>client.cancel());retry.addEventListener('click',()=>{if(retryPhase==='refresh')client.refresh();else if(retryPhase==='save')client.saveAndStart(config,chosenYear());else if(retryPhase==='cancel')client.cancel();else if(retryPhase==='start'&&loaded)client.start(chosenYear());else client.load();});save.addEventListener('click',()=>{const problem=config?.labels.map(labelDraftError).find(Boolean);if(problem){error.hidden=false;error.textContent=problem;return;}client.saveAndStart(config,chosenYear());});
 form.addEventListener('submit',event=>{event.preventDefault();const value=name.value.trim();if(!config||!value){name.focus();return;}if(config.labels.some(label=>label.name===value&&label.parentId===parent.value)){error.hidden=false;error.textContent='같은 대분류에 이 이름의 소분류가 있어요.';return;}const draft={id:`custom-${crypto.randomUUID()}`,name:value,parentId:parent.value,keywords:splitLabelValues(words.value),sourceValues:splitLabelValues(traits.value),enabled:true};const problem=labelDraftError(draft);if(problem){error.hidden=false;error.textContent=problem;return;}config.labels.push(draft);error.hidden=true;name.value=words.value=traits.value='';drawLabels();});
 const dispose=()=>client.dispose();dispose.updateYear=updateYear;signal?.addEventListener('abort',dispose,{once:true});disabled();if(!signal?.aborted)client.load();return dispose;
}
