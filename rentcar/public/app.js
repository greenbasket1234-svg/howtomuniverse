import { BRANDS, CARS, CHOICES, FULL, TRIMS, colorsOf, hasAwd, quote, requiredFor } from './catalog.js';

const $ = id => document.getElementById(id);
const won = n => `${n.toLocaleString('ko-KR')}만 원`;
const plus = n => (n ? `+${won(n)}` : '추가 없음');
let s = { car: 'sorento', eng: 1, trim: 1, seat: 0, awd: 0, col: 0, opt: [] };
let model = '';                          // 차종만 고른 신청이면 차종 이름
let site = { open: false, partners: [] };
const params = new URLSearchParams(location.search);
const source = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'n_media', 'n_keyword', 'gclid', 'fbclid'].filter(k => params.get(k)).map(k => [k, params.get(k)]));

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500); }

const radio = (key, i, name, price) => `<label class="o"><input type="radio" name="${key}" id="${key}${i}" value="${i}" ${Number(s[key]) === i ? 'checked' : ''}><span>${name}</span><em>${price}</em></label>`;
const group = (title, html, two) => `<fieldset><legend>${title}</legend><div class="opts ${two ? 'two' : ''}">${html}</div></fieldset>`;

function draw() {
  const c = CARS[s.car]; const q = quote(s); const focused = document.activeElement?.id;
  $('pick').innerHTML = Object.entries(CARS).map(([k, v]) => `<button id="p-${k}" data-car="${k}" aria-pressed="${k === s.car}">${v.name}</button>`).join('');
  let h = group('엔진', c.eng.map((e, i) => radio('eng', i, e[0], won(e[1][s.trim]))).join(''), true);
  h += group('트림', TRIMS.map((t, i) => radio('trim', i, t, won(c.eng[s.eng][1][i]))).join(''));
  if (c.seat.length > 1) h += group('좌석', c.seat.map((e, i) => radio('seat', i, e[0], plus(e[1]))).join(''), true);
  if (hasAwd(c, s.trim)) h += group('구동 방식', radio('awd', 0, '2WD', '추가 없음') + radio('awd', 1, '전자식 4WD', plus(c.awd)), true);
  h += group('외장 색상', colorsOf(c, s.trim).map((e, i) => radio('col', i, e[0], plus(e[1]))).join(''), true);
  h += group('옵션', c.opt.map((o, i) => (o[1][s.trim] ? `<label class="o"><input type="checkbox" id="op${i}" data-op="${o[0]}" ${s.opt.includes(o[0]) ? 'checked' : ''}><span>${o[0]}${requiredFor(o, s.trim) ? `<small>${requiredFor(o, s.trim)}를 함께 골라야 해요</small>` : ''}</span><em>+${won(o[1][s.trim])}</em></label>` : '')).join(''));
  $('steps').innerHTML = h;
  $('sname').textContent = c.name;
  $('lines').innerHTML = q.lines.map(l => `<div><dt>${l[0]}</dt><dd>${l[1] ? won(l[1]) : '포함'}</dd></div>`).join('');
  $('total').textContent = $('total2').textContent = won(q.sum);
  const [y, m, d] = c.date.split('-').map(Number);
  $('src').innerHTML = `<a href="${c.url}" rel="noopener" target="_blank" style="color:inherit">제조사 공식 가격표</a> ${y}년 ${m}월 ${d}일 기준이에요. ${c.eng[s.eng][0].includes('하이브리드') ? '친환경차 세제혜택 전 가격이고, ' : ''}순정 액세서리는 뺐어요. 실제 가격은 달라질 수 있어요.`;
  drawCar(colorsOf(c, s.trim)[s.col][2]);
  if (focused) $(focused)?.focus({ preventScroll: true });
}

