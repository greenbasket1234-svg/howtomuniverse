import { CHECK_ITEMS, COMPARE_KEYS } from './catalog.js';
import { $, esc, openForm, post, ready, track, site, won } from './common.js';

const full = n => `${n.toLocaleString('ko-KR')}원`;
const man = n => won(Math.round(n / 1e4));
const ok = found => ({ state: 'ok', found }); const none = { state: 'missing', found: '' };
let r = {
  example: true, car: '쏘렌토 1.6 터보 하이브리드 노블레스', model: '쏘렌토', monthly: 698000, months: 60, prepay: 4637000, deposit: null, summary: '',
  items: { months: ok('60개월'), km: ok('연 20,000km'), prepay: ok('선납금 4,637,000원'), residual: none, service: none, ins: ok('만 26세 이상'), deduct: none, cancel: none, over: none, extra: none },
};
let photo = null; let pdf = null;
const missing = () => CHECK_ITEMS.filter(([k]) => r.items[k].state !== 'ok');

function draw() {
  const miss = missing(); const name = r.car || r.model;
  $('h').textContent = `${r.example ? '예시 결과: ' : ''}${miss.length ? `더 확인할 조건이 ${miss.length}가지 있어요` : '주요 조건이 모두 적혀 있어요'}`;
  $('sum').textContent = r.summary || (miss.length ? `${miss.slice(0, 3).map(i => i[1]).join(', ')}부터 물어보면 다른 견적과 제대로 비교할 수 있어요.` : '다른 견적도 같은 조건으로 받아 비교해 보세요.');
  const all = r.monthly && r.months ? r.monthly * r.months + (r.prepay || 0) : null;
  $('kp').innerHTML = [
    ['월 납입금', r.monthly ? full(r.monthly) : '못 찾았어요', name],
    ['계약 기간', r.months ? `${r.months}개월` : '못 찾았어요', ''],
    ['계약 기간에 내는 돈', all ? man(all) : '계산할 수 없어요', all ? (r.prepay ? '월 납입금 합계와 선납금을 더했어요. 보증금은 뺐어요.' : '월 납입금 합계예요. 선납금이 있으면 더해야 해요.') : '월 납입금과 기간이 필요해요.'],
  ].map(k => `<div>${k[0]}<b>${esc(k[1])}</b><small>${esc(k[2])}</small></div>`).join('');
  // 결과를 네 묶음으로: 확인된 조건, 빠진 조건, 확인이 필요한 조건(애매하거나 읽지 못함), 다른 견적과 비교할 때 볼 것
  const label = { missing: '안 적힘', check: '확인 필요', ok: '적혀 있음' };
  const row = ([k, title, , why]) => {
    const { state, found } = r.items[k] || none;
    return `<div class="it"><span class="tag ${state}">${label[state]}</span><div><h3>${title}</h3>${found ? `<p>${esc(found)}</p>` : ''}${state === 'ok' ? '' : `<p>${why}</p>`}</div></div>`;
  };
  const group = (title, list, note = '') => (list.length ? `<h3 class="grp">${title} <small>${list.length}</small></h3>${note ? `<p class="grp-note">${note}</p>` : ''}${list.map(row).join('')}` : '');
  const by = st => CHECK_ITEMS.filter(([k]) => (r.items[k] || none).state === st);
  const cmp = CHECK_ITEMS.filter(([k]) => COMPARE_KEYS.includes(k));
  $('items').innerHTML = [
    group('빠진 조건', by('missing'), '견적서에 없는 조건이에요. 업체에 꼭 물어보세요.'),
    group('확인이 필요한 조건', by('check'), '적혀 있지만 뜻이 애매하거나, 흐려서 읽지 못한 칸이에요. 짐작해서 채우지 않았어요.'),
    group('확인된 조건', by('ok')),
    `<h3 class="grp">다른 견적과 비교할 때 볼 것</h3><p class="grp-note">이 조건이 같아야 월 납입금을 그대로 비교할 수 있어요.</p><ul class="cmp-keys">${cmp.map(([k, title]) => { const it = r.items[k] || none; return `<li><b>${title}</b><span>${it.state === 'ok' ? esc(it.found) : it.state === 'check' ? '확인 필요' : '안 적힘'}</span></li>`; }).join('')}</ul>`,
  ].join('');
  $('qs').innerHTML = (miss.length ? miss : CHECK_ITEMS.slice(3, 6)).map(i => `<li>${i[2]}</li>`).join('');
}

