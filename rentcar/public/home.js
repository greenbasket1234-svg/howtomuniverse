import { CARS, ESTIMATE, budgetFitOptions, estimate, parseBudget, parseMonthlyBudget, prefillFromTalk, quote } from './catalog.js';
import { compareCars } from './fuel-data.js';
import { decodeResult, encodeResult, iga, resultText, verdict } from './result.js';
import { $, carImg, condControls, condLabel, esc, fuelLines, kmText, leadKm, manwon, openForm, openShare, post, rankRows, stageCar, store, track, won } from './common.js';

const EXAMPLES = ['쏘렌토, 연 2만 km면 가솔린이 나아요, 하이브리드가 나아요?', '아이 둘에 캠핑을 자주 가요. 4,500만 원 안쪽으로요', '가족 4명, 월 50만 원 이하 SUV', '선납금이랑 보증금은 뭐가 달라요?'];
const PAINT = ['#111827', '#65a30d', '#6b7280'];
const pick = (car, eng, trim, opt, why) => ({ selection: { car, eng, trim, seat: 0, awd: 0, col: 0, opt }, why });
const EXAMPLE = {
  needs: [EXAMPLES[1]], example: true,
  reply: '예시 결과예요. 네 식구와 캠핑 짐을 생각해서 실내가 넓은 차로 골랐어요.',
  picks: [
    pick('carnival', 0, 0, [], '뒷문이 옆으로 열려 아이들이 타고 내리기 쉽고, 캠핑 짐 싣기도 넉넉해요.'),
    pick('palisade', 0, 0, [], '3열까지 있는 큰 SUV라 가족과 캠핑 짐을 함께 싣기 좋아요.'),
    pick('torres', 1, 1, [], '하이브리드라 기름값 부담이 적고, 셋 중 크기가 작아 평소 주차가 편해요.'),
  ],
};
let s = store.get('ai') || EXAMPLE;
if (!s.picks?.every(p => quote(p.selection))) s = EXAMPLE;
let cond = { ...ESTIMATE.defaults, ...(store.get('cond') || {}) };
if (!estimate(1000, cond)) cond = { ...ESTIMATE.defaults };
// 공유받은 결과(?r=)로 들어오면 그 차와 조건을 그대로 보여줍니다. 보낸 사람이 적은 말은 주소에 없습니다.
const shared = decodeResult(new URLSearchParams(location.search).get('r'));
if (shared) { s = { needs: [], mode: shared.mode, go: '', picks: shared.picks, reply: '공유받은 결과예요. 조건을 바꿔 보거나, 궁금한 걸 이어서 물어보세요.' }; cond = shared.cond; }
let busy = false;

/* 첫 화면 대표 차량. 사진이 깨끗하고 색과 차급이 다른 차로 골라 차례로 보여줍니다. 매주 월요일 0시(한국 시간)에 다음 묶음으로 넘어갑니다. */
const LINEUPS = [
  ['sonata', 'kona', 'carnival', 'g70', 'ev3', 'niro'],
  ['seltos', 'palisade', 'k5', 'ev9', 'gv80', 'tucson'],
  ['ev6', 'k8', 'ioniq9', 'avante', 'staria', 'ev5'],
];
const FIRST_MONDAY = Date.parse('2026-12-21T00:00:00+09:00');
const week = Math.max(0, Math.floor((Date.now() - FIRST_MONDAY) / (7 * 864e5)));
const SHOW = LINEUPS[week % LINEUPS.length];
const SHOW_MS = 5000;
/* 첫 차도 방문할 때마다 달라집니다. */
const show = { at: Math.floor(Math.random() * SHOW.length), timer: 0, swap: 0, stopped: matchMedia('(prefers-reduced-motion: reduce)').matches, held: false, seen: true };

/** 금액은 추천 결과와 같은 식으로 계산합니다. */
function drawShow() {
  const id = SHOW[show.at];
  const selection = { car: id, eng: 0, trim: 0, seat: 0, awd: 0, col: 0, opt: [] };
  const q = quote(selection); if (!q) return;
  const base = ESTIMATE.defaults;
  $('show').href = `/cars?sel=${encodeURIComponent(JSON.stringify(selection))}`;
  $('show').innerHTML = `${stageCar(id, CARS[id].shape, '#6b7280', q.car)}
    <span class="show-tag"><span><b>${q.car}</b><small>${condLabel(base)}</small></span><span><small>예상 월</small><strong>${manwon(estimate(q.sum, base).monthly)}</strong></span></span>`;
  $('show').classList.remove('out');
  $('show').hidden = false;
  $('turn').querySelectorAll('[data-show]').forEach((b, i) => b.setAttribute('aria-current', i === show.at));
}

