// 추천 파트너 본인 조회 화면. 토큰 링크(?token=)로만 열리고, 고객 정보는 서버가 내보내지 않습니다.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const won = n => `${Number(n).toLocaleString('ko-KR')}원`;
const day = iso => new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
const STATUS = { pending: '지급 예정', paid: '지급 완료', cancelled: '취소' };

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3000); }

const token = new URLSearchParams(location.search).get('token');
if (!token) {
  $('hello').textContent = '파트너 전용 화면이에요.';
  $('need-token').hidden = false;
} else {
  fetch(`/api/partner?token=${encodeURIComponent(token)}`).then(async r => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || '불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
    return d;
  }).then(d => {
    $('hello').textContent = `${d.name}님, 안녕하세요.${d.active ? '' : ' 지금은 추천이 잠시 멈춰 있어요. 문의해 주세요.'}`;
    $('my-link').value = location.origin + d.link;
    $('my-cond').textContent = d.commissionType === 'fixed'
      ? `수수료 조건: 계약 1건당 ${won(d.commissionValue)}`
      : `수수료 조건: 회사 수수료의 ${d.commissionValue}%`;
    if (d.parentName) { $('my-parent').textContent = `${d.parentName}님이 등록해 주셨어요. ${d.parentName}님도 내 클릭·신청·계약 수를 볼 수 있어요. 고객 정보와 내 연락처는 보이지 않아요.`; $('my-parent').hidden = false; }
    showTeam(d);
    $('n-clicks').textContent = d.clicks.toLocaleString('ko-KR');
    $('n-leads').textContent = d.leads.toLocaleString('ko-KR');
    $('n-contracts').textContent = d.contractCount.toLocaleString('ko-KR');
    $('n-pending').textContent = won(d.pendingAmount);
    $('n-paid').textContent = won(d.paidAmount);
    $('contracts').innerHTML = d.contracts.length ? `<div class="cmp">${d.contracts.map(c => `
      <div class="cmp-row" style="grid-template-columns:minmax(0,1fr) auto">
        <span><b>${esc(c.car)}</b><br><small>${c.childName ? `${esc(c.childName)}님 소개 · ` : ''}${day(c.contractedAt)} 계약 확정${c.paidAt ? ` · ${day(c.paidAt)} 지급` : ''}</small></span>
        <span style="text-align:right"><b>${won(c.payoutAmount)}</b><br><small>${STATUS[c.status] || esc(c.status)}</small></span>
      </div>`).join('')}</div>`
      : '<p class="hint">아직 확정된 계약이 없어요. 링크를 공유해 보세요.</p>';
    const m = d.month || { clicks: 0, leads: 0, contracts: 0, amount: 0 };
    $('month-title').textContent = `${new Date().getMonth() + 1}월 실적`;
    $('m-clicks').textContent = m.clicks.toLocaleString('ko-KR');
    $('m-leads').textContent = m.leads.toLocaleString('ko-KR');
    $('m-contracts').textContent = m.contracts.toLocaleString('ko-KR');
    $('m-amount').textContent = won(m.amount);
    $('funnel').textContent = d.clicks
      ? `지금까지 클릭 ${d.clicks.toLocaleString('ko-KR')}건 중 상담 신청 ${d.leads.toLocaleString('ko-KR')}건 (${(d.leads / d.clicks * 100).toFixed(1)}%)이 들어왔어요.`
      : '아직 클릭이 없어요. 소개 문구와 함께 링크를 공유해 보세요.';
    const prog = d.progress || [];
    $('progress').innerHTML = prog.length ? `<div class="cmp">${prog.map(l => `
      <div class="cmp-row" style="grid-template-columns:minmax(0,1fr) auto">
        <span><b>${esc(l.car)}</b><br><small>${day(l.createdAt)} 상담 신청</small></span>
        <span style="text-align:right"><b>${l.contracted ? '계약 확정' : '상담 진행 중'}</b></span>
      </div>`).join('')}</div>`
      : '<p class="hint">아직 상담 신청이 없어요.</p>';
    showIntro(d);
    $('panel').hidden = false;
  }).catch(e => { $('hello').textContent = '현황을 불러오지 못했어요.'; $('err').textContent = e.message; });
}

