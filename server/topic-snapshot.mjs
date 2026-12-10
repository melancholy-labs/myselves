import {getRecap} from './recap.mjs';
import {culturalReply} from './culture-reply.mjs';
import {stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const lab = resolve(process.env.AUTORAG_LAB_PATH || fileURLToPath(new URL('../../playground/autorag/',import.meta.url)));
async function sourceFingerprint() {
  const files = ['results/year-recap-2026/events.json','results/people-2026/consolidated.json','results/life-curve-2026/points.json'];
  return (await Promise.all(files.map(async file => { const meta = await stat(resolve(lab,file)); return `${meta.mtimeMs}:${meta.size}`; }))).join('|');
}

const CURRENT_YEAR = 2026;
const labels = {movies:'영화',books:'독서',culture:'문화생활',travel:'여행',basketball:'농구',hobbies:'취미',people:'사람',events:'이벤트'};
const textOf = item => `${item.title || ''} ${item.summary || ''}`;
const brackets = text => [...text.matchAll(/[「『]([^」』]+)[」』]/gu)].map(m => m[1].trim());
const keyOf = text => text.replace(/\s+/gu, '').toLocaleLowerCase();

export function detectTopic({message = '', year, mode} = {}) {
  if (year === null || (year !== undefined && Number(year) !== CURRENT_YEAR)) return null;
  const years = [...message.matchAll(/\b(20\d{2})(?:\s*년)?/gu)].map(m => Number(m[1]));
  if (years.some(value => value !== CURRENT_YEAR) || /작년|지난해|재작년|옛날|예전|지난\s*\d+\s*년/u.test(message)) return null;
  if (mode === 'desired' || /왜|어째서|의미|원하는\s*삶|어떻게\s*살|진짜.*원하|영향|변화|달라|느꼈|느낌|성장/u.test(message)) return null;
  if (!/몇|얼마|횟수|목록|리스트|전부|전체|어떤|무슨|뭘|무엇|보여|정리|알려|나열|봤|보았|읽었|읽은|다녀|했어|했지/u.test(message)) return null;
  if (/농구/u.test(message)) return 'basketball';
  if (/영화/u.test(message)) return 'movies';
  if (/독서|도서|책/u.test(message)) return 'books';
  if (/여행|나들이/u.test(message)) return 'travel';
  if (/문화생활|전시|뮤지컬|연극/u.test(message)) return 'culture';
  if (/취미|수영/u.test(message)) return 'hobbies';
  if (/만난\s*사람|사람.*만났|친구|인맥/u.test(message)) return 'people';
  if (/이벤트|사건|있었던\s*일|올해.*(?:무슨|어떤)\s*일/u.test(message)) return 'events';
  return null;
}

function completedBook(item) {
  // Completion must refer to this record's named work, not an alternative title in its summary.
  return /완독|읽기를?\s*마치|다\s*읽/u.test(item.title || '') ||
    (!/다른|이라는 제목|월간.*일기/u.test(item.summary || '') && /완독|다\s*읽|읽기를?\s*마쳤|끝냈|완료/u.test(item.summary || ''));
}

export function buildTopicSnapshot(options, recap) {
  const topic = detectTopic(options);
  if (!topic || !Array.isArray(recap?.items) || (recap.provenance?.year && recap.provenance.year !== CURRENT_YEAR)) return null;
  const all = recap.items;
  const category = name => all.filter(item => (item.categories || []).includes(name));
  const culture = category('문화생활');
  let items = all;
  if (topic === 'movies') items = culture.filter(item => /영화/u.test(textOf(item)) && !/드라마/u.test(item.title || ''));
  if (topic === 'books') items = culture.filter(item => /『|독서|책을?\s*읽/u.test(textOf(item)));
  if (topic === 'culture') {
    items = culture;
    const specific = /전시|뮤지컬|연극/u.exec(options.message || '')?.[0];
    if (specific && !/문화생활/u.test(options.message || '')) items = items.filter(item=>textOf(item).includes(specific));
  }
  if (topic === 'travel') items = category('여행');
  if (topic === 'hobbies') {
    items = category('취미');
    if (/수영/u.test(options.message || '') && !/취미/u.test(options.message || '')) items = items.filter(item=>/수영/u.test(textOf(item)));
  }
  if (topic === 'basketball') items = all.filter(item => /농구/u.test(textOf(item)));
  if (topic === 'people') items = [...all].sort((a,b) => (b.recordCount || 0) - (a.recordCount || 0));
  const counts = {recordedScenes:items.length};
  let definition = '선별된 기존 회고에 포함된 기록 건수이며, 실제 활동 총횟수가 아닙니다.';
  let answer = `올해 ${labels[topic]} 이야기를 모아봤어. ${items.slice(0,3).map(item=>item.title||item.name).filter(Boolean).join(', ')} 같은 일들이 있었지.`;
  let works = [], unclassified = [];
  if (topic === 'movies' || topic === 'books') {
    const unique = new Map();
    for (const item of items) {
      const titles = topic === 'books' ? [...textOf(item).matchAll(/『([^』]+)』/gu)].map(m=>m[1]) : brackets(item.title || '');
      for (const title of titles) {
        const key = keyOf(title), previous = unique.get(key);
        const status = topic === 'books' ? (completedBook(item) ? 'completed' : 'reading-or-unconfirmed') : (/잠들|보다가|보다\s*멈/u.test(textOf(item)) ? 'partial' : 'viewing-recorded');
        if (!previous) unique.set(key, {title, status, recordIds:[item.id]});
        else { previous.recordIds = [...new Set([...previous.recordIds,item.id])]; if (status === 'completed') previous.status = status; }
      }
    }
    works = [...unique.values()];
    counts.namedWorks = works.length;
    counts.unnamedScenes = items.filter(item => !(topic === 'books' ? /『[^』]+』/u.test(textOf(item)) : brackets(item.title || '').length)).length;
    if (topic === 'books') {
      counts.completedNamedWorks = works.filter(work => work.status === 'completed').length;
      definition = '명시된 책 제목을 중복 제거한 작품 수입니다. 권수와 다르며, 완독이 명시된 제목만 별도로 셉니다. 서로 다른 제목이 같은 책인지는 확인되지 않았습니다.';
      answer = `기록에서 제목을 확인한 책은 ${works.length}종이고, 그중 완독이 명시된 건 ${counts.completedNamedWorks}종이야. 읽던 책과 제목이 불분명한 기록도 있어서 총 독서량으로 단정하진 않을게.`;
    } else {
      unclassified = culture.filter(item => !items.includes(item) && /「[^」]+」/u.test(textOf(item)) && !/드라마|뮤지컬|유튜브|영상|시즌|독서/u.test(textOf(item)));
      counts.unclassifiedScreenRecords = unclassified.length;
      counts.partialNamedWorks = works.filter(work => work.status === 'partial').length;
      definition = '영화임이 명시된 기록에서 확인한 중복 없는 제목 수입니다. 부분 감상도 포함합니다. 영화 여부가 명시되지 않은 작품과 제목 미상·복수 작품 기록 때문에 총 관람편수는 확정할 수 없습니다.';
      answer = `영화라고 명시된 기록에서는 제목 ${works.length}개를 확인했어. 제목 미상 기록과 영화인지 분류되지 않은 작품, 일부만 본 기록이 있어서 올해 본 영화의 총편수는 아직 확정하기 어려워.`;
    }
  }
  if (topic === 'basketball') {
    const months = new Map();
    for (const item of items) {
      const match = (item.title || '').match(/(\d{1,2})월[,\s]*농구한\s*날\s*(\d+)일/u);
      if (match && Number(match[1]) <= 12) {
        const month = Number(match[1]);
        if (months.has(month) && months.get(month).days !== Number(match[2])) return null;
        months.set(month,{month,days:Number(match[2]),recordId:item.id});
      }
    }
    if (months.size) {
      counts.monthlyDays = [...months.values()].sort((a,b)=>a.month-b.month);
      counts.recordedDays = counts.monthlyDays.reduce((sum,item)=>sum+item.days,0);
      definition = '월별 농구한 날 집계의 합계입니다. 경기와 개인 연습을 포함한 날짜 수이며 경기 수가 아닙니다. 개별 이벤트를 더하지 않습니다.';
      answer = `월별 기록을 합치면 농구한 날은 ${counts.recordedDays}일이야. 경기도 하고 개인 연습도 하면서 꾸준히 이어갔네.`;
    }
  }
  if (topic === 'people') {
    counts.namedPeople = new Set(items.map(item=>item.id || item.name)).size;
    definition = '정리된 인물 레코드 수입니다. 가족을 포함하며 실제 만남이 확인되지 않은 언급도 있을 수 있어 실제 만난 사람 총수와 다릅니다. 동명이인/별칭 병합 정확도는 원자료에 따릅니다.';
    answer = `올해는 ${items.slice(0,3).map(item=>item.name||item.title).join(', ')} 같은 사람들과 이야기가 이어졌어. 함께했던 일들을 모아봤어.`;
  }
  if(topic==='movies'||topic==='books')answer=culturalReply({topic,works,items,counts});
  // Inventory covers every match; only quote length is bounded, never the result count.
  const evidenceItems = [...items,...unclassified];
  const citations = evidenceItems.map(item=>({id:item.id,title:String(item.title || item.name || '').slice(0,180),date:item.date || null,dateLabel:item.dateLabel,excerpt:String(item.evidence?.[0]?.quote || item.summary || '').slice(0,180),source:item.evidence?.[0]?.source || '기존 회고 기록',...(item.evidence?.[0]?.url ? {url:item.evidence[0].url} : {})}));
  const cutoff = recap.provenance?.cutoff || recap.stats?.cutoff || null;
  const coverage = recap.provenance?.coverage || '선별된 기존 회고 기록이며 전수 수집을 보장하지 않습니다.';
  const evidence = {answer,evidenceMode:'snapshot',agentVerified:false,sourceLabel:'기존 회고 데이터 집계',topic,year:CURRENT_YEAR,counts,works,memories:items.map(item=>({title:item.title,summary:item.summary,quotes:(item.evidence||[]).map(e=>e.quote)})),unclassifiedRecordIds:unclassified.map(item=>item.id),countDefinition:definition,coverage,cutoff,citations,caveats:[definition,coverage,...(cutoff ? [`기록 기준일: ${cutoff}`] : [])]};
  const card = {type:topic === 'people' ? 'people' : 'events',topic,data:{...recap,title:`2026 ${labels[topic]}`,items,summary:answer,counts,works,unclassifiedItems:unclassified,countDefinition:definition}};
  return {answer,evidence,card};
}

export function createTopicSnapshotReader({loadRecap=getRecap,now=Date.now,cacheMs=5000,fingerprint=loadRecap === getRecap ? sourceFingerprint : null}={}) {
  const cache = new Map();
  return async function getTopicSnapshot(options={}) {
    const topic = detectTopic(options);
    if (!topic) return null;
    const section = topic === 'people' ? 'people' : 'events';
    let entry = cache.get(section);
    if (!entry || now()-entry.at >= cacheMs) {
      const previous = entry;
      entry = {at:now(),promise:null,fingerprint:null};
      entry.promise = Promise.resolve().then(async()=> {
        const stamp = fingerprint ? await fingerprint() : null;
        entry.fingerprint = stamp;
        if (stamp && stamp === previous?.fingerprint) return previous.promise;
        return loadRecap(section);
      });
      cache.set(section,entry);
    }
    try { return buildTopicSnapshot(options,await entry.promise); }
    catch (error) { if (cache.get(section) === entry) cache.delete(section); throw error; }
  };
}
export const getTopicSnapshot = createTopicSnapshotReader();