/** 다음 사진을 먼저 받아 둔 뒤 바꿔서 빈 무대가 보이지 않게 합니다. */
function turnShow(to) {
  clearTimeout(show.timer); const mine = ++show.swap; const id = SHOW[to];
  const box = document.createElement('div'); box.innerHTML = carImg(id, CARS[id].shape, '#6b7280', '');
  const img = box.querySelector('img'); if (img) img.loading = 'eager';
  (img ? img.decode().catch(() => {}) : Promise.resolve()).then(() => {
    if (mine !== show.swap) return;
    $('show').classList.add('out');
    setTimeout(() => { if (mine !== show.swap) return; show.at = to; drawShow(); waitShow(); }, 260);
  });
}

function waitShow() {
  clearTimeout(show.timer);
  if (show.stopped || show.held || !show.seen || document.hidden) return;
  show.timer = setTimeout(() => turnShow((show.at + 1) % SHOW.length), SHOW_MS);
}

function startShow() {
  $('turn').innerHTML = `${SHOW.map((id, i) => `<button type="button" data-show="${i}" aria-label="${CARS[id].name} 보기"></button>`).join('')}<button type="button" class="hold" id="hold"></button>`;
  const label = () => { $('hold').textContent = show.stopped ? '자동 넘기기' : '멈추기'; };
  label(); drawShow(); waitShow();
  $('turn').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'hold') { show.stopped = !show.stopped; label(); waitShow(); } else turnShow(Number(b.dataset.show));
  });
  // 보고 있거나 누르려는 순간에는 넘기지 않습니다.
  for (const [on, held] of [['pointerenter', true], ['pointerleave', false], ['focusin', true], ['focusout', false]]) {
    $('show').addEventListener(on, e => { if (e.pointerType === 'touch') return; show.held = held; waitShow(); });
  }
  document.addEventListener('visibilitychange', waitShow);
  new IntersectionObserver(([x]) => { show.seen = x.isIntersecting; waitShow(); }).observe($('show'));
}

const sayNeeds = () => s.needs.join(' / ');

/** 예산 가드레일: 말한 예산과 추정치를 대조해 솔직하게 알려줍니다. */
function budgetNotice(rows) {
  const text = sayNeeds();
  const monthlyBudget = s.example ? null : parseMonthlyBudget(text);
  const priceBudget = s.example ? null : parseBudget(text);
  const notes = [];
  if (monthlyBudget && rows.length) {
    const cheapest = rows.reduce((a, b) => (a.est.monthly < b.est.monthly ? a : b));
    if (cheapest.est.monthly > monthlyBudget) {
      const over = cheapest.est.monthly - monthlyBudget;
      const fits = budgetFitOptions(cheapest.q.sum, cond, monthlyBudget);
      notes.push(`<div class="guard warn"><b>월 ${monthlyBudget}만 원 예산을 넘는 견적이에요.</b>
        <p>가장 낮은 ${cheapest.q.car}도 ${condLabel(cond)} 조건 추정 월 ${manwon(cheapest.est.monthly)}로, 예산보다 월 ${manwon(over)} 높아요. 예산 안에 든다고 말하지 않을게요.</p>
        ${fits.length ? `<p class="guard-t">이렇게 바꾸면 낮아져요</p><ul>${fits.map(f => `<li>${f.label} 월 ${manwon(f.est.monthly)}${f.fits ? ' <b class="ok">예산 안</b>' : ''}</li>`).join('')}<li>한 급 작은 차로 바꾸면 <a href="/cars">직접 골라 보기</a></li></ul>` : ''}</div>`);
    } else {
      notes.push(`<div class="guard ok"><b>월 ${monthlyBudget}만 원 예산 안에 드는 차가 있어요.</b><p>${condLabel(cond)} 조건 추정 기준이에요. 조건을 바꾸면 다시 계산해요.</p></div>`);
    }
  }
  if (priceBudget && rows.length) {
    const over = rows.filter(r => r.q.sum > priceBudget);
    if (over.length) notes.push(`<div class="guard warn"><b>차량 가격 ${won(priceBudget)} 예산을 넘는 차가 ${over.length}대 있어요.</b><p>${over.map(r => `${r.q.car} ${won(r.q.sum)}`).join(', ')}예요. 옵션을 빼거나 낮은 트림으로 바꾸면 낮아져요.</p></div>`);
  }
  return notes.join('');
}

