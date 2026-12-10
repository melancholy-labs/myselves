export function snapshotSection({message='',year,mode,recapSection,section}){
 if(year===null||(year!==undefined&&Number(year)!==2026))return null;
 if(/예전|과거|오래전|진짜\s*원하|어떻게\s*살고/.test(message)&&mode!=='goals')return null;
 const chosen=recapSection||section;
 if(['overview','family','people','events','life'].includes(chosen))return chosen;
 if(mode==='review'||mode==='goals'||/올해.*(?:어땠|정리|회고|돌아)|올\s*한\s*해/.test(message))return 'overview';
 return null;
}
const itemMonth=item=>{
 const value=String(item.date||item.dateLabel||'');
 const iso=value.match(/^(20\d{2})-(0[1-9]|1[0-2])(?:-|$)/);
 if(iso)return `${iso[1]}-${iso[2]}`;
 const korean=value.match(/^(20\d{2})년\s*(1[0-2]|[1-9])월/);
 return korean?`${korean[1]}-${korean[2].padStart(2,'0')}`:null;
};
const explicitMonth=message=>{
 const matches=[...String(message).matchAll(/(?:^|[^\d])(1[0-2]|[1-9])\s*월/g)].map(match=>Number(match[1]));
 const iso=[...String(message).matchAll(/\b20\d{2}-(0[1-9]|1[0-2])(?:\b|-)/g)].map(match=>Number(match[1]));
 const months=[...new Set([...matches,...iso])];return months.length===1?months[0]:null;
};
const identity=item=>item.id||JSON.stringify([item.date,item.dateLabel,item.title,item.summary]);
function flattenedItems(recap){
 const seen=new Set(),result=[];
 for(const item of recap.items||[]){
  const rows=Array.isArray(item.highlights)&&item.highlights.length?item.highlights:[item];
  for(const row of rows){const key=identity(row);if(seen.has(key))continue;seen.add(key);result.push(row);}
 }
 return result;
}
// Cursor queues visit each item once; exhausted buckets are never rescanned.
function* roundRobin(iterables){
 const queue=iterables.map(iterable=>iterable[Symbol.iterator]());
 for(let head=0;head<queue.length;head++){
  const iterator=queue[head],next=iterator.next();
  if(!next.done){yield next.value;queue.push(iterator);}
 }
}
function* spreadAll(groups){
 const keys=[...groups.keys()].filter(Boolean).sort();if(groups.has(null))keys.push(null);
 const monthIterators=keys.map(key=>{
  const categories=new Map();
  for(const item of groups.get(key)){
   const category=item.categories?.[0]||null;
   if(!categories.has(category))categories.set(category,[]);
   categories.get(category).push(item);
  }
  return roundRobin([...categories.values()]);
 });
 yield* roundRobin(monthIterators);
}
// Source-order stable output, month-wide sampling. Selection is not an importance score.
export function selectSnapshotItems(recap,{message='',limit=100,spread=false}={}){
 const all=flattenedItems(recap),month=explicitMonth(message),availableMonths=[...new Set(all.map(itemMonth).filter(Boolean))].sort();
 const eligible=month===null?all:all.filter(item=>Number(itemMonth(item)?.slice(5))===month);
 const chosen=new Set(),groups=new Map();
 for(const item of eligible){const key=itemMonth(item);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
 limit=limit===Infinity?Infinity:Math.max(1,Math.min(1000,Math.floor(Number(limit)||100)));
 if(limit===Infinity&&spread){for(const item of spreadAll(groups))chosen.add(item);}
 else if(eligible.length<=limit&&!spread){eligible.forEach(item=>chosen.add(item));}
 else{
  const months=[...groups.keys()].filter(Boolean).sort();
  const keys=groups.has(null)?[...months,null]:months;
  const selectedByMonth=new Map(keys.map(key=>[key,[]]));
  // Cover each month first, then keep filling to 100 with new categories and spread-out records.
  while(chosen.size<limit){
   let added=false;
   for(const key of keys){
    if(chosen.size>=limit)break;
    const rows=groups.get(key),selected=selectedByMonth.get(key),usedCategories=new Set(selected.flatMap(index=>rows[index].categories||[]));
    const candidates=rows.map((item,index)=>({item,index,novel:(item.categories||[]).filter(category=>!usedCategories.has(category)).length,distance:selected.length?Math.min(...selected.map(prior=>Math.abs(prior-index))):0})).filter(row=>!chosen.has(row.item));
    candidates.sort((a,b)=>b.novel-a.novel||b.distance-a.distance||a.index-b.index);
    const next=candidates[0];if(next){chosen.add(next.item);selected.push(next.index);added=true;}
   }
   if(!added)break;
  }
 }
 const items=spread?[...chosen]:eligible.filter(item=>chosen.has(item));
 return {items,selection:{strategy:limit===Infinity?'all-relevant-records':'month-and-category-sample',limit:limit===Infinity?null:limit,requestedMonth:month,availableMonths,selectedMonths:[...new Set(items.map(itemMonth).filter(Boolean))].sort(),availableRecords:all.length,eligibleRecords:eligible.length,selectedRecords:items.length,undatedRecords:all.filter(item=>!itemMonth(item)).length,note:limit===Infinity?'관련 기록을 모두 포함하며 월과 주제가 교차하도록 배치했습니다. 중요도 순위가 아닙니다.':'월과 주제가 골고루 포함되도록 고른 근거입니다. 중요도 순위나 전체 사건 목록이 아닙니다.'}};
}
export function makeSnapshotEvidence(recap,options={}){
 const {items,selection}=selectSnapshotItems(recap,options);
 const compact=items.map(item=>({id:item.id,title:item.title,date:item.date,dateLabel:item.dateLabel,categories:item.categories,recordType:item.recordType,activityStatus:item.activityStatus,summary:String(item.summary||item.context||'').slice(0,280),...(Number.isFinite(item.score)?{score:item.score,reason:String(item.reason||'').slice(0,200)}:{})}));
 return {answer:recap.summary,evidenceMode:'snapshot',agentVerified:false,sourceLabel:recap.sourceLabel,selection,curatedRecap:{title:recap.title,summary:recap.summary,items:compact,selection},citations:items.map((x,i)=>({id:`recap-${i+1}`,recordId:x.id,title:x.title,date:x.date||x.dateLabel,excerpt:((x.evidence||[]).slice(0,2).map(e=>String(e.quote||'').slice(0,200)).filter(Boolean).join('\n')||String(x.summary||'')).slice(0,320),source:x.evidence?.[0]?.source||'기존 회고 자료'}))};
}

/** Complete evidence for background/chunked annual review; no record-count truncation. */
export const buildAllSnapshotEvidence=(recap,options={})=>makeSnapshotEvidence(recap,{...options,limit:Infinity,spread:true});

export function isAnnualReview({message='',year=2026,mode,liveSearch,recapSection}={}){
 if(liveSearch||Number(year)!==2026||year===null||mode==='goals')return false;
 if(['family','people','life'].includes(recapSection))return false;
 if(recapSection!=='overview'&&/영화|책|독서|농구|수영|문화생활/.test(message)&&!/이벤트|주요.*사건|주요.*장면/.test(message))return false;
 return recapSection==='overview'||/이벤트|주요.*사건|주요.*장면|올해의\s*장면|올\s*한\s*해|올해.*어땠|연말\s*회고|^올해(?:를)?\s*(?:정리|돌아)/.test(message);
}
