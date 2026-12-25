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
    $('n-clicks').textContent = d.clicks.toLocaleString('ko-KR');
    $('n-leads').textContent = d.leads.toLocaleString('ko-KR');
    $('n-contracts').textContent = d.contractCount.toLocaleString('ko-KR');
    $('n-pending').textContent = won(d.pendingAmount);
    $('n-paid').textContent = won(d.paidAmount);
    $('contracts').innerHTML = d.contracts.length ? `<div class="cmp">${d.contracts.map(c => `
      <div class="cmp-row" style="grid-template-columns:minmax(0,1fr) auto">
        <span><b>${esc(c.car)}</b><br><small>${day(c.contractedAt)} 계약 확정${c.paidAt ? ` · ${day(c.paidAt)} 지급` : ''}</small></span>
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