const GO = { check: '받은 견적서 점검하기', cars: '옵션까지 직접 고르기', fuel: '여러 차 연료비 비교하기' };
/** 마지막 질문을 크게, 앞서 물은 말은 작게 보여줍니다. */
function showAsked(needs) {
  $('asked').textContent = needs.length > 1 ? `앞에서 물은 말: ${needs.slice(0, -1).join(' / ')}` : '';
  $('said').hidden = !needs.length; $('said').textContent = needs.at(-1) || '';
}

let versus = [];
/** 비교 답. 문장 속 숫자와 결론은 모두 계산 결과로 만듭니다. */
function versusHtml() {
  const list = s.picks.map(p => p.selection); const v = verdict(list, cond); const { label } = v; versus = v.rows; const [a, b] = versus;
  const head = v.tie ? `연 ${kmText(cond.km)}면 <em>${label(a)}</em>, <em>${label(b)}</em>의 부담이 거의 같아요` : `연 ${kmText(cond.km)}면 <em>${iga(label(a))}</em> ${versus.length > 2 ? '2위보다 ' : ''}<span class="nb">월 ${manwon(v.gap)}</span> 덜 들어요`;
  const byKm = a.fuel ? `<div class="bykm" role="group" aria-label="거리별로 가장 유리한 차">${[10000, 20000, 30000, 40000].map(km => `<button type="button" data-cond="km" data-val="${km}" aria-pressed="${km === cond.km}"><span>연 ${kmText(km)}</span>${label(v.of(compareCars(list, { ...cond, km })[0]))}</button>`).join('')}</div>` : '';
  const ev = versus.some(r => r.type === 'ev') ? ' 전기차 보조금은 빼지 않았어요.' : '';
  return `<div class="verdict"><h3>${head}</h3><p>${v.line}</p>${byKm}<small>숫자는 AI가 짐작하지 않고 가격표, 공인 연비, 전국 평균 유가로 계산했어요. ${condLabel(cond)} 조건의 비교용 추정치예요.${ev}</small></div><ol class="rank">${rankRows(versus)}</ol>`;
}

