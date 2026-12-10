const reactions=[
 {pattern:/공감|인상[적깊]|마음에\s*남|여운/,score:3},
 {pattern:/재미있|재밌|근사했|좋았/,score:2},
];
/** Use the user's linked words, never infer a favourite from frequency or a title. */
export function culturalReply({topic,works,items,counts}){
 const book=topic==='books',kind=book?'책':'영화',mark=title=>book?`『${title}』`:`「${title}」`;
 const named=works.length;
 const opening=book
  ?`올해는 읽던 책까지 ${named}개 작품이 기록에 남아 있어.`
  :`올해 영화는 ${named}편 정도가 이름까지 남아 있어${counts.unnamedScenes?' — 제목 없이 영화 본 날도 있었고.':'.'}`;
 if(!named)return `올해 ${kind}를 ${book?'읽은':'본'} 기록은 있는데, 제목이 남아 있지 않네. 남겨둔 이야기를 같이 볼까?`;
 const candidates=works.map(work=>{
  const linked=items.filter(item=>work.recordIds.includes(item.id));
  const quotes=linked.flatMap(item=>(item.evidence||[]).map(e=>String(e.quote||'')));
  const ranked=quotes.map(quote=>({quote,score:reactions.find(r=>r.pattern.test(quote))?.score||0})).filter(x=>x.score>0&&!/작가/.test(x.quote)&&!/재미없|재미있지\s*않|좋지\s*않|공감하지\s*않/.test(x.quote)).sort((a,b)=>b.score-a.score);
  return {work,...ranked[0]};
 }).filter(x=>x.quote).sort((a,b)=>b.score-a.score);
 const chosen=candidates.slice(0,2);
 const sentences=chosen.map(({work,quote})=>{
  const concise=quote.replace(/^\s*-\s*/,'').replace(work.title,'').replace(/\(\d{1,2}\/\s*\d{1,2}[^)]*\)/g,'').replace(/^\s*[-:→]+\s*/,'').replace(/\s+/g,' ').trim();
  return `${mark(work.title)}에는 “${concise.length>110?concise.slice(0,107)+'…':concise}”라고 남겼더라.`;
 });
 const examples=works.filter(work=>!chosen.some(c=>c.work.title===work.title)).slice(0,chosen.length?1:3);
 if(!chosen.length)sentences.push(`${examples.map(w=>mark(w.title)).join(', ')} 같은 작품들이 있어.`);
 else if(examples.length)sentences.push(`${mark(examples[0].title)}도 ${book?'읽던':'보던'} 작품 중 하나야.`);
 return [opening,...sentences].join(' ');
}
