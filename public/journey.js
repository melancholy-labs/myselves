import {renderLifeGraph} from './management.js';
import {safeSource} from './stream.js';
export const CHAPTERS=[{id:'overview',label:'올해 개괄'},{id:'family',label:'가족과 생활'},{id:'people',label:'만난 사람들'},{id:'events',label:'올해의 장면'},{id:'life',label:'인생 그래프'}];
export const chapterQuestion=id=>`${CHAPTERS.find(c=>c.id===id)?.label || '올해'} 기록을 함께 살펴보고 내게 어떤 의미였는지 이야기해줘.`;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
export function renderRecap(data,{ask,thanks}){
 const box=el('section',null,'year-card');box.append(el('h4',data.title),el('p',data.summary));const source=el('details');source.append(el('summary','자료 정보'),el('p',data.sourceLabel,'yr-note'));box.append(source);
 if(data.countDefinition)source.append(el('p',data.countDefinition,'yr-note'));
 if(data.works?.length)source.append(el('p',`기록에 남은 작품: ${data.works.map(work=>work.title).join(', ')}`,'yr-note'));
 if(data.provenance?.coverage)source.append(el('p',data.provenance.coverage,'yr-note'));
 if(data.chart){box.append(renderLifeGraph(data));return box;}
 const list=el('div',null,'recap-items');let shown=0;
 const items=Array.isArray(data.items)?data.items:[];
 const more=el('button','기록 더 보기','quiet');more.type='button';
 const append=()=>{for(const item of items.slice(shown,shown+3)){
  const row=el('article',null,'recap-item record-note');const date=el('time',item.dateLabel||item.date||'날짜 미기록','record-date');if(item.date)date.dateTime=item.date;row.append(date,el('h4',item.title,'record-title'),el('p',item.context||item.summary||'본문 없음','record-body'));if(item.categories?.length)row.append(el('p',item.categories.join(' · '),'yr-note'));
  if(Number.isFinite(item.score))row.append(el('p',`회고 해석 ${item.score>0?'+':''}${item.score} · ${item.reason||''}`,'yr-note'));
  const evidence=el('details');evidence.append(el('summary',`기록 근거 · ${(item.evidence||[]).length}개`));
  for(const e of item.evidence||[]){const q=el('blockquote',e.quote);q.append(el('small',e.title||e.source));const url=safeSource(e.url);if(url){const a=el('a','원문');a.href=url;a.target='_blank';a.rel='noopener noreferrer';q.append(a);}evidence.append(q);}row.append(evidence);
  if(item.highlights)for(const h of item.highlights){row.append(el('p',`${h.dateLabel||''} · ${h.title}`,'yr-note'));}
  if(data.section==='people'){const format=el('select');format.setAttribute('aria-label',`${item.title} 감사 초안 형식`);for(const text of ['카카오 메시지','이메일']){const option=el('option',text);option.value=text;format.append(option);}row.append(format);const thank=el('button','감사 초안 만들기','quiet');thank.type='button';thank.addEventListener('click',()=>thanks(item,format.value));row.append(thank);}
  list.append(row);
 }shown+=3;more.hidden=shown>=items.length;};
 more.addEventListener('click',append);append();box.append(list,more);if(!items.length)box.append(el('p','이 주제에 표시할 기록이 없어요.'));return box;
}
