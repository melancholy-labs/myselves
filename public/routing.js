const pastWords=/예전|과거|오래전|옛날|지난\s*\d+\s*년|전체\s*기간|모든\s*연도/;
const contextWords=/왜|이유|의미|계기|어떻게\s*(?:달라|변했|변화)|어떤\s*변화|진짜\s*로?\s*원하|뭘\s*하고\s*싶|어떻게\s*살|원하는\s*삶|반복.*(?:고민|바람)|지치|행복|불안|우울|허탈|뿌듯|즐거|느꼈|느낌/;
const aggregateTopic=/영화|문화생활|독서|책|문학|소설|여행|농구|수영|취미|만난\s*사람|사람들|인맥|만남|이벤트|사건|장면/;
const listRequest=/몇|횟수|개수|목록|리스트|전부|모두|정리|보여|나열|어떤|무슨|뭐|얼마나|봤어|읽었어|했어/;
const peopleTopic=/만났?던\s*사람|만난\s*사람|사람들|인맥|만남/;
const eventQuestion=/(?:어떤|무슨|주요한?|큰)\s*(?:일|이벤트|사건)(?:들)?|일들.*(?:있었|했)/;

// Only open annual views for browsing requests, not reflective or future-goal questions.
export function managementForMessage(message,options={}) {
  const currentYear=options.currentYear??2026;
  if(resolveYear(message,options)!==currentYear||contextWords.test(message)||/인생\s*그래프|업다운|굴곡|내년|다음\s*해|감사|고마/.test(message))return null;
  if(/목표/.test(message)&&/얼마나|이뤘|이루었|달성|진행|실천|노력|보여|확인/.test(message))return 'goals';
  if(peopleTopic.test(message)&&listRequest.test(message))return 'people';
  if(eventQuestion.test(message)||/이벤트|사건|장면/.test(message)&&listRequest.test(message))return 'events';
  return null;
}

export function resolveYear(message,{year=2026,currentYear=2026}={}) {
  const years=[...new Set([...message.matchAll(/\b(20\d{2})\s*년?/g)].map(match=>Number(match[1])).filter(value=>value>=2015&&value<=currentYear))];
  if(years.length>1)return null;
  if(years.length===1)return years[0];
  if(/재작년/.test(message))return currentYear-2;
  if(/작년|지난해/.test(message))return currentYear-1;
  if(pastWords.test(message))return null;
  if(/올해|올\s*한\s*해/.test(message))return currentYear;
  return year;
}

export function routeMessage(message,{year=2026,currentYear=2026,section=null}={}) {
  const chosen=resolveYear(message,{year,currentYear});
  const route=(mode,topic=null,queryKind='context')=>({mode,year:chosen,recapSection:chosen===currentYear?topic:null,queryKind});
  if(/목표|내년.*(?:계획|실천)|다음\s*해.*계획/.test(message))return route('goals');
  if(/감사\s*(?:인사|메시지|초안)|고마웠던\s*사람|고마운\s*사람|감사.*(?:보내|전하|쓰|써|초안)/.test(message))return route('thanks','people');
  if(section&&['overview','family','people','events','life'].includes(section))return route('review',section);
  if(/인생\s*그래프|업다운|굴곡/.test(message))return route('review','life');
  // A topic word alone must not divert a question about its meaning into a list/count lookup.
  if(contextWords.test(message))return route('conversation');
  const aggregate=aggregateTopic.test(message)&&listRequest.test(message);
  let topic=section;
  if(!topic){
    if(/인생\s*그래프|업다운|굴곡/.test(message))topic='life';
    else if(/가족|생활/.test(message)&&!/문화생활/.test(message))topic='family';
    else if(peopleTopic.test(message))topic='people';
    else if(/이벤트|사건|장면/.test(message)||eventQuestion.test(message)||aggregate)topic='events';
    else if(/올\s*한\s*해|올해.*(?:어땠|정리|회고|돌아)|연말\s*회고|한\s*해.*정리/.test(message))topic='overview';
  }
  return route(topic?'review':'conversation',topic,aggregate?'aggregate':'context');
}
