import { CARS, quote } from './catalog.js';
import { $, art, esc, openForm, post, store, won } from './common.js';

const EXAMPLES = ['아이 둘에 캠핑을 자주 가요. 4,500만 원 안쪽으로요', '출퇴근 왕복 80km, 기름값 아끼고 싶어요', '혼자 가게 하면서 짐 실을 작은 차', '부모님까지 여섯 명이 같이 타요', '거래처 만날 때 탈 법인차'];
const PAINT = ['#3f5f8a', '#a33a2c', '#5d6670'];
const pick = (car, eng, trim, opt, why) => ({ selection: { car, eng, trim, seat: 0, awd: 0, col: 0, opt }, why });
const EXAMPLE = {
  needs: [EXAMPLES[0]], example: true,
  reply: '예시 결과예요. 네 식구와 캠핑 짐을 생각해서 실내가 넓은 SUV로 골랐어요.',
  picks: [
    pick('sorento', 1, 0, ['파노라마 선루프'], '하이브리드라 장거리 캠핑에 기름값 부담이 적고, 3열 옵션도 있어요.'),
    pick('santafe', 0, 1, ['듀얼 와이드 선루프'], '뒷문과 짐칸이 커서 텐트와 아이스박스를 싣기 편해요.'),
    pick('sportage', 1, 1, ['드라이브 와이즈', '모니터링'], '차가 조금 작아 평소 출퇴근과 주차가 편해요.'),
  ],
};
let s = store.get('ai') || EXAMPLE;
if (!s.picks?.every(p => quote(p.selection))) s = EXAMPLE;
let busy = false;

const sayNeeds = () => s.needs.join(' / ');

function draw() {
  $('said').textContent = `“${sayNeeds()}”`;
  $('say').textContent = s.reply;
  $('cards').innerHTML = s.picks.map((p, i) => {
    const q = quote(p.selection); const c = CARS[p.selection.car];
    return `<article class="card">${art(c.shape, PAINT[i])}<div><h3>${q.car}</h3><p>${q.engine} ${q.trim}</p></div><p>${esc(p.why)}</p>
      <dl>${q.lines.map(l => `<div><dt>${l[0]}</dt><dd>${l[1] ? won(l[1]) : '포함'}</dd></div>`).join('')}</dl>
      <div><small>차량 가격</small><div class="big">${won(q.sum)}</div></div>
      <button class="go" data-pick="${i}">이 차로 상담 신청</button><a class="link" href="/cars?sel=${encodeURIComponent(JSON.stringify(p.selection))}">옵션 바꾸기</a></article>`;
  }).join('');
}

async function run(text, fresh) {
  text = text.trim(); if (!text || busy) return;
  busy = true; $('ask-go').disabled = $('more-go').disabled = true;
  const before = s; const needs = fresh || s.example ? [text] : [...s.needs, text].slice(-6);
  $('said').textContent = `“${needs.join(' / ')}”`; $('say').textContent = '조건에 맞는 차를 고르고 있어요.';
  $('res').classList.add('wait'); $('res').scrollIntoView();
  try {
    const r = await post('/api/recommend', { needs, current: fresh || before.example ? [] : before.picks.map(p => p.selection) });
    s = { needs, reply: r.ai ? r.reply : `지금은 AI가 답하지 못해요. ${r.reply}`, picks: r.picks };
    store.set('ai', s); draw();
  } catch (e) { s = before; draw(); $('say').textContent = e.message; } finally {
    busy = false; $('ask-go').disabled = $('more-go').disabled = false; $('res').classList.remove('wait');
  }
}

$('chips').innerHTML = EXAMPLES.map(x => `<button type="button">${x}</button>`).join('');
$('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { $('need').value = b.textContent; run(b.textContent, true); } });
$('ask').addEventListener('submit', e => { e.preventDefault(); if (!$('need').value.trim()) { $('need').focus(); return; } run($('need').value, true); });
$('more').addEventListener('submit', e => { e.preventDefault(); const t = $('m').value; $('m').value = ''; run(t, false); });
$('cards').addEventListener('click', e => {
  const b = e.target.closest('[data-pick]'); if (!b) return;
  const { selection } = s.picks[b.dataset.pick]; const q = quote(selection);
  openForm({ summary: `${q.car} ${q.engine} ${q.trim}, 차량 가격 ${won(q.sum)}`, car: { selection }, ...(s.example ? {} : { entry: 'ai', need: sayNeeds() }) });
});
draw();
