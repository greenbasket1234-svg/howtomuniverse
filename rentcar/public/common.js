// 모든 화면이 같이 쓰는 도구, 차량 그림, 상담 신청서
import { CARS, CHOICES, CONSENT_VERSION, FORM_MAIN, modelLabel, quote, won } from './catalog.js';
import { CAR_IMAGES, MODEL_IMAGES } from './car-images.js';
import { FUEL_NAME, fuelCost } from './fuel-data.js';
import { condLabel, kmText, leadPicks, manwon } from './result.js';
export { condLabel, kmText, manwon, won };

export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** 화면을 옮겨도 고른 조건을 기억합니다(탭을 닫으면 지워짐). */
export const store = {
  get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장을 막은 브라우저 */ } },
};

/* ── 광고 유입 ──
   광고 링크의 값을 최초 유입(first)과 최종 유입(last)으로 30일 동안 이 브라우저에 기억했다가 상담 신청에 같이 보냅니다.
   개인정보는 없고, 신청하지 않으면 서버로 가지 않습니다. 매체별로 넣을 값은 README의 '광고 링크' 참고. */
const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'campaign_id', 'adgroup_id', 'ad_id',
  'n_media', 'n_query', 'n_keyword', 'n_keyword_id', 'n_ad_group', 'n_ad', 'n_campaign_type', 'n_rank', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid'];
const TOUCH_DAYS = 30;
const longStore = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장을 막은 브라우저 */ } },
};
const params = new URLSearchParams(location.search);
const fromUrl = Object.fromEntries(KEYS.filter(k => params.get(k)).map(k => [k, params.get(k).slice(0, 200)]));
const refHost = (() => { try { const h = new URL(document.referrer).hostname; return h && h !== location.hostname ? h : ''; } catch { return ''; } })();
const fresh = t => t && Date.now() - Date.parse(t.at) < TOUCH_DAYS * 864e5;
let touches = longStore.get('touch') || {};
if (!fresh(touches.first)) touches = {};
// 광고 값이 있거나 다른 사이트에서 넘어온 방문만 새 유입으로 셉니다. 사이트 안에서 화면을 옮긴 것은 유입이 아니에요.
if (Object.keys(fromUrl).length || refHost) {
  const touch = { params: fromUrl, referrer: refHost, landing: location.pathname.slice(0, 100), at: new Date().toISOString() };
  touches = { first: touches.first || touch, last: touch };
  longStore.set('touch', touches);
}
// 예전처럼 마지막 광고 값을 source로도 보냅니다(유니버스 상담 DB의 '유입' 칸).
const source = { ...(touches.last?.params || {}) };
// 부업 추천 링크(?ref=코드): URL에 있으면 그걸, 없으면 서버가 심은 30일 쿠키를 신청에 같이 보냅니다.
const refFromCookie = document.cookie.split(';').map(s => s.trim()).find(s => s.startsWith('ref_code='))?.slice(9);
const refCode = params.get('ref') || (refFromCookie && decodeURIComponent(refFromCookie));
if (refCode) source.ref = refCode;

// 광고 측정: GA4/Meta 픽셀이 켜져 있을 때만 이벤트를 보냅니다. 개인정보는 보내지 않습니다.
export function track(event, params = {}) {
  try { window.gtag?.('event', event, params); } catch {}
  try { if (event === 'lead_submit') window.fbq?.('track', 'Lead'); else window.fbq?.('trackCustom', event, params); } catch {}
}
let toastTimer;
export function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500); }

