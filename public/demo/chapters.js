/** Year-review chapter cards for the myselves demo (data from /api/year-archive). */

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export const CHAPTERS = [
  {id: 'overview', label: '올 한해 개괄', hint: '올해를 한눈에'},
  {id: 'family', label: '가족과 생활', hint: '일상과 가족'},
  {id: 'people', label: '만난 사람들', hint: '고마웠던 이름들'},
  {id: 'events', label: '이벤트들', hint: '기억에 남은 장면'},
  {id: 'curve', label: '나의 인생그래프', hint: '올라간 날, 내려간 날'},
];

export function chapterNarration(id, archive) {
  if (!archive) return '기록을 아직 불러오지 못했어요. 잠시 뒤 다시 열어볼까요?';
  const year = archive.year || 2026;
  const family = archive.events.filter((e) => e.categories?.includes('일상과 가족'));
  const people = (archive.people || []).filter((p) => p.group === 'named' || p.group === 'family');
  const top = [...people].sort((a, b) => (b.evidence?.length || 0) - (a.evidence?.length || 0)).slice(0, 5);
  const hi = [...(archive.points || [])].sort((a, b) => b.score - a.score)[0];
  const lo = [...(archive.points || [])].sort((a, b) => a.score - b.score)[0];
  if (id === 'overview') {
    return `${year}년 기록을 다시 펼쳐봤어. 이벤트 ${archive.events.length}개, 만난 사람 표기 ${people.length}개, 업다운 장면 ${archive.points.length}개가 남아 있더라. 아래 카드를 눌러보면 가족과 생활, 사람들, 이벤트, 인생그래프를 하나씩 같이 볼 수 있어.`;
  }
  if (id === 'family') {
    const sample = family.slice(0, 3).map((e) => e.title).join(', ');
    return `가족과 생활 쪽만 모아보니 ${family.length}개의 장면이 있어. 예를 들면 ${sample} 같은 날들이지. 올해의 리듬이 여기서 많이 보여.`;
  }
  if (id === 'people') {
    const names = top.map((p) => p.name).join(', ');
    return `올 한해 기록에 자주 남은 이름들을 추려봤어. ${names}… 고마웠던 사람들이 꽤 많네. 원하면 이분들께 감사 메시지 초안도 같이 써볼 수 있어.`;
  }
  if (id === 'events') {
    const recent = [...archive.events].slice(-3).reverse().map((e) => e.title).join('; ');
    return `올해 이벤트는 ${archive.events.length}개야. 최근 장면만 꼽아보면 ${recent}. 더 보고 싶은 달이 있으면 말해줘.`;
  }
  if (id === 'curve') {
    return `인생그래프를 보면, 높은 쪽엔 “${hi?.title || '기쁜 날'}”, 낮은 쪽엔 “${lo?.title || '힘든 날'}”이 있어. 점수는 해석 초안일 뿐이고, 네가 기억하는 높낮이가 더 중요해.`;
  }
  return '어떤 장면부터 볼까?';
}

function tag(cat) {
  return `<span class="yr-tag">${esc(cat)}</span>`;
}

