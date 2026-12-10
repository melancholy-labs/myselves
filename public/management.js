import {installRecords} from './records.js';
import {renderGoalCards} from './goal-cards.js';
import {safeSource} from './stream.js';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const yearMonthOf=value=>/^(\d{4}-\d{2})/.exec(String(value||''))?.[1]||'';
const monthLabel=value=>`${value.slice(0,4)}년 ${Number(value.slice(5))}월`;
export const availableMonths=items=>[...new Set(items.flatMap(item=>[item.date,...(item.dates||[])]).map(yearMonthOf).filter(Boolean))].sort((a,b)=>b.localeCompare(a));
export function sortRecords(items,section){return [...items].sort(section==='people'?(a,b)=>(b.recordCount||0)-(a.recordCount||0)||String(a.name||a.title||'').localeCompare(String(b.name||b.title||''),'ko'):(a,b)=>String(b.date||'').localeCompare(String(a.date||'')));}
const monthOf=value=>/^\d{4}-(\d{2})/.exec(String(value||''))?.[1]||'';
export function filterRecords(items,{month='',category='',query='',group=''}={}){
 const needle=query.trim().toLocaleLowerCase();
 return items.filter(item=>(!month||[item.date,...(item.dates||[])].some(date=>(month.length===7?yearMonthOf(date):monthOf(date))===month))&&(!category||(item.categories||[]).includes(category))&&(!group||(group==='family'?item.isFamily:!item.isFamily))&&(!needle||[item.title,item.name,item.summary,item.context,...(item.evidence||[]).map(e=>e.quote)].filter(Boolean).join(' ').toLocaleLowerCase().includes(needle)));
}
export function buildLifePlot(items,year=2026){
 const valid=items.filter(item=>Number.isFinite(item.score));const start=Date.UTC(year,0,1),end=Date.UTC(year,11,31);
 return valid.map((item,index)=>{const date=Date.parse(String(item.date||'')+'T00:00:00Z'),known=Number.isFinite(date),score=Math.max(-5,Math.min(5,item.score));return {...item,score,x:52+(known?Math.max(0,Math.min(1,(date-start)/(end-start))):index/Math.max(1,valid.length-1))*890,y:150-score*26,dateUncertain:!known};});
}
// Retained for compatibility with existing locally saved records; no finance UI reads them.
export function validateFinance(value){
 if(!value||typeof value!=='object')return null;
 const {assets,debts,date}=value;
 if(typeof assets!=='number'||typeof debts!=='number'||!Number.isSafeInteger(assets)||!Number.isSafeInteger(debts)||assets<0||debts<0)return null;
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const parsed=new Date(`${date}T00:00:00Z`);if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return null;
 return {assets,debts,date};
}
function appendEvidence(parent,item){
 if(!item.evidence?.length)return;
 const details=el('details',null,'archive-evidence');details.append(el('summary','기록 근거'));
 for(const source of item.evidence){const quote=el('blockquote',source.quote||'');quote.append(el('small',source.title||source.source||''));const url=safeSource(source.url);if(url){const link=el('a','원문 보기');link.href=url;link.target='_blank';link.rel='noopener noreferrer';quote.append(link);}details.append(quote);}parent.append(details);
}
function recordCard(item,onThanks){
 const note=el('article',null,'archive-note');const meta=el('div',null,'archive-meta');meta.append(el('time',item.dateLabel||item.date||'날짜 미기록'));
 if(Number.isFinite(item.recordCount))meta.append(el('span',`언급 기록 ${item.recordCount}개`,'archive-tag'));
 for(const category of item.categories||[])meta.append(el('span',category,'archive-tag'));
 note.append(meta,el('h3',item.title||item.name||'기록'),el('p',item.context||item.summary||''));appendEvidence(note,item);if(onThanks){const button=el('button','감사 초안 만들기','archive-button');button.type='button';button.addEventListener('click',()=>onThanks(item));note.append(button);}return note;
}
function choice(label,options){const wrapper=el('label',label),select=el('select');for(const [value,text]of options){const option=el('option',text);option.value=value;select.append(option);}wrapper.append(select);return {wrapper,input:select};}
export function renderPeopleThanks(items,onThanks){
 const section=el('section',null,'people-thanks');section.append(el('p','연말에 고마웠던 사람들에게 마음을 전해볼까요?'));
 const choose=el('button','연락할 사람 고르기','archive-button');choose.type='button';choose.setAttribute('aria-expanded','false');
 const form=el('form',null,'people-thanks-form');form.hidden=true;const label=el('label','연락할 사람'),select=el('select');select.required=true;select.setAttribute('aria-label','연락할 사람');
 const prompt=el('option','사람을 선택해주세요');prompt.value='';select.append(prompt);
 const people=(items||[]).filter(item=>typeof item.id==='string'&&item.id);for(const person of people){const option=el('option',person.name||person.title||'이름 미기록');option.value=person.id;select.append(option);}label.append(select);
 const create=el('button','이메일 초안 만들기','archive-button');create.type='submit';create.disabled=!people.length;form.append(label,create,el('small','초안을 확인한 뒤 메일 앱에서 작성할 수 있어요.'));
 choose.disabled=!people.length||typeof onThanks!=='function';choose.addEventListener('click',()=>{form.hidden=!form.hidden;choose.setAttribute('aria-expanded',String(!form.hidden));if(!form.hidden)select.focus();});
 form.addEventListener('submit',event=>{event.preventDefault();const person=people.find(item=>item.id===select.value);if(person&&typeof onThanks==='function')onThanks(person);});section.append(choose,form);return section;
}
function renderRecords(data,section,content,onThanks){
 const items=sortRecords(data.items||[],section);if(section==='people')content.append(renderPeopleThanks(items,onThanks));const months=availableMonths(items);const toolbar=el('div',null,'archive-toolbar');const searchLabel=el('label','검색'),search=el('input');search.type='search';search.placeholder=section==='people'?'이름, 함께한 이야기':'사건, 사람, 장소';searchLabel.append(search);toolbar.append(searchLabel);
 const month=choice('기간',[['','전체'],...months.map(value=>[value,monthLabel(value)])]);if(section!=='people')toolbar.append(month.wrapper);
 const categories=[...new Set(items.flatMap(item=>item.categories||[]))];const category=choice(section==='people'?'관계':'주제',section==='people'?[['','전체'],['others','친구·지인'],['family','가족']]:[['','전체'],...categories.map(c=>[c,c])]);toolbar.append(category.wrapper);
 const reset=el('button','초기화','archive-button');reset.type='button';toolbar.append(reset);
 const monthNav=el('nav',null,'archive-months');monthNav.setAttribute('aria-label','월별 기록');const monthButtons=[];
 for(const value of section==='people'?[]:['',...months]){const button=el('button',value?monthLabel(value):'전체');button.type='button';button.dataset.month=value;button.addEventListener('click',()=>{month.input.value=button.dataset.month;draw();});monthButtons.push(button);monthNav.append(button);}
 const result=el('p',null,'archive-result');result.setAttribute('role','status');const list=el('div',null,'archive-records');
 content.append(el('p',section==='people'?'언급 기록이 많은 순서입니다. 언급 기록 수는 실제 만남 횟수와 다릅니다.':'일상과 가족, 여행, 일, 만남, 취미와 문화생활의 기록입니다.','archive-description'),...(section==='people'?[]:[monthNav]),toolbar,result,list);
 function draw(){
  const found=filterRecords(items,{month:section==='people'?'':month.input.value,query:search.value,...(section==='people'?{group:category.input.value}:{category:category.input.value})});
  monthButtons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.month===month.input.value)));result.textContent=`${found.length}개의 ${section==='people'?'이름·호칭 기록':'기록'}`;list.replaceChildren();
  if(!found.length){list.append(el('p','조건에 맞는 기록이 없습니다. 검색어나 월을 바꿔보세요.','archive-empty'));return;}
  if(section==='people'){const grid=el('div',null,'archive-grid');found.forEach(item=>grid.append(recordCard(item,onThanks)));list.append(grid);return;}
  const groups=new Map();for(const item of found){const key=yearMonthOf(item.date);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
  for(const [key,records]of [...groups].sort(([a],[b])=>b.localeCompare(a))){const group=el('section',null,'archive-month-group');group.append(el('h3',key?monthLabel(key):'날짜 미기록','archive-month-heading'));const grid=el('div',null,'archive-grid');records.forEach(item=>grid.append(recordCard(item)));group.append(grid);list.append(group);}
 }
 search.addEventListener('input',draw);month.input.addEventListener('change',draw);category.input.addEventListener('change',draw);reset.addEventListener('click',()=>{search.value='';month.input.value='';category.input.value='';draw();});draw();
}
function svgNode(tag,attributes={},text){const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value]of Object.entries(attributes))node.setAttribute(key,String(value));if(text!=null)node.textContent=text;return node;}
function renderLife(data,content){
 const points=buildLifePlot(data.items||[],data.provenance?.year||2026);
 content.append(el('p',data.chart?.interpretation||'기록을 바탕으로 만든 주관적인 회고 해석입니다. 실제 감정 측정이 아닙니다.','archive-description'));
 if(!points.length){content.append(el('p','표시할 인생 그래프 기록이 없습니다.','archive-empty'));return;}
 const chart=el('div',null,'archive-chart'),svg=svgNode('svg',{viewBox:'0 0 980 330',role:'group','aria-label':'인생 그래프. 위는 긍정, 아래는 부정, 가운데는 0입니다. 각 점을 선택해 이유를 읽을 수 있습니다.'});
 svg.append(svgNode('rect',{x:52,y:20,width:890,height:130,fill:'#edf6ef'}),svgNode('rect',{x:52,y:150,width:890,height:130,fill:'#faf0ec'}));
 for(const score of [-5,-3,0,3,5]){const y=150-score*26;svg.append(svgNode('line',{x1:52,x2:942,y1:y,y2:y,stroke:score===0?'#789885':'#dce7df','stroke-width':score===0?2:1}),svgNode('text',{x:37,y:y+5,'text-anchor':'end'},score>0?`+${score}`:score));}
 for(let i=0;i<12;i++)svg.append(svgNode('text',{x:52+i*890/11,y:309,'text-anchor':'middle'},`${i+1}월`));
 svg.append(svgNode('polyline',{points:points.map(p=>`${p.x},${p.y}`).join(' '),fill:'none',stroke:'#789d84','stroke-width':2}));
 const detail=el('section',null,'archive-point-detail');detail.setAttribute('aria-live','polite');const pointList=el('div',null,'archive-point-list');pointList.setAttribute('aria-label','그래프의 장면');const buttons=[],dots=[];
 function choose(index){const point=points[index];buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));dots.forEach((dot,i)=>{dot.setAttribute('aria-pressed',String(i===index));dot.lastChild.setAttribute('r',i===index?7:5);});detail.replaceChildren();const score=el('p',`${point.score>0?'+':''}${point.score}`,'archive-score');score.classList.toggle('negative',point.score<0);detail.append(score,el('time',point.dateLabel||point.date||'날짜 미기록'),el('h3',point.title),el('p',point.reason||'기록에 별도의 해석 이유가 없습니다.'));if(point.summary)detail.append(el('p',point.summary,'archive-description'));if(point.dateUncertain)detail.append(el('p','날짜가 불분명해 그래프의 가로 위치는 기록 순서로 표시했습니다.','archive-description'));appendEvidence(detail,point);}
 points.forEach((point,index)=>{const color=point.score<0?'#a24737':'#236852';const dot=svgNode('g',{role:'button',tabindex:0,'aria-label':`${point.dateLabel||point.date||'날짜 미기록'} ${point.title} ${point.score}`,'aria-pressed':'false'});dot.append(svgNode('circle',{cx:point.x,cy:point.y,r:13,fill:'transparent'}),svgNode('circle',{cx:point.x,cy:point.y,r:5,fill:point.dateUncertain?'white':color,stroke:color,'stroke-width':2}));dot.addEventListener('click',()=>choose(index));dot.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();choose(index);}});svg.append(dot);dots.push(dot);const button=el('button');button.type='button';const score=el('span',`${point.score>0?'+':''}${point.score}`,'archive-point-score');score.classList.toggle('negative',point.score<0);const label=el('span');label.append(el('time',point.dateLabel||point.date||'날짜 미기록'),el('strong',point.title));button.append(score,label);button.addEventListener('click',()=>choose(index));buttons.push(button);pointList.append(button);});
 chart.append(svg);const columns=el('div',null,'archive-curve-columns');columns.append(pointList,detail);content.append(chart,columns);choose(0);
}
export function renderLifeGraph(data){const content=el('section',null,'archive-life-inline');renderLife(data,content);return content;}
export const MANAGEMENT_TABS=[['events','이벤트'],['people','사람들'],['goals','목표'],['records','원본 기록']];
export function installManagement({openGoals,thanks}){
 if(!document.querySelector('link[data-management-style]')){const link=el('link');link.rel='stylesheet';link.href='/management.css';link.dataset.managementStyle='';document.head.append(link);}
 const nav=el('nav',null,'management-nav');nav.setAttribute('aria-label','자기관리');document.querySelector('.wordmark').after(nav);
 const dialog=el('dialog',null,'saved-dialog management-dialog archive-dialog');dialog.setAttribute('aria-labelledby','management-title');const head=el('div',null,'saved-header');const heading=el('div');const title=el('h2');title.id='management-title';const coverage=el('p',null,'archive-coverage');heading.append(title,coverage);const close=el('button','대화로 돌아가기','archive-button');close.type='button';head.append(heading,close);const content=el('div',null,'archive-content');dialog.append(head,content);document.body.append(dialog);
 let request=null;close.addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>{request?.abort();request=null;});
 async function open(section,label){
  request?.abort();request=new AbortController();const signal=request.signal;title.textContent=label;coverage.textContent='';content.replaceChildren(el('p','기록 불러오는 중…'));if(!dialog.open)dialog.showModal();
  if(section==='records'){installRecords(content,{signal,onCoverage:text=>{coverage.textContent=text;}});return;}
  try{const response=await fetch(section==='goals'?'/api/goals':`/api/recap?section=${section}`,{signal});if(!response.ok)throw Error('기록을 불러오지 못했습니다.');const data=await response.json();if(signal.aborted)return;coverage.textContent=`${data.provenance?.year||2026}년의 기록${data.provenance?.cutoff?` · ${data.provenance.cutoff} 기준`:''}`;content.replaceChildren();if(section==='goals'){coverage.textContent=`${data.year||2026}년 · Daylines·Notion`;content.append(renderGoalCards(data,{openSaved:typeof openGoals==='function'?()=>{dialog.close();openGoals();}:undefined}));return;}section==='life'?renderLife(data,content):renderRecords(data,section,content,section==='people'&&typeof thanks==='function'?item=>{dialog.close();thanks(item,'이메일');}:null);}
  catch(error){if(signal.aborted)return;content.replaceChildren(el('p',error.message));const retry=el('button','다시 시도','archive-button');retry.type='button';retry.addEventListener('click',()=>open(section,label));content.append(retry);}
 }
 for(const [section,label]of MANAGEMENT_TABS){const button=el('button',label);button.type='button';button.setAttribute('aria-haspopup','dialog');button.addEventListener('click',()=>open(section,label));nav.append(button);}
 const previous=document.querySelector('#open-saved');if(previous)previous.hidden=true;
 return {open(section){const tab=MANAGEMENT_TABS.find(([id])=>id===section);return tab?open(...tab):Promise.resolve();}};
}
