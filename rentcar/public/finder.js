// 첫 화면: 4가지 조건으로 차 3대 추천, 예산별·인기 차종, 마지막 상담 버튼과 모바일 하단 버튼
import { CARS, ESTIMATE } from './catalog.js';
import { FINDER, POPULAR, budgetRange, matchCars } from './match.js';
import { $, carImg, condLabel, esc, manwon, openForm, store, track, won } from './common.js';

const IDS = { budget: 'fd-budget', body: 'fd-body', origin: 'fd-origin', contract: 'fd-contract' };
const PAINT = ['#111827', '#65a30d', '#6b7280'];
const cond = ESTIMATE.defaults;
const saved = store.get('finder') || {};
for (const [k, id] of Object.entries(IDS)) {
  $(id).innerHTML = FINDER[k].map(x => `<option>${x}</option>`).join('');
  if (FINDER[k].includes(saved[k])) $(id).value = saved[k];
}
const readFinder = () => Object.fromEntries(Object.entries(IDS).map(([k, id]) => [k, $(id).value]));
const leaseNote = f => (f.contract === '리스' ? ' 리스를 고르셨지만 금액은 장기렌트 기준 추정치예요. 리스 금액은 상담에서 나란히 비교해 드려요.' : '');
const isOver = (p, f) => { const r = budgetRange(f.budget); return Boolean(r && p.est.monthly > r[1]); };

let shown = null;
function drawMatch(f) {
  const r = matchCars(f, cond); shown = { f, r };
  const parts = [f.budget !== '상관없어요' && f.budget, f.body !== '상관없어요' && f.body, f.origin !== '상관없어요' && f.origin, f.contract !== '아직 모름' && f.contract].filter(Boolean);
  $('match-sub').textContent = `${parts.length ? `${parts.join(' · ')} 조건` : '모든 차'}에서 골랐어요. ${condLabel(cond)} 기준 예상 금액이에요.`;
  $('match-guard').innerHTML = r.over
    ? `<div class="guard warn"><b>${esc(f.budget)} 안에 드는 차가 없어요.</b><p>예산에 가장 가까운 차를 보여 드려요. 선납금을 늘리거나 차 종류를 바꾸면 낮아질 수 있어요. 상담에서 예산에 맞는 방법을 같이 찾아 드려요.</p></div>` : '';
  $('match-cards').innerHTML = r.picks.length ? r.picks.map((p, i) => {
    const c = CARS[p.selection.car]; const over = isOver(p, f);
    return `<article class="card"><div class="pic">${carImg(p.selection.car, c.shape, PAINT[i % PAINT.length], p.q.car)}</div>
      <div><h3>${esc(p.q.car)}</h3><p class="trim">${esc(p.q.engine)} ${esc(p.q.trim)}</p></div>
      <ul class="whys">${p.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
      <div class="est"><div class="est-main"><small>예상 월 납입금${over ? ' <b class="over">예산 초과</b>' : ''}</small><div class="big">${manwon(p.est.monthly)}</div></div>
        <dl class="est-lines"><div><dt>차량 가격</dt><dd>${won(p.q.sum)}</dd></div><div><dt>선납금 ${cond.prepayPct}%</dt><dd>${won(Math.round(p.est.prepay))}</dd></div><div><dt>계약 기간 총 납입액</dt><dd>${won(Math.round(p.est.total))}</dd></div></dl>
        <small class="est-note">${condLabel(cond)} 추정치 · 확정 견적 아님</small></div>
      <button class="go" data-mpick="${i}">이 차로 상담 신청</button><a class="link" href="/cars?sel=${encodeURIComponent(JSON.stringify(p.selection))}">트림·옵션 바꿔 보기</a></article>`;
  }).join('') : '<p>조건에 맞는 차를 가격표에서 찾지 못했어요. 조건을 바꾸거나 상담에서 찾아 드릴게요.</p>';
  $('match-fine').textContent = `금액은 제조사·판매사가 공개한 차량 가격으로 계산한 비교용 추정치이고, 실제 견적은 상담에서 확정돼요. 세제혜택과 전기차 보조금은 빼지 않았어요.${leaseNote(f)}`;
  $('match').hidden = false;
}

