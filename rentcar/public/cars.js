import { BRANDS, CARS, ESTIMATE, FULL, awdName, brandOf, colorsOf, estimate, fitOptions, fullName, hasAwd, modelLabel, optionsOf, quote, trimsOf } from './catalog.js';
import { $, carImg, condControls, condLabel, fuelLines, manwon, openForm, stageCar, store, toast, won } from './common.js';

const priced = Object.entries(CARS);
const brands = Object.keys(BRANDS).filter(b => priced.some(([, c]) => brandOf(c) === b));
const plus = n => (n ? `+${won(n)}` : '추가 없음');
let s = { car: 'sorento', eng: 1, trim: 1, seat: 0, awd: 0, col: 0, opt: [] };
let cond = { ...ESTIMATE.defaults, ...(store.get('cond') || {}) };
if (!estimate(1000, cond)) cond = { ...ESTIMATE.defaults };
// AI 추천에서 '옵션 바꾸기'로 오면 그 차로 시작합니다.
try { const given = JSON.parse(new URLSearchParams(location.search).get('sel')); if (quote(given)) s = given; } catch { /* 기본 차종 */ }

const radio = (key, i, name, price) => `<label class="o"><input type="radio" name="${key}" id="${key}${i}" value="${i}" ${Number(s[key]) === i ? 'checked' : ''}><span>${name}</span><em>${price}</em></label>`;
const group = (title, html, two) => `<fieldset><legend>${title}</legend><div class="opts ${two ? 'pair' : ''}">${html}</div></fieldset>`;

function draw() {
  const c = CARS[s.car]; const q = quote(s); const focused = document.activeElement?.id;
  const brand = brandOf(c);
  $('brand').innerHTML = `${brands.map(b => `<button id="b-${b}" data-brand="${b}" aria-pressed="${b === brand}">${b}</button>`).join('')}<a href="#cars">다른 브랜드</a>`;
  $('pick').innerHTML = priced.filter(([, v]) => brandOf(v) === brand).map(([k, v]) => `<button id="p-${k}" data-car="${k}" aria-pressed="${k === s.car}">${v.name}</button>`).join('');
  const from = prices => (prices[s.trim] ? won(prices[s.trim]) : `${won(Math.min(...prices.filter(Boolean)))}부터`);
  // 수입차는 연료마다 세부 모델이 다릅니다. 연료가 하나면 고를 것이 없습니다.
  let h = c.brand && c.eng.length === 1 ? '' : group(c.brand ? '연료' : c.ev ? '배터리' : '엔진', c.eng.map((e, i) => radio('eng', i, e[0], from(e[1]))).join(''), true);
  h += group(c.brand ? '세부 모델' : '트림', trimsOf(c).map((t, i) => (c.eng[s.eng][1][i] ? radio('trim', i, t, won(c.eng[s.eng][1][i])) : '')).join(''));
  if (c.seat.length > 1) h += group('좌석', c.seat.map((e, i) => radio('seat', i, e[0], plus(e[1]))).join(''), true);
  if (hasAwd(c, s.eng, s.trim)) h += group('구동 방식', radio('awd', 0, '2WD', '추가 없음') + radio('awd', 1, awdName(c), plus(c.awd)), true);
  const colors = colorsOf(c, s.trim);
  if (colors.length > 1) h += group('외장 색상', colors.map((e, i) => radio('col', i, e[0], plus(e[1]))).join(''), true);
  const options = optionsOf(c, s.eng, s.trim);
  if (options.length) h += group('옵션', options.map((o, i) => `<label class="o"><input type="checkbox" id="op${i}" data-op="${o.name}" ${s.opt.includes(o.name) ? 'checked' : ''}><span>${o.name}${o.need ? `<small>${o.need}도 함께 골라야 해요</small>` : ''}</span><em>+${won(o.price)}</em></label>`).join(''));
  if (c.partial) h += `<p class="fine">${c.opt.length ? '이 차종은 옵션 일부만 보여요. 여기 없는 옵션과 색상은' : '세부 모델별 기본 가격이에요. 옵션과 색상은'} 상담에서 안내해 드려요.</p>`;
  $('steps').innerHTML = h;
  $('sname').textContent = fullName(c);
  $('lines').innerHTML = q.lines.map(l => `<div><dt>${l[0]}</dt><dd>${l[1] ? won(l[1]) : '포함'}</dd></div>`).join('');
  $('total').textContent = won(q.sum);
  const est = estimate(q.sum, cond);
  $('total2').textContent = manwon(est.monthly);
  $('cond').innerHTML = condControls(cond);
  $('est').innerHTML = `<div class="est"><div class="est-main"><small>예상 월 납입금</small><div class="big">${manwon(est.monthly)}</div></div>
    <dl class="est-lines"><div><dt>계약 기간 총 납입액</dt><dd>${won(Math.round(est.total))}</dd></div>
    <div><dt>선납금 ${cond.prepayPct}%</dt><dd>${est.prepay ? won(Math.round(est.prepay)) : '없음'}</dd></div>
    ${est.deposit ? `<div><dt>보증금 ${cond.depositPct}% (만기 반환)</dt><dd>${won(Math.round(est.deposit))}</dd></div>` : ''}${fuelLines(s, cond.km, est.monthly)}</dl>
    <small class="est-note">${condLabel(cond)} 조건 추정치예요. 총 납입액은 보증금을 뺐어요.</small></div>`;
  const [y, m, d] = (c.date || '').split('-').map(Number);
  $('src').innerHTML = `<a href="${c.url}" rel="noopener" target="_blank" style="color:inherit">${c.src || '제조사 공식 가격표'}</a> ${c.date ? `${y}년 ${m}월${d ? ` ${d}일` : ''} 기준이에요.` : '2026년형 기준이에요.'} ${c.ev || /하이브리드|전기/.test(c.eng[s.eng][0]) ? '친환경차 세제혜택과 보조금은 빼지 않은 가격이고, ' : ''}${c.brand ? '선택 옵션은' : '순정 액세서리는'} 뺐어요. 실제 가격은 달라질 수 있어요.`;
  $('art').innerHTML = stageCar(s.car, c.shape, colors[s.col][2], fullName(c));
  if (focused) $(focused)?.focus({ preventScroll: true });
  const on = $(`p-${s.car}`); $('pick').scrollLeft = on.offsetLeft - $('pick').offsetLeft - 16;
}