/** 차량을 단순한 옆모습으로 그립니다(실제 모습과 다릅니다). p: 차체 색 */
function drawCar(p){const k=s.car,van=k==='carnival',sm=k==='sportage';
 const body=van?'M70 214 C66 176 74 158 100 148 L196 122 C246 78 290 58 352 54 L640 54 C690 56 716 70 726 108 L742 158 C748 180 746 204 738 214 Z':sm?'M120 214 C114 180 122 160 148 152 L262 130 C306 88 344 70 398 68 L540 70 C596 74 634 96 664 126 L694 142 C708 158 708 196 700 214 Z':'M88 214 C82 176 90 156 116 148 L250 128 C292 84 330 64 388 62 L600 62 C652 64 678 78 696 112 L722 150 C730 170 728 200 720 214 Z';
 const win=van?'M222 126 C264 88 304 72 356 70 L636 70 C672 72 692 82 700 124 Z':sm?'M290 130 C324 98 356 84 400 83 L536 84 C580 88 610 104 636 128 Z':'M278 128 C312 92 344 78 390 77 L598 77 C638 78 660 90 676 124 Z';
 const pil=van?[352,508,632]:sm?[404,530]:[392,524,630],a=van?186:sm?222:200,b=van?620:sm?592:610,r=sm?44:47;
 const wh=x=>`<circle cx="${x}" cy="216" r="${r+9}" fill="#171612"/><circle cx="${x}" cy="216" r="${r}" fill="#2b2b2a"/><circle cx="${x}" cy="216" r="${r*.64}" fill="#c9cbca"/>${[0,72,144,216,288].map(d=>`<path d="M${x-5} 216L${x-3} ${216-r*.6}h6L${x+5} 216z" fill="#6c6e6d" transform="rotate(${d} ${x} 216)"/>`).join('')}<circle cx="${x}" cy="216" r="7" fill="#2b2b2a"/>`;
 const l=van?74:sm?124:92,e=van?742:sm?702:724;
 $('art').innerHTML=`<defs><clipPath id="bc"><path d="${body}"/></clipPath><linearGradient id="gl" x2="0" y2="1"><stop stop-color="#53636c"/><stop offset="1" stop-color="#1d262b"/></linearGradient></defs><ellipse cx="410" cy="264" rx="370" ry="13" fill="#d9a900"/><path d="${body}" fill="${p}"/><g clip-path="url(#bc)"><path d="M40 182H780V230H40z" fill="#000" opacity=".2"/><path d="M40 150Q400 134 780 150V155Q400 139 40 155z" fill="#fff" opacity=".45"/><path d="M40 204H780V230H40z" fill="#22221f"/></g><path d="${win}" fill="url(#gl)"/>${pil.map(x=>`<path d="M${x-4} 68h8v62h-8z" fill="${p}"/><path d="M${x} 132V202" stroke="#0005" stroke-width="2"/><rect x="${x+14}" y="158" width="30" height="5" rx="2" fill="#0006"/>`).join('')}<path d="M${l} 160l44-8-6 15-40 6z" fill="#fff" stroke="#0004"/><path d="M${e} 150l-24-4 4 30 20 4z" fill="#d3271d"/>${s.opt.some(o=>o.includes('선루프'))?`<path d="M${pil[0]+16} ${van?52:sm?67:60}H${pil[pil.length-1]-8}" stroke="#171612" stroke-width="6" stroke-linecap="round"/>`:''}${wh(a)}${wh(b)}`}

function drawBrands() {
  const norm = x => x.toLowerCase().replace(/\s/g, ''); const q = norm($('q').value);
  $('brands').innerHTML = Object.entries(BRANDS).map(([brand, list]) => {
    const found = list.filter(x => !q || norm(x).includes(q) || norm(brand).includes(q));
    return found.length ? `<div class="brand"><h3>${brand}</h3><div>${found.map(x => `<button data-model="${x}" class="${FULL[x] ? 'full' : ''}">${x}</button>`).join('')}</div></div>` : '';
  }).join('') || '<p>찾는 차종이 없어요. 다른 이름으로 찾아 보세요.</p>';
}

function setCar(k) { s = { ...s, car: k, seat: 0, awd: 0, col: 0, opt: [] }; draw(); }

function changeRadio(key, value) {
  const c = CARS[s.car]; s[key] = value;
  if (key !== 'trim') return;
  const lost = s.opt.filter(n => !c.opt.find(o => o[0] === n)[1][s.trim]);
  s.opt = s.opt.filter(n => !lost.includes(n));
  if (!colorsOf(c, s.trim)[s.col]) { s.col = 0; lost.push('선택한 색상'); }
  if (s.awd && !hasAwd(c, s.trim)) { s.awd = 0; lost.push('전자식 4WD'); }
  const missing = c.opt.filter(o => s.opt.includes(o[0])).map(o => requiredFor(o, s.trim)).find(r => r && !s.opt.includes(r));
  if (missing) s.opt.push(missing);
  if (lost.length) toast(`${TRIMS[s.trim]}에서 고를 수 없어서 뺐어요: ${lost.join(', ')}`);
  else if (missing) toast(`고른 옵션에 필요한 ${missing}도 함께 골랐어요.`);
}

