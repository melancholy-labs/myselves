// Lexical reading aids only. The original citation remains the source of truth.
const positiveWords=/행복|즐거|재미|뿌듯/u;
const strainWords=/지치|지친|지쳤|허탈|힘들|힘든|힘겨/u;
const caveat='표현이 등장하는 후보 근거일 뿐 감정 상태의 측정, 원인·결과, 에너지 순위가 아니다. 인용·부정·타인의 발언일 수 있으므로 원문의 화자와 맥락을 확인한다. 날짜가 없는 근거는 마지막에 두며, 시간순 배열만으로 반복이나 변화를 단정하지 않는다.';

function dateKey(value){
 if(typeof value!=='string')return null;
 const match=/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
 if(!match)return null;
 const month=Number(match[2]||1),day=Number(match[3]||1);
 if(month<1||month>12||day<1||day>31)return null;
 const full=`${match[1]}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
 const parsed=new Date(`${full}T00:00:00Z`);
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===full?full:null;
}

export function withEvidenceThemes(evidence){
 const source=evidence&&typeof evidence==='object'?evidence:{};
 const citations=Array.isArray(source.citations)?source.citations:[];
 const seen=new Set();
 const references=citations.filter(citation=>{
  if(!citation||typeof citation.id!=='string'||!citation.id.trim()||seen.has(citation.id))return false;
  seen.add(citation.id);return true;
 });
 const matches=pattern=>references.filter(citation=>typeof citation.excerpt==='string'&&pattern.test(citation.excerpt)).map(citation=>citation.id);
 const chronology=references.map((citation,index)=>({id:citation.id,date:dateKey(citation.date),index}))
  .sort((a,b)=>a.date===b.date?a.index-b.index:a.date===null?1:b.date===null?-1:a.date.localeCompare(b.date))
  .map(reference=>reference.id);
 return {...source,comparison:{positiveMentions:matches(positiveWords),strainMentions:matches(strainWords),chronology,caveat}};
}