function drawBrands() {
  const norm = x => x.toLowerCase().replace(/\s/g, ''); const q = norm($('q').value);
  $('brands').innerHTML = Object.entries(BRANDS).map(([brand, list]) => {
    const found = list.filter(x => !q || norm(x).includes(q) || norm(brand).includes(q));
    return found.length ? `<div class="brand"><h3>${brand}</h3><div>${found.map(x => `<button data-model="${x}" class="${FULL[x] ? 'full' : ''}">${carImg(FULL[x] || `${brand}|${x}`, 'suv', '#6b7280', x)}<span>${x}</span>${FULL[x] ? '<em>가격 보기</em>' : '<em class="ask-only">상담</em>'}</button>`).join('')}</div></div>` : '';
  }).join('') || '<p>찾는 차종이 없어요. 다른 이름으로 찾아 보세요.</p>';
}

function setCar(k) { s = { car: k, eng: 0, trim: CARS[k].eng[0][1].findIndex(Boolean), seat: 0, awd: 0, col: 0, opt: [] }; draw(); }

function changeRadio(key, value) {
  const c = CARS[s.car]; s[key] = value;
  if (key !== 'trim' && key !== 'eng') return;
  const lost = [];
  if (!c.eng[s.eng][1][s.trim]) { s.trim = c.eng[s.eng][1].findIndex(Boolean); if (!c.brand) lost.push('선택한 트림'); }
  const before = s.opt; s.opt = fitOptions(c, s.eng, s.trim, before);
  lost.push(...before.filter(n => !s.opt.includes(n)));
  const added = s.opt.filter(n => !before.includes(n));
  if (!colorsOf(c, s.trim)[s.col]) { s.col = 0; lost.push('선택한 색상'); }
  if (s.awd && !hasAwd(c, s.eng, s.trim)) { s.awd = 0; lost.push(awdName(c)); }
  if (lost.length) toast(`${c.eng[s.eng][0]} ${trimsOf(c)[s.trim]}에서 고를 수 없어서 뺐어요: ${lost.join(', ')}`);
  else if (added.length) toast(`고른 옵션에 필요한 옵션도 함께 골랐어요: ${added.join(', ')}`);
}

function changeOption(name, on) {
  const c = CARS[s.car];
  if (on) {
    const next = fitOptions(c, s.eng, s.trim, [...s.opt, name]);
    const added = next.filter(n => n !== name && !s.opt.includes(n)); s.opt = next;
    if (added.length) toast(`${name}에 필요한 옵션도 함께 골랐어요: ${added.join(', ')}`);
    return;
  }
  // 뺀 옵션이 꼭 필요한 옵션도 차례로 뺍니다.
  const gone = [name]; const all = optionsOf(c, s.eng, s.trim).filter(o => s.opt.includes(o.name));
  for (let i = 0; i < gone.length; i++) for (const o of all) if (o.need === gone[i] && !gone.includes(o.name)) gone.push(o.name);
  s.opt = s.opt.filter(n => !gone.includes(n));
  if (gone.length > 1) toast(`${name} 없이는 고를 수 없어서 뺐어요: ${gone.slice(1).join(', ')}`);
}

function apply(model) {
  if (model) return openForm({ summary: `${modelLabel(model)} 장기렌트 상담을 신청해요. 트림과 옵션은 상담에서 정해요.`, car: { model } });
  const q = quote(s); const est = estimate(q.sum, cond);
  openForm({ summary: `${q.car} ${q.engine} ${q.trim}, 차량 가격 ${won(q.sum)}, ${condLabel(cond)} 조건 예상 월 ${manwon(est.monthly)} (총 ${won(Math.round(est.total))})`, car: { selection: s }, estimate: cond, prefill: { term: `${cond.months}개월`, km: `${cond.km / 10000}만 km`, prepayPlan: cond.prepayPct ? `선납금 ${cond.prepayPct}% 가능` : '선납금 없이' } });
}

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.car) setCar(b.dataset.car);
  else if (b.dataset.brand) setCar(priced.find(([, c]) => brandOf(c) === b.dataset.brand)[0]);
  else if ('open' in b.dataset) apply();
  else if (b.dataset.model) { const k = FULL[b.dataset.model]; if (k) { setCar(k); scrollTo(0, 0); } else apply(b.dataset.model); }
});
$('steps').addEventListener('change', e => {
  const t = e.target;
  if (t.type === 'radio') changeRadio(t.name, Number(t.value)); else changeOption(t.dataset.op, t.checked);
  draw();
});
$('cond').addEventListener('click', e => { const b = e.target.closest('[data-cond]'); if (!b) return; cond = { ...cond, [b.dataset.cond]: Number(b.dataset.val) }; store.set('cond', cond); draw(); });
$('reset').addEventListener('click', () => { s = { ...s, opt: [], seat: 0, awd: 0, col: 0 }; draw(); });
$('q').addEventListener('input', drawBrands);
draw(); drawBrands();