function changeOption(name, on) {
  const c = CARS[s.car];
  if (on) {
    s.opt.push(name);
    const need = requiredFor(c.opt.find(o => o[0] === name), s.trim);
    if (need && !s.opt.includes(need)) { s.opt.push(need); toast(`${name}에 필요한 ${need}도 함께 골랐어요.`); }
    return;
  }
  const lost = c.opt.filter(o => s.opt.includes(o[0]) && requiredFor(o, s.trim) === name).map(o => o[0]);
  s.opt = s.opt.filter(n => n !== name && !lost.includes(n));
  if (lost.length) toast(`${name} 없이는 고를 수 없어서 뺐어요: ${lost.join(', ')}`);
}

function openForm(name = '') {
  if (!site.open) { toast('아직 상담 신청을 받지 않아요. 조금만 기다려 주세요.'); return; }
  model = name; const q = quote(s);
  $('dsum').textContent = model ? `${model} 장기렌트 상담을 신청해요. 트림과 옵션은 상담에서 정해요.` : `${q.car} ${q.engine} ${q.trim}, 차량 가격 ${won(q.sum)}`;
  $('form').hidden = false; $('done').hidden = true; $('err').textContent = ''; $('dlg').showModal();
}

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.car) setCar(b.dataset.car);
  else if ('open' in b.dataset) openForm();
  else if ('close' in b.dataset) $('dlg').close();
  else if (b.dataset.model) { const k = FULL[b.dataset.model]; if (k) { setCar(k); scrollTo(0, 0); } else openForm(b.dataset.model); }
});
$('steps').addEventListener('change', e => {
  const t = e.target;
  if (t.type === 'radio') changeRadio(t.name, Number(t.value)); else changeOption(t.dataset.op, t.checked);
  draw();
});
$('reset').addEventListener('click', () => { s = { ...s, opt: [], seat: 0, awd: 0, col: 0 }; draw(); });
$('q').addEventListener('input', drawBrands);
$('ph').addEventListener('input', e => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 11);
  e.target.value = d.length > 7 ? `${d.slice(0, 3)}-${d.slice(3, -4)}-${d.slice(-4)}` : d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
});

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const fail = (text, id) => { $('err').textContent = text; if (id) $(id).focus(); };
  if (!$('nm').value.trim()) return fail('이름을 적어 주세요.', 'nm');
  if (!/^01\d-\d{3,4}-\d{4}$/.test($('ph').value)) return fail('휴대폰 번호를 확인해 주세요.', 'ph');
  if (!$('a1').checked) return fail('개인정보 수집·이용에 동의해 주세요.', 'a1');
  if (!$('a2').checked) return fail('제3자 제공에 동의해야 상담을 연결할 수 있어요.', 'a2');
  $('send').disabled = true; $('err').textContent = '';
  try {
    const body = {
      name: $('nm').value, phone: $('ph').value, ...Object.fromEntries(Object.keys(CHOICES).map(k => [k, $(k).value])),
      ...(model ? { model } : { selection: s }), website: $('website').value, source, partnerIds: site.partners.map(p => p.id),
      agreeCollect: $('a1').checked, agreeShare: $('a2').checked, agreeMarketing: $('a3').checked,
    };
    const res = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return fail(data.error || '접수하지 못했어요. 잠시 후 다시 시도해 주세요.');
    $('form').reset(); $('form').hidden = true; $('done').hidden = false;
  } catch { fail('인터넷 연결을 확인하고 다시 시도해 주세요.'); } finally { $('send').disabled = false; }
});

for (const [id, list] of Object.entries(CHOICES)) $(id).innerHTML = list.map(x => `<option>${x}</option>`).join('');
draw(); drawBrands();
try { site = await (await fetch('/api/site')).json(); } catch { /* 신청을 받지 않는 상태로 둡니다 */ }
site.partners ??= [];
$('partners').textContent = site.partners.map(p => p.name).join(', ');
$('closed').hidden = Boolean(site.open);