function finderPrefill(f) {
  return { ...(f.budget !== '상관없어요' && { monthlyBudget: f.budget }), contractType: f.contract, term: `${cond.months}개월`, km: '2만 km', prepayPlan: '선납금 10% 가능' };
}
function openMatch(i) {
  const { f, r } = shown; const list = r.picks.map(p => p.selection);
  const p = r.picks[Math.max(0, i)];
  openForm({
    summary: `${p.q.car} ${p.q.engine} ${p.q.trim}, ${condLabel(cond)} 조건 예상 월 ${manwon(p.est.monthly)}`,
    car: { selection: p.selection }, entry: 'quote', estimate: { ...cond }, picks: list, picked: i, finder: f, prefill: finderPrefill(f),
  });
}

$('finder').addEventListener('submit', e => {
  e.preventDefault();
  const f = readFinder(); store.set('finder', f);
  track('finder_search', f);
  drawMatch(f); $('match').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
$('match').addEventListener('click', e => { const b = e.target.closest('[data-mpick]'); if (b) openMatch(Number(b.dataset.mpick)); });
$('match-go').addEventListener('click', () => openMatch(-1));
if (saved.budget) drawMatch(readFinder());

/* 예산별 추천: 탭마다 같은 계산으로 3대 */
const BUDGETS = FINDER.budget.filter(b => budgetRange(b) && budgetRange(b)[0] === 0);
function miniCard(p, href) {
  const c = CARS[p.selection.car];
  return `<a class="mini" href="${href}"><div class="pic">${carImg(p.selection.car, c.shape, '#6b7280', p.q.car)}</div><b>${esc(p.q.car)}</b><small>${esc(p.q.engine)} ${esc(p.q.trim)}</small><span>예상 월 <strong>${manwon(p.est.monthly)}</strong></span></a>`;
}
const carLink = sel => `/cars?sel=${encodeURIComponent(JSON.stringify(sel))}`;
let budIdx = 2;
function drawBudget() {
  $('bud-tabs').innerHTML = BUDGETS.map((b, i) => `<button type="button" data-bud="${i}" aria-pressed="${i === budIdx}">${b.replace(' 이하', '')}</button>`).join('');
  $('bud-cards').innerHTML = matchCars({ budget: BUDGETS[budIdx] }, cond).picks.map(p => miniCard(p, carLink(p.selection))).join('');
}
$('bud-tabs').addEventListener('click', e => { const b = e.target.closest('[data-bud]'); if (!b) return; budIdx = Number(b.dataset.bud); drawBudget(); $('bud-tabs').querySelector(`[data-bud="${budIdx}"]`).focus(); });
drawBudget();

/* 인기 차종: 기본 트림 기준 */
$('pop-cards').innerHTML = POPULAR.slice(0, 6).map(key => {
  const r = matchCars({}, cond, 99).picks.find(p => p.selection.car === key);
  return r ? miniCard(r, carLink(r.selection)) : '';
}).join('');

/* 마지막 상담 버튼과 모바일 하단 버튼: 차를 못 정해도 신청할 수 있어요 */
function openGeneral() {
  const f = store.get('finder');
  if (shown?.r.picks.length) return openMatch(-1);
  openForm({ summary: '차종은 상담하면서 정해요. 고르신 조건을 상담사가 보고 연락드려요.', car: { model: '차종 상담' }, finder: f, prefill: f ? finderPrefill(f) : {} });
}
$('final-go').addEventListener('click', openGeneral);
$('stick-go').addEventListener('click', openGeneral);
// 하단 버튼은 첫 화면을 지나면 보이고, 입력 중이거나 신청서가 열려 있거나 마지막 상담 칸이 보이면 숨깁니다.
const stick = { pastHero: false, finalSeen: false, typing: false };
const drawStick = () => { $('stick').hidden = !stick.pastHero || stick.finalSeen || stick.typing || $('dlg').open; };
new IntersectionObserver(([x]) => { stick.pastHero = !x.isIntersecting; drawStick(); }).observe($('finder'));
new IntersectionObserver(([x]) => { stick.finalSeen = x.isIntersecting; drawStick(); }).observe($('fin-t'));
document.addEventListener('focusin', e => { stick.typing = e.target.matches('input, textarea, select'); drawStick(); });
document.addEventListener('focusout', () => { stick.typing = false; setTimeout(drawStick, 50); });
new MutationObserver(drawStick).observe($('dlg'), { attributes: true, attributeFilter: ['open'] });
