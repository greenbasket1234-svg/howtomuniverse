import { CARS } from './catalog.js';
import { EFF_DATE, FUEL, FUEL_NAME, GROUPS, breakEven, compareFuel } from './fuel-data.js';
import { $, carImg, manwon, openForm, stageCar, store, track, won } from './common.js';

const OPTS = [
  ['months', '계약 기간', [[36, '36개월'], [48, '48개월'], [60, '60개월']]],
  ['charge', '전기차 충전', [['slow', '완속 위주'], ['fast', '급속 위주']]],
  ['subsidy', '전기차 보조금', [[0, '빼지 않음'], [300, '300만'], [500, '500만'], [700, '700만']]],
];
const saved = store.get('fuel') || {};
let s = { km: 20000, group: 'small', months: 60, charge: 'slow', subsidy: 0, ...saved };
if (!Object.hasOwn(GROUPS, s.group)) s.group = 'small';
let rows = []; let winner = '';
/** 23000 → '2만 3천 km' */
const kmText = n => `${[n >= 10000 && `${Math.floor(n / 10000)}만`, n % 10000 && `${(n % 10000) / 1000}천`].filter(Boolean).join(' ')} km`;
const fuelWord = type => (type === 'ev' ? '충전비' : '연료비');
const day = d => { const [y, m, n] = d.split('-').map(Number); return `${y}년 ${m}월 ${n}일`; };

