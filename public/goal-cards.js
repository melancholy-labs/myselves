import {safeSource} from './stream.js';
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=String(text);if(cls)node.className=cls;return node;};
export const GOAL_KINDS={declaration:'목표',effort:'목표를 위한 노력',planned:'계획',ambiguous:'확인 필요'};
export function goalEvidence(goal,kind=''){
 return (Array.isArray(goal?.evidence)?goal.evidence:[]).filter(row=>row&&Object.hasOwn(GOAL_KINDS,row.kind)&&(!kind||row.kind===kind)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
}
export function renderGoalCards(data,{openSaved}={}){
 const content=el('section',null,'goal-evidence-view');
 const tools=el('div',null,'goal-view-tools');tools.append(el('p','Daylines·Notion에서 목표와 연결된 기록을 모았어요.','archive-description'));
 if(typeof openSaved==='function'){const saved=el('button','직접 적은 목표','archive-button');saved.type='button';saved.addEventListener('click',openSaved);tools.append(saved);}content.append(tools);
 const goals=Array.isArray(data?.goals)?data.goals:[];
 if(!goals.length){content.append(el('p',data?.configured?'아직 연결된 목표가 없어요.':'등록된 목표가 없어요. 목표를 설정하면 관련 기록을 모아볼 수 있어요.','archive-empty'));return content;}
 const list=el('div',null,'goal-evidence-list');
 for(const goal of goals){
  const card=el('article',null,'archive-note goal-note');card.append(el('h3',goal.title||'목표'));if(goal.description)card.append(el('p',goal.description,'goal-description'));
  const records=goalEvidence(goal),counts=new Map(Object.keys(GOAL_KINDS).map(kind=>[kind,records.filter(row=>row.kind===kind).length]));
  const tabs=el('div',null,'goal-kind-filters');tabs.setAttribute('role','group');tabs.setAttribute('aria-label',`${goal.title||'목표'} 기록 종류`);
  const recordList=el('div',null,'goal-records');const more=el('button','기록 더 보기','archive-button goal-more');more.type='button';const buttons=[];let kind='',shown=3;
  function draw(){const rows=goalEvidence(goal,kind);buttons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.kind===kind)));recordList.replaceChildren();
   if(!rows.length)recordList.append(el('p','이 분류로 연결된 기록이 아직 없어요.','goal-empty'));
   for(const row of rows.slice(0,shown)){const entry=el('section',null,'goal-record');const meta=el('div',null,'archive-meta');meta.append(el('time',row.date||'날짜 미기록'),el('span',row.source||'출처 미기록'),el('span',GOAL_KINDS[row.kind],'archive-tag'));entry.append(meta);if(row.title)entry.append(el('h4',row.title));entry.append(el('blockquote',row.excerpt||''));const url=safeSource(row.url);if(url){const link=el('a','원문 보기');link.href=url;link.target='_blank';link.rel='noopener noreferrer';entry.append(link);}recordList.append(entry);}
   more.hidden=rows.length<=shown;
  }
  for(const [value,label] of [['',`전체 ${records.length}`],...Object.entries(GOAL_KINDS).filter(([key])=>counts.get(key)>0).map(([key,label])=>[key,`${label} ${counts.get(key)}`])]){const button=el('button',label);button.type='button';button.dataset.kind=value;button.addEventListener('click',()=>{kind=value;shown=3;draw();});buttons.push(button);tabs.append(button);}
  more.addEventListener('click',()=>{shown+=6;draw();});card.append(tabs,recordList,more);draw();list.append(card);
 }
 content.append(list,el('p','연결된 기록 수를 보여주며, 목표 달성률을 뜻하지는 않아요.','goal-coverage'));
 return content;
}