const bestName = selection => { const q = quote(selection); return `${q.car} ${q.engine} ${q.trim}`; };
function draw() {
  showAsked(s.needs);
  $('say').textContent = s.reply;
  // AI가 상담에 필요한 조건을 하나만 이어서 묻습니다. 답하지 않아도 계속 쓸 수 있어요.
  $('say-ask').textContent = s.ask || ''; $('say-ask').hidden = !s.ask; $('m').placeholder = s.ask ? '답을 적거나 다른 걸 물어보세요' : '예: 3만 km 타면요?';
  $('cond').innerHTML = condControls(cond);
  const compare = s.mode === 'compare';
  $('condbox').hidden = !s.picks.length; $('cards').hidden = $('compare').hidden = compare || !s.picks.length;
  $('versus').innerHTML = compare ? versusHtml() : GO[s.go] ? `<a class="go goto" href="/${s.go}">${GO[s.go]}</a>` : '';
  // 다음에 할 일: 상담 신청과 공유. 예시 화면이나 다른 화면으로 안내한 답에는 띄우지 않습니다.
  const best = compare ? versus[0].selection : s.picks[0]?.selection;
  $('next').hidden = Boolean(s.example || s.go === 'check'); $('next-share').hidden = !best;
  $('next-car').textContent = s.picks.length > 1 ? `위 ${s.picks.length}대를 모두 상담사에게 보내요. 마음에 드는 차가 있으면 신청서에서 골라 주세요.` : best ? `${bestName(best)} 기준으로 신청해요.` : '차를 아직 못 정했어도 괜찮아요. 물어보신 내용을 상담사가 보고 연락드려요.';
  if (compare) { $('guard').innerHTML = $('cards').innerHTML = $('compare').innerHTML = ''; return; }
  const rows = s.picks.map(p => { const q = quote(p.selection); return { p, q, est: estimate(q.sum, cond) }; });
  $('guard').innerHTML = budgetNotice(rows);
  const maxTotal = Math.max(...rows.map(r => r.est.total), 1);
  const monthlyBudget = s.example ? null : parseMonthlyBudget(sayNeeds());
  $('cards').innerHTML = rows.map(({ p, q, est }, i) => {
    const c = CARS[p.selection.car];
    const over = monthlyBudget && est.monthly > monthlyBudget;
    return `<article class="card"><div class="pic">${carImg(p.selection.car, c.shape, PAINT[i % PAINT.length], q.car)}</div>
      <div><h3>${q.car}</h3><p class="trim">${q.engine} ${q.trim}</p></div>${p.why ? `<p class="why">${esc(p.why)}</p>` : ''}
      <div class="est">
        <div class="est-main"><small>예상 월 납입금${over ? ` <b class="over">예산 초과</b>` : ''}</small><div class="big">${manwon(est.monthly)}</div></div>
        <div class="bar" role="img" aria-label="계약 기간 총 납입액 ${won(Math.round(est.total))}"><i style="width:${Math.max(8, est.total / maxTotal * 100)}%"></i></div>
        <dl class="est-lines">
          <div><dt>계약 기간 총 납입액</dt><dd>${won(Math.round(est.total))}</dd></div>
          <div><dt>선납금 ${cond.prepayPct}%</dt><dd>${est.prepay ? won(Math.round(est.prepay)) : '없음'}</dd></div>
          ${est.deposit ? `<div><dt>보증금 ${cond.depositPct}% (만기 반환)</dt><dd>${won(Math.round(est.deposit))}</dd></div>` : ''}
          <div><dt>차량 가격</dt><dd>${won(q.sum)}</dd></div>
          ${fuelLines(p.selection, cond.km, est.monthly)}
        </dl>
        <small class="est-note">${condLabel(cond)} 추정치</small>
      </div>
      <details><summary>가격 구성 보기</summary><dl>${q.lines.map(l => `<div><dt>${l[0]}</dt><dd>${l[1] ? won(l[1]) : '포함'}</dd></div>`).join('')}</dl></details>
      <button class="go" data-pick="${i}">이 차로 상담 신청</button><a class="link" href="/cars?sel=${encodeURIComponent(JSON.stringify(p.selection))}">옵션 바꾸기</a></article>`;
  }).join('');
  $('compare').innerHTML = rows.length > 1 ? `<h3>총비용으로 비교하면</h3><div class="cmp">${[...rows].sort((a, b) => a.est.total - b.est.total).map(({ q, est }) =>
    `<div class="cmp-row"><span>${q.car}</span><div class="bar"><i style="width:${Math.max(8, est.total / maxTotal * 100)}%"></i></div><b>${won(Math.round(est.total))}</b><small>월 ${manwon(est.monthly)}</small></div>`).join('')}</div>
    <p class="fine">월 납입금만 보면 선납금·기간 차이로 실제 총액이 달라져요. 같은 조건(${condLabel(cond)})으로 맞췄고, 총 납입액은 선납금과 월 납입금 합계예요. 보증금은 뺐어요.</p>` : '';
}

async function run(text, fresh) {
  text = text.trim(); if (!text || busy) return;
  busy = true; $('ask-go').disabled = $('more-go').disabled = true;
  if (shared) history.replaceState(null, '', '/');
  const before = s; const needs = fresh || s.example ? [text] : [...s.needs, text].slice(-6);
  showAsked(needs); $('say').textContent = '질문을 읽고 계산하고 있어요.';
  $('res').classList.add('wait'); $('res').scrollIntoView();
  try {
    const carry = !(fresh || before.example);
    const r = await post('/api/recommend', { needs, current: carry ? before.picks.map(p => p.selection) : [], view: carry ? before.mode : 'pick', asked: carry ? before.asked || [] : [] });
    track('ai_quote', { mode: r.mode });
    // 비교를 시작할 때 선납금 이야기가 없으면, 월 부담이 바로 보이게 선납금과 보증금 없이 맞춥니다.
    // 비교가 끝나고 추천으로 돌아오면 비교 전에 고른 선납금과 보증금으로 되돌립니다.
    const wasCompare = before.mode === 'compare';
    const money = r.mode === 'compare' ? (wasCompare ? before.money : { prepayPct: cond.prepayPct, depositPct: cond.depositPct }) : null;
    cond = { ...cond, ...(r.mode === 'compare' && !wasCompare ? { prepayPct: 0, depositPct: 0 } : r.mode !== 'compare' && wasCompare ? before.money : {}), ...r.cond };
    store.set('cond', cond);
    const reply = r.ai ? r.reply : `지금은 AI 대신 정해 둔 계산으로 답해요. ${r.reply}`;
    // 상담을 신청하면 상담사가 볼 수 있게 대화를 이 탭에만 남깁니다(신청하지 않으면 서버로 가지 않아요).
    const log = [...(carry ? before.log || [] : []), { q: text, a: r.ask ? `${reply} ${r.ask}` : reply }].slice(-8);
    // 대화에서 나온 계약 조건(유형, 시기, 선납금, 명의)은 쌓아 두었다가 신청서에 채웁니다.
    const lead = { ...(carry ? before.lead || {} : {}), ...(r.lead || {}) };
    const asked = [...(carry ? before.asked || [] : []), ...(r.ask ? [r.ask] : [])].slice(-4);
    s = { needs, money, mode: r.mode, go: r.go, reply, ask: r.ask || '', picks: r.picks, log, lead, asked };
    store.set('ai', s); draw();
  } catch (e) { s = before; draw(); $('say').textContent = e.message; $(fresh ? 'need' : 'm').value = text; } finally {
    busy = false; $('ask-go').disabled = $('more-go').disabled = false; $('res').classList.remove('wait');
  }
}