/* ── 내가 등록한 파트너 ── 내 몫 안에서 나눠 줍니다. 정액이면 원, 정률이면 %이고, 규칙은 서버 referral.mjs의 parseChildValue와 같습니다. */
let team = { fixed: false, value: 0, list: [] };
const part = v => (team.fixed ? won(v) : `${v}%`);
const gap = v => Math.max(0, Math.round((team.value - v) * 100) / 100);
const SAMPLE = 1000000;
function drawTeam() {
  $('children').innerHTML = team.list.map((c, i) => `<div class="cmp-row" style="grid-template-columns:minmax(0,1fr) auto;padding:12px 0;border-bottom:1px solid var(--line)">
      <span><b>${esc(c.name)}</b>${c.active ? '' : ' <small>(중지)</small>'}<br><small>${esc(c.name)}님 ${part(c.value)}${team.fixed ? '<br>' : ' · '}나 ${part(c.myValue)}<br>클릭 ${c.clicks} · 신청 ${c.leads} · 계약 ${c.contracts}</small></span>
      <span style="text-align:right"><b>${won(c.myAmount)}</b><br><small>내가 받는 몫</small><br><button type="button" data-child="${i}" style="min-height:44px;margin-top:6px;padding:4px 14px;border:1px solid var(--line);border-radius:10px;background:none;color:inherit;font-weight:600">추천 링크 복사</button></span>
    </div>`).join('');
}
function drawSplit() {
  const v = Number($('c-value').value);
  if (!(v > 0) || v > team.value) { $('split').innerHTML = `<p class="intro-who">내 몫이 ${team.fixed ? '계약 1건당 ' : ''}${part(team.value)}라서 ${part(team.value)}까지 정할 수 있어요.</p>`; return; }
  if (team.fixed) { $('split').innerHTML = `<p class="intro-who"><small>이 분 소개로 계약되면 (1건당, 세금 공제 전)</small><b>이 분 ${won(v)}, 나 ${won(gap(v))}</b></p>`; return; }
  const total = Math.round(SAMPLE * team.value / 100); const child = Math.round(SAMPLE * v / 100);
  $('split').innerHTML = `<p class="intro-who"><small>이 분 소개로 계약되면</small><b>이 분 ${v}%, 나 ${gap(v)}%</b></p>
    <p class="intro-say"><small>회사 수수료가 ${won(SAMPLE)}일 때의 예시 (세금 공제 전)</small><span>이 분 ${won(child)}, 나 ${won(total - child)}</span></p>`;
}
function showTeam(d) {
  team = { fixed: d.commissionType === 'fixed', value: d.commissionValue, list: d.children };
  const mine = team.fixed ? `계약 1건당 ${part(team.value)}` : part(team.value);
  $('team').hidden = !d.canAddChildren && !d.children.length;
  $('child-form').hidden = !d.canAddChildren;
  $('team-lead').textContent = d.canAddChildren
    ? `다른 분을 등록하고 내 몫(${mine}) 안에서 나눠 줄 수 있어요. 그분 소개로 계약되면 그분은 정한 몫을, 나는 나머지를 받아요. 내가 직접 소개한 계약의 몫은 그대로예요.`
    : '지금은 새로 등록할 수 없어요. 하우투엠에 문의해 주세요.';
  $('c-value-label').textContent = team.fixed ? '이 분이 받을 금액 (계약 1건당, 원)' : '이 분이 받을 비율 (회사 수수료의 %)';
  Object.assign($('c-value'), { max: team.value, min: team.fixed ? 1000 : 0.5, step: team.fixed ? 1000 : 0.5 });
  drawTeam(); drawSplit();
}
$('c-value').addEventListener('input', drawSplit);
$('children').addEventListener('click', e => { const b = e.target.closest('[data-child]'); if (b) void copyText(location.origin + team.list[b.dataset.child].link, '추천 링크를 복사했어요.'); });
$('child-done').addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b) void copyText($(b.dataset.copy).value, '링크를 복사했어요.'); });
$('child-form').addEventListener('submit', async e => {
  e.preventDefault(); $('c-err').textContent = '';
  if (!$('c-agree').checked) { $('c-err').textContent = '등록할 분의 동의를 받았는지 확인해 주세요.'; return; }
  $('c-save').disabled = true;
  try {
    const r = await fetch('/api/partner/children', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, name: $('c-name').value, phone: $('c-phone').value, value: $('c-value').value, agree: true }) });
    const v = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(v.error || '등록하지 못했어요. 잠시 후 다시 시도해 주세요.');
    const c = v.child; team.list.push(c); e.target.reset(); drawTeam(); drawSplit();
    // 버튼마다 링크 주소만 복사합니다(안내 문구를 붙이지 않음).
    const row = (id, title, note, link) => `<p style="margin:14px 0 6px"><b>${title}</b><br><small>${note}</small></p><div class="more" style="margin:0"><input id="${id}" style="width:100%;min-width:0;min-height:48px;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:inherit" readonly aria-label="${title}" value="${esc(location.origin + link)}"><button class="go" type="button" data-copy="${id}">링크 복사</button></div>`;
    $('child-done').innerHTML = `<div class="guard ok" style="margin-top:16px"><b>${esc(c.name)}님을 등록했어요</b><p>링크 두 개를 하나씩 복사해 ${esc(c.name)}님에게만 보내 주세요.</p>
      ${row('done-ref', '추천 링크', '고객에게 보내는 링크예요.', c.link)}${row('done-mine', '전용 링크', `${esc(c.name)}님이 자기 현황을 보는 링크예요. 지금 한 번만 보여 드려요.`, c.partnerLink)}</div>`;
    $('child-done').hidden = false; $('child-done').focus();
  } catch (err) { $('c-err').textContent = err.message; } finally { $('c-save').disabled = false; }
});