function draw() {
  store.set('fuel', s);
  rows = compareFuel(s.group, s);
  const [first] = rows; const max = rows.at(-1).total;
  $('dist').value = s.km; $('distv').textContent = kmText(s.km); $('dist').style.setProperty('--at', `${(s.km - 5000) / 350}%`);
  $('group').innerHTML = Object.entries(GROUPS).map(([k, [name]]) => `<button id="g-${k}" data-group="${k}" aria-pressed="${k === s.group}">${name}</button>`).join('');
  $('opts').innerHTML = OPTS.map(([key, label, list]) => `<div class="cond"><span>${label}</span><div class="seg" role="group" aria-label="${label}">${list.map(([v, text]) => `<button type="button" id="o-${key}-${v}" data-opt="${key}" data-val="${v}" aria-pressed="${s[key] === v}">${text}</button>`).join('')}</div></div>`).join('');

  // 1위 차가 그대로면 무대를 다시 그리지 않아, 거리를 끌 때 깜빡이지 않습니다.
  const id = first.selection.car;
  if (winner !== id) { $('win').innerHTML = `${stageCar(id, CARS[id].shape, '#6b7280', first.q.car)}<div class="show-tag" id="wintag"></div>`; winner = id; }
  $('wintag').innerHTML = `<span><b>${first.q.car} ${FUEL_NAME[first.fuel.type]}</b><small>월 렌트료 + ${fuelWord(first.fuel.type)}</small></span><span><small>예상 월</small><strong>${manwon(first.total)}</strong></span>`;

  $('rh').textContent = `연 ${kmText(s.km)}면 ${first.q.car} ${FUEL_NAME[first.fuel.type]}의 월 부담이 가장 적어요`;
  const low = rows.reduce((a, b) => (b.fuel.monthly < a.fuel.monthly ? b : a));
  $('rs').textContent = low === first ? '한 달 연료비도 가장 적게 들어요.' : `연료비만 보면 ${low.q.car} ${FUEL_NAME[low.fuel.type]}의 ${fuelWord(low.fuel.type)}가 월 ${manwon(low.fuel.monthly)}으로 가장 적지만, 월 렌트료까지 더하면 순서가 달라져요.`;
  $('rank').innerHTML = rows.map((r, i) => {
    const c = CARS[r.selection.car];
    return `<li><div class="pic">${carImg(r.selection.car, c.shape, '#6b7280', r.q.car)}</div>
      <div class="who"><h3>${r.q.car} <span class="ft ft-${r.fuel.type}">${FUEL_NAME[r.fuel.type]}</span></h3><p>${r.q.engine} ${r.q.trim} · <span class="nb">${r.fuel.eff} ${r.fuel.unit}</span></p></div>
      <div class="sumup"><strong>${manwon(r.total)}</strong><small>${i ? `1위보다 월 +${manwon(r.total - first.total)}` : '월 부담이 가장 적어요'}</small></div>
      <div class="stack" role="img" aria-label="월 렌트료 ${manwon(r.rent)}, ${fuelWord(r.fuel.type)} ${manwon(r.fuel.monthly)}"><i style="width:${r.rent / max * 100}%"></i><i class="fu" style="width:${r.fuel.monthly / max * 100}%"></i></div>
      <p class="parts"><span>렌트료 ${manwon(r.rent)}</span><span>${fuelWord(r.fuel.type)} ${manwon(r.fuel.monthly)}</span><span>1년 ${fuelWord(r.fuel.type)} ${won(Math.round(r.fuel.monthly * 12))}</span></p>
      <button class="link" data-row="${i}">이 차로 상담 신청</button></li>`;
  }).join('');

  const pairs = breakEven(s.group, s.months);
  $('even').hidden = !pairs.length;
  $('even').innerHTML = `<h3>같은 차라면, 하이브리드는 얼마나 타야 이득일까요?</h3><div class="evens">${pairs.map(p => `<div><b>${p.car}</b><strong>${p.from === null ? '6만 km까지는 가솔린' : p.from <= 5000 ? '5천 km부터' : `연 ${kmText(p.from)}부터`}</strong><small>연 2만 km면 1년 연료비 ${won(Math.round(p.saving))} 절약, 월 렌트료는 ${manwon(p.rentGap)} 더 비싸요.</small></div>`).join('')}</div>`;
  $('basis').innerHTML = `선납금과 보증금이 없는 조건의 비교용 추정치예요. 같은 차는 같은 트림으로, 2WD와 가장 작은 휠의 공인 복합연비로 계산했어요(${day(EFF_DATE)} 확인). 휘발유 ${FUEL.gasoline.toLocaleString()}원, LPG ${FUEL.lpg.toLocaleString()}원은 ${day(FUEL.date)} 전국 평균이고, 전기는 공공 충전기 1kWh당 완속 ${FUEL.slow}원, 급속 ${FUEL.fast}원(${day(FUEL.chargeDate)}부터)이에요. 실제 연비는 운전 습관과 날씨에 따라 달라져요. 전기차 보조금은 지역과 차종마다 달라서 위에서 고른 금액만 뺐고, 하이브리드는 2026년 12월 31일 출고분까지만 주는 세제혜택(약 100만 원)을 빼지 않은 가격이에요.`;
}

$('dist').addEventListener('input', e => { s.km = Number(e.target.value); draw(); });
$('dist').addEventListener('change', () => track('fuel_compare', { km: s.km, group: s.group }));
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.group) s.group = b.dataset.group;
  else if (b.dataset.opt) s[b.dataset.opt] = b.dataset.opt === 'charge' ? b.dataset.val : Number(b.dataset.val);
  else if (b.dataset.row) {
    const r = rows[b.dataset.row]; const km = Math.min(3, Math.max(1, Math.round(s.km / 10000))) * 10000;
    openForm({
      summary: `${r.q.car} ${r.q.engine} ${r.q.trim}, 연 ${kmText(s.km)} 기준 예상 월 ${manwon(r.rent)} + ${fuelWord(r.fuel.type)} ${manwon(r.fuel.monthly)}`,
      car: { selection: r.selection }, estimate: { months: s.months, prepayPct: 0, depositPct: 0, km },
      prefill: { term: `${s.months}개월`, km: `${km / 10000}만 km`, prepayPlan: '선납금 없이' },
    });
    return;
  } else return;
  const { id } = b; draw(); $(id)?.focus({ preventScroll: true });
});
draw();