$('chips').innerHTML = EXAMPLES.map(x => `<button type="button">${x}</button>`).join('');
$('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) run(b.textContent, true); });
$('ask').addEventListener('submit', e => { e.preventDefault(); const t = $('need').value; if (!t.trim() || busy) { $('need').focus(); return; } $('need').value = ''; run(t, true); });
// 메신저처럼 Enter로 보내고 Shift+Enter로 줄을 바꿉니다. 한글을 조합하는 중의 Enter는 보내지 않습니다.
$('need').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('ask').requestSubmit(); } });
$('more').addEventListener('submit', e => { e.preventDefault(); const t = $('m').value; if (!t.trim() || busy) { $('m').focus(); return; } $('m').value = ''; run(t, false); });
$('res').addEventListener('click', e => {
  const c = e.target.closest('[data-cond]'); const row = e.target.closest('[data-row]'); const pick = e.target.closest('[data-pick]');
  if (c) {
    cond = { ...cond, [c.dataset.cond]: Number(c.dataset.val) };
    store.set('cond', cond); const box = c.closest('.bykm') ? '.bykm' : '#cond'; draw();
    document.querySelector(`${box} [data-cond="${c.dataset.cond}"][data-val="${c.dataset.val}"]`)?.focus({ preventScroll: true });
  } else if (row || pick) apply(Number(row ? row.dataset.row : pick.dataset.pick));
});
const talked = () => !s.example && s.needs.length > 0;
const talkPrefill = () => { if (!talked()) return {}; const { wantsConsult, ...lead } = s.lead || {}; return { ...prefillFromTalk(s.needs), ...lead }; };
const talkLead = () => (talked() ? { entry: 'ai', need: sayNeeds(), talk: true, talkLog: s.log || null } : {});
$('next-go').addEventListener('click', () => {
  if (s.picks.length) return apply(s.picks.length > 1 ? -1 : 0);
  openForm({ summary: '차종은 상담하면서 정해요.', car: { model: '차종 상담' }, prefill: talkPrefill(), ...talkLead() });
});
$('next-share').addEventListener('click', () => { const r = { mode: s.mode, picks: s.picks, cond }; openShare(encodeResult(r), resultText(r)); });
const shownCars = () => (s.mode === 'compare' ? versus : s.picks).map(p => p.selection);
/** 화면에 나온 차를 모두 신청서에 담습니다. i는 고객이 누른 차의 순서이고, 아직 못 정했으면 -1입니다. */
function apply(i) {
  const cars = shownCars(); const selection = cars[Math.max(0, i)];
  const q = quote(selection); const est = estimate(q.sum, cond); const lk = leadKm(cond.km);
  openForm({
    summary: `${q.car} ${q.engine} ${q.trim}, 차량 가격 ${won(q.sum)}, ${condLabel(cond)} 조건 예상 월 ${manwon(est.monthly)} (총 ${won(Math.round(est.total))})`,
    car: { selection }, estimate: { ...cond, km: lk.km }, ...(!s.example && { picks: cars, picked: i }),
    prefill: { term: `${cond.months}개월`, km: lk.text, prepayPlan: cond.prepayPct ? `선납금 ${cond.prepayPct}% 가능` : cond.depositPct ? '보증금으로 가능' : '선납금 없이', ...talkPrefill() },
    ...talkLead(),
  });
}
draw();
if (shared) $('res').scrollIntoView();
startShow();
document.querySelector('.menu-ai').addEventListener('click', e => { e.preventDefault(); $('ask').scrollIntoView({ block: 'center' }); $('need').focus({ preventScroll: true }); });