export function renderChapterCard(id, archive) {
  const wrap = document.createElement('div');
  wrap.className = 'year-card';
  wrap.dataset.chapter = id;
  if (!archive) {
    wrap.innerHTML = '<p class="yr-empty">연말 회고 데이터를 불러오지 못했어요.</p>';
    return wrap;
  }
  if (id === 'overview') {
    const counts = {};
    for (const c of archive.categories || []) counts[c] = archive.events.filter((e) => e.categories?.includes(c)).length;
    wrap.innerHTML = `
      <header><p class="yr-kicker">${esc(archive.year)} · ${esc(archive.cutoff)}까지</p>
      <h4>올 한해, 기록으로 다시 읽기</h4>
      <p>이벤트 ${archive.events.length} · 사람 표기 ${(archive.people || []).length} · 업다운 ${archive.points.length}</p></header>
      <div class="yr-grid">${(archive.categories || []).map((c) => `<div class="yr-stat"><strong>${counts[c] || 0}</strong><span>${esc(c)}</span></div>`).join('')}</div>
      <p class="yr-note">아래 주제를 누르면 내가 자료를 보여주며 이야기해 줄게.</p>`;
    return wrap;
  }
  if (id === 'family') {
    const rows = archive.events.filter((e) => e.categories?.includes('일상과 가족')).slice(0, 8);
    wrap.innerHTML = `
      <header><p class="yr-kicker">가족과 생활</p><h4>함께한 일상</h4></header>
      <ul class="yr-list">${rows.map((e) => `<li><time>${esc(e.date_label || e.date)}</time><strong>${esc(e.title)}</strong><span>${esc(e.summary || '').slice(0, 120)}</span></li>`).join('')}</ul>`;
    return wrap;
  }
  if (id === 'people') {
    const rows = [...(archive.people || [])]
      .filter((p) => p.group === 'named' || p.group === 'family')
      .sort((a, b) => (b.evidence?.length || 0) - (a.evidence?.length || 0))
      .slice(0, 10);
    wrap.innerHTML = `
      <header><p class="yr-kicker">만난 사람들</p><h4>기록에 남은 이름들</h4>
      <p>고유 인원수가 아니라 표기·근거 기준이에요.</p></header>
      <ul class="yr-people">${rows.map((p) => `<li><strong>${esc(p.name)}</strong><span>${esc(p.group)} · 근거 ${p.evidence?.length || 0}</span></li>`).join('')}</ul>`;
    return wrap;
  }
  if (id === 'events') {
    const rows = [...archive.events].slice(-10).reverse();
    wrap.innerHTML = `
      <header><p class="yr-kicker">이벤트</p><h4>기억에 남은 장면</h4></header>
      <ul class="yr-list">${rows.map((e) => `<li><time>${esc(e.date_label || e.date)}</time><strong>${esc(e.title)}</strong><div class="yr-tags">${(e.categories || []).map(tag).join('')}</div></li>`).join('')}</ul>`;
    return wrap;
  }
  if (id === 'curve') {
    const points = archive.points || [];
    const w = 320, h = 120, pad = 12;
    const xs = points.map((_, i) => pad + (i / Math.max(1, points.length - 1)) * (w - pad * 2));
    const ys = points.map((p) => {
      const t = (p.score + 5) / 10;
      return h - pad - t * (h - pad * 2);
    });
    const poly = points.map((p, i) => `${xs[i]},${ys[i]}`).join(' ');
    const dots = points.map((p, i) => {
      const color = p.score < 0 ? '#a24737' : '#236852';
      return `<circle cx="${xs[i]}" cy="${ys[i]}" r="3.2" fill="${color}"><title>${esc(p.title)}</title></circle>`;
    }).join('');
    const hi = [...points].sort((a, b) => b.score - a.score)[0];
    const lo = [...points].sort((a, b) => a.score - b.score)[0];
    wrap.innerHTML = `
      <header><p class="yr-kicker">인생그래프</p><h4>올라간 날도, 내려간 날도</h4></header>
      <svg class="yr-curve" viewBox="0 0 ${w} ${h}" role="img" aria-label="한 해 업다운">${`<line x1="${pad}" x2="${w - pad}" y1="${h / 2}" y2="${h / 2}" stroke="#9ab5a2" stroke-width="1"/>`}<polyline fill="none" stroke="#789d84" stroke-width="2" points="${poly}"/>${dots}</svg>
      <div class="yr-curve-meta"><p><span>높은 날</span> ${esc(hi?.title || '—')}</p><p><span>낮은 날</span> ${esc(lo?.title || '—')}</p></div>
      <p class="yr-note">높낮이는 해석 초안이며, 감정 측정값이 아니에요.</p>`;
    return wrap;
  }
  wrap.innerHTML = '<p class="yr-empty">아직 준비된 카드가 없어요.</p>';
  return wrap;
}

export function gratitudeCandidates(archive, limit = 5) {
  if (!archive) return [];
  return [...(archive.people || [])]
    .filter((p) => p.group === 'named' || p.group === 'family')
    .sort((a, b) => (b.evidence?.length || 0) - (a.evidence?.length || 0))
    .slice(0, limit)
    .map((p) => ({
      name: p.name,
      group: p.group,
      evidenceCount: p.evidence?.length || 0,
      sample: (p.evidence?.[0]?.quote || '').slice(0, 140),
    }));
}

export function draftThanksMessage(person, year = 2026) {
  return {
    channel: person.group === 'family' ? '메시지' : '메일',
    subject: `${year}년, 고마웠다는 말`,
    body: `${person.name}에게.\n\n올해 기록을 다시 보다가 네 이름이 자주 남아 있어서 이렇게 적어봐. ${person.sample ? `기억에 남은 장면 중 하나는 이런 쪽이야. “${person.sample}” ` : ''}한 해 동안 함께해 줘서 고마워. 내년에도 좋은 이야기 더 쌓아보자.`,
  };
}