/* ── 소개 인사: 성별·나이대와 동의 ── 값은 서버 referral.mjs의 GENDERS, AGE_GROUPS와 같습니다. */
const INTRO = { gender: ['여성', '남성', '밝히지 않음'], age: ['20대 이하', '30대', '40대', '50대', '60대 이상'] };
let me = ''; const intro = { gender: null, age: null }; let introSaved = false;
function drawIntro() {
  for (const key of ['gender', 'age']) $(key).innerHTML = INTRO[key].map(v => `<button type="button" data-intro="${key}" data-val="${v}" aria-pressed="${intro[key] === v}">${v}</button>`).join('');
  const about = [intro.age, intro.gender !== '밝히지 않음' && intro.gender].filter(Boolean).join(' ');
  $('intro-who').textContent = `소개한 분: ${me}님${about ? ` (${about})` : ''}`;
  $('intro-say').textContent = `안녕하세요, 하우투카에서 상담을 맡은 카매니저예요. ${me}님 소개로 연락드렸어요. 소개받고 오신 만큼 더 꼼꼼히 봐 드릴게요. 어떤 차를 생각하고 계세요?`;
  $('intro-clear').hidden = !introSaved; $('intro-save').textContent = introSaved ? '바꾼 내용 저장하기' : '저장하기';
}
function showIntro(d) {
  me = d.name; intro.gender = d.intro.gender; intro.age = d.intro.ageGroup; introSaved = d.intro.agree;
  $('intro-agree').checked = introSaved;
  $('companies').textContent = d.companies.length ? `(지금은 ${d.companies.join(', ')})` : '';
  drawIntro();
}
$('intro').addEventListener('click', e => {
  const b = e.target.closest('[data-intro]'); if (!b) return;
  const { intro: key, val } = b.dataset; intro[key] = val; drawIntro();
  $(key).querySelector(`[data-val="${val}"]`).focus();
});
async function saveIntro(agree) {
  $('intro-err').textContent = '';
  const btn = $(agree ? 'intro-save' : 'intro-clear'); btn.disabled = true;
  try {
    const r = await fetch('/api/partner', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, gender: intro.gender, ageGroup: intro.age, agree }) });
    const v = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(v.error || '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    intro.gender = v.gender; intro.age = v.ageGroup; introSaved = v.agree; $('intro-agree').checked = v.agree; drawIntro();
    toast(agree ? '저장했어요. 카매니저가 내 소개라고 인사할게요.' : '동의를 거두고 성별과 나이대를 지웠어요.');
  } catch (e) { $('intro-err').textContent = e.message; } finally { btn.disabled = false; }
}
$('intro-save').addEventListener('click', () => {
  const miss = !intro.gender ? '성별을 골라 주세요.' : !intro.age ? '나이대를 골라 주세요.' : !$('intro-agree').checked ? '카매니저에게 알려 주려면 정보 제공 동의가 필요해요.' : '';
  if (miss) { $('intro-err').textContent = miss; return; }
  void saveIntro(true);
});
$('intro-clear').addEventListener('click', () => void saveIntro(false));

const shareText = () => `차, 어떻게 고르고 렌트해요?\n가족·용도·월 예산만 적으면 AI가 예산에 맞는 장기렌트 견적을 골라줘요. 예산 넘는 견적은 넘는다고 표시해줘서 믿을 만해요.${introSaved ? '\n상담을 신청하면 카매니저가 제 소개인 걸 알고 친절하게 안내해 줘요.' : ''}\n${$('my-link').value}`;
async function copyText(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { toast('복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.'); }
}
$('copy-text').addEventListener('click', () => copyText(shareText(), '소개 문구를 복사했어요.'));
$('share-link').addEventListener('click', async () => {
  if (navigator.share) { try { await navigator.share({ title: '하우투카 HOWTO car', text: shareText(), url: $('my-link').value }); } catch {} }
  else copyText(shareText(), '소개 문구를 복사했어요. 붙여넣어 공유하세요.');
});
$('copy-link').addEventListener('click', async () => {
  const link = $('my-link').value;
  try { await navigator.clipboard.writeText(link); toast('링크를 복사했어요.'); }
  catch { $('my-link').select(); document.execCommand('copy'); toast('링크를 복사했어요.'); }
});
