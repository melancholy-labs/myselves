import {installLabeling} from './labeling.js';
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node;};
export function recordsUrl(filters={},offset=0){
 const query=new URLSearchParams({year:filters.year===null?'all':String(filters.year??2026),offset:String(Math.max(0,Number(offset)||0)),limit:'50'});
 for(const key of ['source','category','label','person','q'])if(String(filters[key]||'').trim())query.set(key,String(filters[key]).trim());
 return `/api/records?${query}`;
}
export function mergeRecords(current,next){const seen=new Set(current.map(item=>item.id));return [...current,...next.filter(item=>{if(seen.has(item.id))return false;seen.add(item.id);return true;})];}
/** One current page request; stale results never repaint a newer filter. */
export function createRecordsLoader({fetcher=fetch,onData,onState=()=>{}}){
 let controller=null,version=0,items=[],offset=0,filters={year:2026};
 async function load(nextFilters=filters,append=false){
  controller?.abort();controller=new AbortController();const own=++version,signal=controller.signal;
  filters={...nextFilters};if(!append){items=[];offset=0;}onState({loading:true,append});
  try{const response=await fetcher(recordsUrl(filters,offset),{signal});if(!response.ok)throw Error('기록을 불러오지 못했어요.');const data=await response.json();if(own!==version||signal.aborted)return;
   const page=Array.isArray(data.items)?data.items:[];items=mergeRecords(items,page);offset+=page.length;
   onData({...data,items,hasMore:page.length>0&&offset>0&&offset<Number(data.total||0),append});onState({loading:false});
  }catch(error){if(own!==version||signal.aborted)return;onState({loading:false,error:'기록을 불러오지 못했어요. 다시 시도해 주세요.',append});}
 }
 return {load,cancel(){version++;controller?.abort();}};
}
export function installRecords(content,{onCoverage=()=>{},signal}={}){
 const filters={year:2026,source:'',category:'',label:'',person:'',q:''};
 const toolbar=el('div',null,'archive-toolbar records-toolbar'),controls={};
 const searchLabel=el('label','검색'),search=el('input');search.type='search';search.placeholder='기록 내용';searchLabel.append(search);toolbar.append(searchLabel);controls.q=search;
 function select(key,label){const wrapper=el('label',label),input=el('select');wrapper.append(input);toolbar.append(wrapper);controls[key]=input;return input;}
 select('year','기간');select('source','소스');select('category','대분류');select('label','소분류');select('person','사람');
 const reset=el('button','초기화','archive-button');reset.type='button';toolbar.append(reset);
 const status=el('p','기록 불러오는 중…','archive-result');status.setAttribute('role','status');
 const list=el('div',null,'records-list');list.setAttribute('aria-label','수집된 기록, 최신순');
 const more=el('button','더 보기','archive-button records-more');more.type='button';more.hidden=true;
 const retry=el('button','다시 시도','archive-button');retry.type='button';retry.hidden=true;
 const note=el('p','수집된 원문을 날짜순으로 보여줍니다. 기존 근거, Daylines 특성, 연결할 단어로 정리한 라벨을 함께 보여줍니다.','archive-description records-note');
 const labeling=el('div');content.replaceChildren(labeling,note,toolbar,status,list,retry,more);
 let timer=null,lastAppend=false,total=0;
 function options(key,values){const input=controls[key],value=key==='year'?(filters.year===null?'all':String(filters.year)):filters[key];const entries=key==='year'?[['all','전체 기간'],...[...new Set([2026,...values])].sort((a,b)=>Number(b)-Number(a)).map(year=>[String(year),`${year}년`])]:[['','전체'],...values.map(v=>typeof v==='object'?[String(v.id),String(v.name)]:[String(v),String(v)])];if(value&&!entries.some(([v])=>v===value))entries.push([value,value]);input.replaceChildren();for(const [v,label]of entries){const option=el('option',label);option.value=v;input.append(option);}input.value=value;}
 for(const key of ['year','source','category','label','person'])options(key,[]);
 function chip(text,key,value=text){const button=el('button',text,`archive-tag records-chip ${key==='person'?'person-chip':''}`);button.type='button';button.setAttribute('aria-label',`${key==='person'?'사람':key==='source'?'소스':'이벤트'} ${text}로 필터`);button.addEventListener('click',()=>{filters[key]=value;controls[key].value=value;reload();});return button;}
 function card(item){const article=el('article',null,'records-row'),meta=el('div',null,'archive-meta');meta.append(item.source?chip(item.source,'source'):el('span','소스 미기록','records-source'),el('time',item.date||'날짜 미기록'));article.append(meta,el('h3',item.title||'제목 없는 기록'));
  const tags=el('div',null,'records-tags');for(const category of item.categories||[])tags.append(chip(category,'category'));for(const label of item.labels||[])tags.append(chip(label.name||label.id,'label',label.id));for(const person of item.people||[])tags.append(chip(person,'person'));if(tags.childNodes.length)article.append(tags);else article.append(el('span','미분류','records-untagged'));
  const excerpt=String(item.excerpt||'');article.append(el('p',excerpt.length>220?excerpt.slice(0,220)+'…':excerpt,'records-excerpt'));
  if(excerpt.length>220){const details=el('details',null,'records-detail');details.append(el('summary','내용 펼치기'),el('p',excerpt));article.append(details);}
  if(item.conversationGroup)article.append(el('small',`대화 ${Number(item.conversationGroup.messageCount)||0}개 묶음 · 반복·짧은 응답 정리${item.conversationGroup.contentTruncated?' · 긴 대화는 발췌':''}`,'records-tagging'));
  if(item.tagging)article.append(el('small',item.tagging,'records-tagging'));return article;
 }
 const loader=createRecordsLoader({onData:data=>{total=Number(data.total)||0;const facets=data.facets||{};options('year',facets.years||[]);options('source',facets.sources||[]);options('category',facets.categories||[]);options('label',facets.labels||[]);options('person',facets.people||[]);onCoverage(data.coverage||'수집된 기록 · 최신순');list.replaceChildren(...data.items.map(card));status.textContent=`${total.toLocaleString()}개 기록 · ${data.items.length.toLocaleString()}개 표시`;if(!data.items.length)list.append(el('p','조건에 맞는 기록이 없어요. 필터를 바꿔보세요.','archive-empty'));more.hidden=!data.hasMore;},onState:state=>{more.disabled=state.loading;retry.hidden=!state.error;list.setAttribute('aria-busy',String(state.loading));if(state.loading){lastAppend=!!state.append;status.textContent=state.append?'기록 더 불러오는 중…':'기록 불러오는 중…';if(!state.append){list.replaceChildren();more.hidden=true;}}else if(state.error)status.textContent=state.error;}});
 function reload(){clearTimeout(timer);loader.load(filters);stopLabeling?.updateYear?.();}
 for(const key of ['year','source','category','label','person'])controls[key].addEventListener('change',()=>{filters[key]=key==='year'?(controls[key].value==='all'?null:Number(controls[key].value)):controls[key].value;reload();});
 search.addEventListener('input',()=>{filters.q=search.value;loader.cancel();more.disabled=true;retry.hidden=true;clearTimeout(timer);timer=setTimeout(reload,250);});
 reset.addEventListener('click',()=>{Object.assign(filters,{year:2026,source:'',category:'',label:'',person:'',q:''});search.value='';for(const key of ['year','source','category','label','person'])controls[key].value=String(filters[key]);reload();});
 more.addEventListener('click',()=>loader.load(filters,true));retry.addEventListener('click',()=>loader.load(filters,lastAppend));
 const stopLabeling=installLabeling(labeling,{signal,getYear:()=>filters.year,onCompleted:()=>reload()});
 const dispose=()=>{clearTimeout(timer);loader.cancel();stopLabeling();};signal?.addEventListener('abort',dispose,{once:true});if(!signal?.aborted)loader.load(filters);return dispose;
}