/** 사진을 긴 변 1600px JPEG로 줄입니다. */
async function shrink(file) {
  const img = await createImageBitmap(file); const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return { type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] };
}

$('pic').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  photo = null; pdf = null;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (file.size > 4 * 1024 * 1024) { $('picl').textContent = '사진·PDF 올리기'; $('st').textContent = 'PDF가 4MB보다 커요. 견적이 있는 쪽만 저장하거나 사진으로 올려 주세요.'; return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer()); let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      pdf = btoa(bin);
      $('picl').textContent = 'PDF 바꾸기'; $('st').textContent = `${file.name}을 골랐어요. 점검하기를 누르면 AI가 읽도록 미국 Anthropic에 전송돼요.`;
    } catch { pdf = null; $('picl').textContent = '사진·PDF 올리기'; $('st').textContent = '이 PDF는 열 수 없어요. 사진으로 올려 주세요.'; }
    return;
  }
  try { photo = await shrink(file); $('picl').textContent = '사진 바꾸기'; $('st').textContent = '사진을 골랐어요. 점검하기를 누르면 AI가 읽도록 미국 Anthropic에 전송돼요.'; } catch { photo = null; $('picl').textContent = '사진·PDF 올리기'; $('st').textContent = '이 사진은 열 수 없어요. JPG, PNG 사진이나 PDF로 올려 주세요.'; }
});
$('in').addEventListener('submit', async e => {
  e.preventDefault(); const text = $('t').value.trim();
  if (!text && !photo && !pdf) { $('st').textContent = '견적 내용을 붙여 넣거나 사진·PDF를 올려 주세요.'; $('t').focus(); return; }
  $('in-go').disabled = true; $('in-go').textContent = '읽고 있어요'; $('res').classList.add('wait');
  try {
    r = await post('/api/check', { text, image: photo, pdf }); track('quote_check', { file: pdf ? 'pdf' : photo ? 'image' : 'text' }); draw();
    $('st').textContent = r.ai ? '점검을 마쳤어요.' : '지금은 AI가 답하지 못해서 글에 적힌 단어만 찾아 점검했어요.';
    $('res').scrollIntoView();
  } catch (err) { $('st').textContent = err.message; } finally { $('in-go').disabled = false; $('in-go').textContent = 'AI로 점검하기'; $('res').classList.remove('wait'); }
});
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText([...$('qs').children].map((l, i) => `${i + 1}. ${l.textContent}`).join('\n')); $('copy').textContent = '복사했어요'; } catch { $('copy').textContent = '복사하지 못했어요'; }
  setTimeout(() => { $('copy').textContent = '질문 복사'; }, 2000);
});
$('cta').addEventListener('click', () => {
  // 예시 결과를 고객의 견적으로 보내지 않습니다.
  if (r.example) { openForm({ summary: '장기렌트 견적 상담을 신청해요. 차종과 조건은 상담에서 정해요.', car: { model: '차종 상담' } }); return; }
  const miss = missing().length;
  const all = r.monthly && r.months ? r.monthly * r.months + (r.prepay || 0) : null;
  const terms = [r.car || r.model, r.months && `${r.months}개월`, r.items.km.found, r.monthly && `월 ${full(r.monthly)}`, all && `총 ${man(all)}`].filter(Boolean).join(', ');
  const kmPrefill = /3\s*만/.test(r.items.km.found) ? '3만 km' : /1\s*만/.test(r.items.km.found) ? '1만 km' : '2만 km';
  openForm({ summary: `${terms ? `${terms} 조건으로` : '점검한 조건으로'} 새 견적 상담을 신청해요.${miss ? ` 빠진 조건 ${miss}가지도 함께 확인해 주세요.` : ''}`, car: { model: r.model || '차종 상담' }, entry: 'check', check: r, prefill: { term: r.months ? `${r.months}개월` : '상담 후 결정', km: kmPrefill } });
});
draw();
await ready;
$('picl').hidden = !site.ai;