/** POST 후 JSON을 받습니다. 실패하면 고객에게 보여줄 문장으로 던집니다. */
export async function post(url, body) {
  let res;
  try { res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('인터넷 연결을 확인하고 다시 시도해 주세요.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '잠시 후 다시 시도해 주세요.');
  return data;
}

/** 사진 파일을 바꾸면 올립니다. 브라우저가 사진을 7일 동안 기억하기 때문입니다. */
const IMG_VERSION = 4;
let uid = 0;
/** 차량을 단순한 옆모습으로 그립니다(실제 모습과 다릅니다). s: catalog의 shape, p: 차체 색 */
export function art(s, p = '#5d6670') {const S={
 van:['M70 214C66 176 74 158 100 148L196 122C246 78 290 58 352 54L640 54C690 56 716 70 726 108L742 158C748 180 746 204 738 214Z','M222 126C264 88 304 72 356 70L636 70C672 72 692 82 700 124Z',[352,508,632],186,620,47,74,742],
 suv:['M88 214C82 176 90 156 116 148L250 128C292 84 330 64 388 62L600 62C652 64 678 78 696 112L722 150C730 170 728 200 720 214Z','M278 128C312 92 344 78 390 77L598 77C638 78 660 90 676 124Z',[392,524,630],200,610,47,92,724],
 suvS:['M120 214C114 180 122 160 148 152L262 130C306 88 344 70 398 68L540 70C596 74 634 96 664 126L694 142C708 158 708 196 700 214Z','M290 130C324 98 356 84 400 83L536 84C580 88 610 104 636 128Z',[404,530],222,592,44,124,702],
 sedan:['M82 214C76 186 86 166 116 160L270 144C322 106 366 90 424 88L500 88C556 92 592 112 628 142L712 154C734 164 736 196 728 214Z','M298 144C340 114 376 103 426 102L498 102C540 106 572 120 600 142Z',[420,520],206,604,43,88,732],
 box:['M170 214C164 176 170 158 196 150L258 134C282 82 306 60 352 58L590 58C626 60 642 74 646 108L654 152C658 176 656 202 650 214Z','M284 132C304 92 322 74 356 73L586 73C612 74 622 84 626 124Z',[378,508],258,566,42,172,656],
 mini:['M170 214C164 184 172 166 198 158L286 138C322 100 354 82 404 80L540 82C590 86 622 106 640 140L652 160C658 176 656 202 650 214Z','M312 138C340 108 366 96 406 95L536 96C574 100 598 114 612 138Z',[412,526],256,568,41,172,656]};
 const[b,w,pil,x1,x2,r,l,e]=S[s],id='c'+(++uid),wh=x=>`<circle cx="${x}" cy="216" r="${r+8}" fill="#171612"/><circle cx="${x}" cy="216" r="${r}" fill="#2b2b2a"/><circle cx="${x}" cy="216" r="${r*.64}" fill="#c9cbca"/>${[0,72,144,216,288].map(d=>`<path d="M${x-5} 216L${x-3} ${216-r*.6}h6L${x+5} 216z" fill="#6c6e6d" transform="rotate(${d} ${x} 216)"/>`).join('')}<circle cx="${x}" cy="216" r="7" fill="#2b2b2a"/>`,ly=s==='sedan'?166:s==='mini'?164:160;
 return`<svg viewBox="50 40 720 240" aria-hidden="true"><defs><clipPath id="${id}"><path d="${b}"/></clipPath></defs><ellipse cx="410" cy="264" rx="340" ry="11" fill="#0002"/><path d="${b}" fill="${p}"/><g clip-path="url(#${id})"><path d="M40 184H780V230H40z" fill="#000" opacity=".2"/><path d="M40 156Q400 140 780 156V161Q400 145 40 161z" fill="#fff" opacity=".45"/><path d="M40 205H780V230H40z" fill="#22221f"/></g><path d="${w}" fill="#2b383f"/><g>${pil.map(x=>`<path d="M${x-4} ${s==='sedan'?100:s==='mini'?93:80}h8v56h-8z" fill="${p}"/><path d="M${x} 146V202" stroke="#0005" stroke-width="2"/><rect x="${x+14}" y="162" width="30" height="5" rx="2" fill="#0006"/>`).join('')}</g><path d="M${l} ${ly+6}l44-7-6 14-40 5z" fill="#fff" stroke="#0004"/><path d="M${e} ${ly}l-24-4 4 26 20 4z" fill="#d3271d"/>${wh(x1)}${wh(x2)}</svg>`}

/** 실제 차량 이미지. 없으면 기존 그림(art)으로 대신합니다. key: CARS 키 또는 '브랜드|차종명' */
export function carImg(key, shape, paint, name) {
  const src = CAR_IMAGES[key] || MODEL_IMAGES[key];
  return src ? `<img class="carimg" src="${src}?v=${IMG_VERSION}" alt="${esc(name)}" loading="lazy" width="800" height="450">` : art(shape, paint);
}

/* ── 상담 신청서 ──
   한 화면에 하나씩 묻습니다. 버튼을 고르면 바로 다음으로 넘어가고, 적는 화면만 '다음'을 누릅니다. */
let lead = { car: {}, entry: 'quote' }; let sending = false;
const STEPS = { picks: '어떤 차가 마음에 드세요?', channel: '어떻게 상담할까요?', chat: '카톡으로 바로 상담해요', time: '언제 연락드릴까요?', who: '어디로 연락드릴까요?', agree: '동의하면 끝이에요' };
const OWN = '직접 입력';
const CHAT = '카카오톡 오픈채팅';
let steps = []; let at = 0; let chosen = {}; let moving = false;
const tap = (value, on, name, sub = '', price = '') => `<button type="button" data-tap="${esc(value)}" aria-pressed="${on}"><span><b>${esc(name)}</b>${sub && `<small>${esc(sub)}</small>`}</span>${price && `<strong>${esc(price)}</strong>`}</button>`;
const press = (box, value) => $(box).querySelectorAll('[data-tap]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tap === String(value))));
const allAgreed = () => $('a1').checked && ($('share').hidden || $('a2').checked);

/** 답할 때마다 신청서 위의 차가 앞으로 갑니다. far: 0(출발)~1(도착) */
const drive = (far, text) => { $('road').style.setProperty('--far', far); $('road-left').textContent = text; };

function showStep(i) {
  at = i; const step = steps[i];
  document.querySelectorAll('.fstep').forEach(x => { x.hidden = !site.open || x.dataset.step !== step; });
  $('dt').textContent = site.open ? STEPS[step] : '상담 신청';
  $('dsum').hidden = i > 0; $('back').style.visibility = i ? 'visible' : 'hidden';
  $('fnum').textContent = `${i + 1}/${steps.length}`; $('road').hidden = !site.open;
  drive(i / steps.length, steps.length - i > 1 ? `${steps.length - i}번이면 끝나요` : '다 왔어요');
  $('own').hidden = chosen.time !== OWN;
  const last = step === 'agree';
  $('send').hidden = !site.open || !(last || step === 'who' || (step === 'time' && chosen.time === OWN));
  $('send').textContent = last ? '상담 신청하기' : '다음'; $('easy').hidden = !last; $('err').textContent = '';
  $('dlg').scrollTop = 0;
  if (step === 'who' && site.open) $($('nm').value ? 'ph' : 'nm').focus(); else $('dt').focus({ preventScroll: true });
  if (step === 'chat') { $('chat-text').value = chatText(); $('chat-go').href = site.openchat; $('chat-st').textContent = ''; }
  track('lead_step', { step });
}
/** 질문 순서. 오픈채팅을 고르면 이름·번호를 묻지 않고 채팅방 안내로 끝납니다. */
const stepsFor = (askCar, chat) => [...(askCar ? ['picks'] : []), 'channel', ...(chat ? ['chat'] : ['time', 'who', 'agree'])];
/** 오픈채팅방에 붙여 넣을 말. 고객이 직접 보내기 전에는 어디에도 전해지지 않습니다. */
function chatText() {
  const name = s => { const q = quote(s); return q && `${q.car} ${q.engine} ${q.trim}`; };
  const cars = (lead.picks || [lead.car.selection]).filter(Boolean).map(name).filter(Boolean);
  const label = { km: v => `연 ${v}`, timing: v => `${v} 필요` };
  const conds = CONDS.filter(id => $(id).value !== CHOICES[id][0]).map(id => (label[id] || String)($(id).value));
  return ['[하우투카 상담 요청]', cars.length ? `차량: ${cars.join(' / ')}` : lead.car.model && lead.car.model !== '차종 상담' ? `차량: ${modelLabel(lead.car.model)}` : '차량: 상담하면서 정할게요',
    lead.picks && !lead.undecided && `가장 마음에 드는 차: ${name(lead.car.selection)}`, conds.length && `조건: ${conds.join(', ')}`,
    lead.need && `원하는 점: ${lead.need.slice(0, 200)}`, source.ref && `소개 코드: ${source.ref}`].filter(Boolean).join('\n');
}
/** 고른 버튼이 잠깐 보인 뒤 넘어갑니다. 두 번 눌러도 다음 질문까지 눌리지 않게 잠시 막습니다. */
function advance() {
  moving = true;
  setTimeout(() => { if ($('dlg').open) showStep(at + 1); setTimeout(() => { moving = false; }, 250); }, 160);
}

/** summary: 신청서 위에 보여줄 말, car: { selection } 또는 { model }, prefill: 상담 조건 기본값
 *  picks: 함께 추천받은 차들(selection 배열), picked: 그중 고른 차의 순서(-1이면 아직 못 정함). 두 대 이상이면 함께 보내고, 못 정했으면 첫 화면에서 묻습니다.
 *  talk: 채팅에서 온 신청이면 true. */
export function openForm({ summary, car, entry = 'quote', need, check, prefill = {}, estimate = null, talk = false, picks = [], picked = -1, finder = null, talkLog = null }) {
  const list = leadPicks(picks, picks[picked], estimate);
  lead = { car, entry, need, check, estimate, finder: finder || store.get('finder'), talkLog, ...(list && { picks, undecided: picked < 0 }) };
  $('dsum').textContent = list ? (picked < 0 ? `${list.length}대를 모두 상담사에게 보내요.` : `${list[picked]?.car || list[0].car} 외 ${list.length - 1}대를 모두 상담사에게 보내요.`) : summary;
  $('picks').innerHTML = list ? [...list.map((p, i) => tap(i, false, p.car, `${p.engine} ${p.trim}`, p.monthlyManwon ? `월 ${manwon(p.monthlyManwon)}` : '')), tap(-1, false, '아직 못 정했어요')].join('') : '';
  $('road-car').src ||= `${CAR_IMAGES.k5}?v=${IMG_VERSION}`;
  chosen = {}; press('contactChannel', null); press('contactTime', null);
  // 첫 화면에서 고른 조건(리스/렌트, 월 예산)은 다시 묻지 않고 채웁니다.
  const f = lead.finder || {};
  const fromFinder = { ...(CHOICES.contractType.includes(f.contract) && { contractType: f.contract }), ...(CHOICES.monthlyBudget.includes(f.budget) && { monthlyBudget: f.budget }) };
  const values = { ...fromFinder, ...prefill };
  for (const id of CONDS) $(id).value = CHOICES[id].includes(values[id]) ? values[id] : CHOICES[id][0];
  // 이미 아는 조건은 채워서 마지막 단계에 접어 둡니다. 함께 보내는 내용이라 몇 가지인지는 보여줍니다.
  const known = CONDS.filter(id => $(id).value !== CHOICES[id][0]).length;
  $('cond-title').textContent = known || need ? `${talk ? '채팅에서 말한' : '고르신'} 조건도 함께 보내요. 보기·고치기` : '원하는 조건 더 적기 (선택)';
  $('filled-need').hidden = !need; $('filled-need').textContent = need ? `AI에게 한 말: ${need}` : '';
  document.querySelectorAll('#form details').forEach(d => { d.open = false; });
  steps = stepsFor(list && picked < 0, false);
  $('form').hidden = false; $('done').hidden = true; moving = false;
  $('dlg').showModal(); showStep(0);
}
$('dlg').addEventListener('click', e => { if (e.target.closest('[data-close]')) $('dlg').close(); });
$('back').addEventListener('click', () => { if (at && !moving && !sending) showStep(at - 1); });
$('form').addEventListener('click', e => {
  const b = e.target.closest('[data-tap]'); if (!b || moving) return;
  const step = steps[at]; const value = b.dataset.tap;
  press(b.parentElement.id, value);
  if (step === 'picks') {
    // 못 정했으면 맨 앞 차를 기준으로 두고, 고르지 않았다는 표시를 같이 보냅니다.
    const i = Number(value); lead.undecided = i < 0; lead.car = { selection: lead.picks[Math.max(0, i)] };
  } else chosen[step] = value;
  if (step === 'channel') steps = stepsFor(steps[0] === 'picks', value === CHAT);
  if (value === OWN) { $('own').hidden = $('send').hidden = false; $('ownTime').focus(); return; }
  advance();
});
// 링크는 그대로 열리게 두고, 누르는 순간 내용만 복사합니다.
$('chat-go').addEventListener('click', () => {
  const text = $('chat-text').value; const said = ok => { $('chat-st').textContent = ok ? '복사했어요. 채팅방에 붙여 넣어 주세요.' : '위 내용을 길게 눌러 복사해 주세요.'; };
  $('chat-text').select(); const old = document.execCommand?.('copy');
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => said(true), () => said(old)); else said(old);
  drive(1, '도착했어요'); track('openchat_open', { entry: lead.entry || 'quote' });
});
$('all').addEventListener('change', () => { $('a1').checked = $('all').checked; $('a2').checked = $('all').checked && !$('share').hidden; });
for (const id of ['a1', 'a2']) $(id).addEventListener('change', () => { $('all').checked = allAgreed(); });
$('ph').addEventListener('input', e => {
  let d = e.target.value.replace(/\D/g, ''); if (d.startsWith('82')) d = '0' + d.slice(2); d = d.slice(0, 11);
  e.target.value = d.length > 7 ? `${d.slice(0, 3)}-${d.slice(3, -4)}-${d.slice(-4)}` : d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
});
$('form').addEventListener('submit', async e => {
  e.preventDefault(); if (sending || moving || !site.open) return;
  const fail = (text, id) => { $('err').textContent = text; if (id) $(id).focus(); };
  const step = steps[at];
  if (step === 'time') { if (!$('ownTime').value.trim()) return fail('편한 시간을 적어 주세요.', 'ownTime'); return showStep(at + 1); }
  if (step === 'who') {
    if (!$('nm').value.trim()) return fail('이름을 적어 주세요.', 'nm');
    if (!/^01\d-\d{3,4}-\d{4}$/.test($('ph').value)) return fail($('ph').value ? '휴대폰 번호를 확인해 주세요.' : '', 'ph');
    return showStep(at + 1);
  }
  if (step !== 'agree') return;
  if (!$('a1').checked) return fail('개인정보 수집·이용에 동의해 주세요.', 'a1');
  if (site.partners.length && !$('a2').checked) return fail('제3자 제공에 동의해야 상담을 연결할 수 있어요.', 'a2');
  sending = true; $('send').disabled = true; $('send').textContent = '신청 중이에요…'; $('err').textContent = '';
  try {
    const contactTime = chosen.time === OWN ? $('ownTime').value.trim() : chosen.time;
    const body = {
      name: $('nm').value, phone: $('ph').value, ...Object.fromEntries(CONDS.map(k => [k, $(k).value])), contactChannel: chosen.channel, contactTime,
      ...lead.car, entry: lead.entry, need: lead.need, check: lead.check, estimate: lead.estimate, picks: lead.picks, undecided: lead.undecided, website: $('website').value, source, touches, finder: lead.finder, talkLog: lead.talkLog, consentVersion: CONSENT_VERSION, partnerIds: site.partners.map(p => p.id),
      agreeCollect: $('a1').checked, agreeShare: site.partners.length > 0 && $('a2').checked, agreeMarketing: $('a3').checked,
    };
    await post('/api/lead', body);
    track('lead_submit', { entry: lead.entry || 'quote', car: lead.car?.car || '' });
    $('form').reset(); $('form').hidden = true; $('done').hidden = false; drive(1, '도착했어요'); $('dlg').scrollTop = 0;
    $('done-next').textContent = `연락 방법: ${chosen.channel === '문자' ? '문자' : '전화'}, 원하신 시간: ${contactTime}. 상담에서 실제 견적을 확정하고, 계약 의무는 없어요.`;
  } catch (err) { fail(err.message); } finally { sending = false; $('send').disabled = !site.open; $('send').textContent = '상담 신청하기'; }
});

const CONDS = Object.keys(CHOICES).filter(id => !FORM_MAIN.includes(id));
for (const id of CONDS) $(id).innerHTML = CHOICES[id].map(x => `<option>${x}</option>`).join('');
const drawChannels = () => { $('contactChannel').innerHTML = CHOICES.contactChannel.map(x => tap(x, false, x, site.openchat && x === '전화' ? '번호를 남기면 전화드려요' : site.openchat && x === '문자' ? '번호를 남기면 문자드려요' : '')).join('') + (site.openchat ? tap(CHAT, false, CHAT, '번호 없이 바로 물어봐요') : ''); };
$('contactTime').innerHTML = [...CHOICES.contactTime, OWN].map(x => tap(x, false, x)).join('');
document.querySelectorAll('.menu a').forEach(a => { if (a.pathname === location.pathname) a.setAttribute('aria-current', 'page'); });

export let site = { open: false, partners: [], ai: false, openchat: '' };
drawChannels();
export const ready = fetch('/api/site').then(r => r.json()).then(s => { site = { ...site, ...s }; }).catch(() => { /* 신청을 받지 않는 상태로 둡니다 */ }).then(() => {
  // 제휴 업체가 없으면 하우투엠이 직접 상담하므로 제3자 제공 동의를 받지 않습니다.
  const solo = !site.partners.length;
  document.querySelectorAll('[data-partners]').forEach(x => { x.textContent = site.partners.map(p => p.name).join(', '); });
  $('share').hidden = solo; $('solo').hidden = !solo || !site.open;
  $('caller').textContent = solo ? '(주)하우투엠' : '렌트카 업체 한 곳';
  $('closed').hidden = $('shut').hidden = Boolean(site.open);
  $('send').disabled = !site.open;
  drawChannels();
  if ($('dlg').open && !$('form').hidden) showStep(at); // 정보를 받기 전에 신청서를 연 경우
});

/* ── 월 납입금 추정 조건 ── */

const COND_GROUPS = [
  ['months', '계약 기간', [[36, '36개월'], [48, '48개월'], [60, '60개월']]],
  ['prepayPct', '선납금', [[0, '없음'], [10, '10%'], [20, '20%'], [30, '30%']]],
  ['depositPct', '보증금', [[0, '없음'], [10, '10%'], [20, '20%']]],
  ['km', '연 주행거리', [[10000, '1만 km'], [20000, '2만 km'], [30000, '3만 km']]],
];
/** 조건 칩 묶음 HTML. 클릭 처리는 화면 쪽에서 [data-cond]로 받습니다. */
export const condControls = cond => COND_GROUPS.map(([key, label, list]) => {
  // 말로 적은 주행거리(예: 2만 5천 km)는 칩에 없으므로 하나 더 보여줍니다.
  const opts = key === 'km' && !list.some(([v]) => v === cond.km) ? [...list, [cond.km, kmText(cond.km)]].sort((a, b) => a[0] - b[0]) : list;
  return   `<div class="cond"><span>${label}</span><div class="seg" role="group" aria-label="${label}">${opts.map(([v, text]) =>
    `<button type="button" data-cond="${key}" data-val="${v}" aria-pressed="${cond[key] === v}">${text}</button>`).join('')}</div></div>`;
}).join('');
/** 상담 신청서는 연 1·2·3만 km와 그 이상으로 받습니다. */
export const leadKm = km => (km > 30000 ? { km: 30000, text: '3만 km 넘게' } : { km: Math.max(1, Math.round(km / 10000)) * 10000, text: `${Math.max(1, Math.round(km / 10000))}만 km` });

/** 상단 무대. 뒤에 큰 영문 차 이름, 바닥에 빛 고리를 깔고 빛이 차를 한 번 훑고 지나갑니다. */
export function stageCar(key, shape, paint, name) {
  const src = CAR_IMAGES[key] || MODEL_IMAGES[key];
  const word = src ? src.split('_').slice(1).join(' ').replace('.webp', '').replaceAll('-', ' ') : '';
  const shine = src ? `<i class="shine" style="--car:url('${src}?v=${IMG_VERSION}')"></i>` : '';
  return `<div class="showroom" style="--n:${Math.max(word.length, 4)}"><i class="beam"></i><b class="word" aria-hidden="true">${esc(word)}</b><i class="ring"></i><div class="ride">${carImg(key, shape, paint, name).replace('loading="lazy"', 'fetchpriority="high"')}${shine}</div></div>`;
}

/** 견적 표에 붙이는 월 연료비 줄. 공인 연비를 모르는 차는 아무것도 붙이지 않습니다. */
export function fuelLines(selection, km, rent) {
  const f = fuelCost(selection, km);
  return f ? `<div><dt>월 ${f.type === 'ev' ? '충전비' : '연료비'} (연 ${kmText(km)})</dt><dd>${manwon(f.monthly)}</dd></div><div class="sumline"><dt>월 납입금 + ${f.type === 'ev' ? '충전비' : '연료비'}</dt><dd>${manwon(rent + f.monthly)}</dd></div>` : '';
}

export const fuelWord = type => (type === 'ev' ? '충전비' : '연료비');
/** 월 부담이 적은 순서로 만든 비교 줄. rows: compareFuel 또는 compareCars 결과 */
export function rankRows(rows) {
  const max = rows.at(-1).total;
  return rows.map((r, i) => {
    const type = r.fuel?.type || r.type; const f = r.fuel; const up = r.upfront || 0;
    const bar = (v, cls = '') => (v ? `<i${cls} style="width:${v / max * 100}%"></i>` : '');
    return `<li><div class="pic">${carImg(r.selection.car, CARS[r.selection.car].shape, '#6b7280', r.q.car)}</div>
      <div class="who"><h3>${r.q.car} <span class="ft ft-${type}">${FUEL_NAME[type]}</span></h3><p>${r.q.engine} ${r.q.trim}${f ? ` · <span class="nb">${f.eff} ${f.unit}</span>` : ''}</p></div>
      <div class="sumup"><strong>${manwon(r.total)}</strong><small>${i ? `1위보다 월 +${manwon(r.total - rows[0].total)}` : '월 부담이 가장 적어요'}</small></div>
      <div class="stack" aria-hidden="true">${bar(r.rent + up)}${f ? bar(f.monthly, ' class="fu"') : ''}</div>
      <p class="parts"><span>렌트료 ${manwon(r.rent)}</span>${f ? `<span class="pf">${fuelWord(type)} ${manwon(f.monthly)}</span>` : ''}${up ? `<span class="ps">선납금 ${won(Math.round(r.est.prepay))}을 나눈 값 ${manwon(up)}</span>` : ''}${f ? `<span class="ps">1년 ${fuelWord(type)} ${won(Math.round(f.monthly * 12))}</span>` : ''}</p>
      <button class="link" data-row="${i}">이 차로 상담 신청</button></li>`;
  }).join('');
}

/* ── 결과 공유 ── */
/** 보내는 사람이 추천 링크로 들어왔으면 그 추천 코드도 이어 붙입니다. */
export function openShare(code, text) {
  const link = `${location.origin}/?${new URLSearchParams({ r: code, utm_source: 'result_share', ...(/^[a-z0-9][a-z0-9_-]{2,29}$/.test(refCode || '') ? { ref: refCode } : {}) })}`;
  const img = `/share/${code}.jpg`;
  $('sh-img').src = img; $('sh-img').alt = `${text.title}. ${text.desc}`; $('sh-save').href = img;
  $('sh-link').value = link; $('sh-send').hidden = !navigator.share;
  $('sh-send').onclick = async () => { track('share_result', { way: 'send' }); try { await navigator.share({ title: text.title, text: text.title, url: link }); } catch { /* 보내기를 취소함 */ } };
  $('sh-copy').onclick = async () => {
    track('share_result', { way: 'copy' });
    try { await navigator.clipboard.writeText(link); $('sh-st').textContent = '링크를 복사했어요. 카톡 대화창에 붙여 넣으면 이 그림이 같이 나와요.'; } catch { $('sh-link').select(); $('sh-st').textContent = '위 링크를 길게 눌러 복사해 주세요.'; }
  };
  $('sh-st').textContent = ''; $('sh').showModal();
}
$('sh').addEventListener('click', e => { if (e.target === $('sh') || e.target.closest('[data-close]')) $('sh').close(); });
