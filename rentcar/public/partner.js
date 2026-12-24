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
    $('panel').hidden = false;
  }).catch(e => { $('hello').textContent = '현황을 불러오지 못했어요.'; $('err').textContent = e.message; });
}

const shareText = () => `차, 어떻게 고르고 렌트해요?\n가족·용도·월 예산만 적으면 AI가 예산에 맞는 장기렌트 견적을 골라줘요. 예산 넘는 견적은 넘는다고 표시해줘서 믿을 만해요.\n${$('my-link').value}`;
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
