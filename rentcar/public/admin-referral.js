// 부업 파트너 관리자 화면. 관리자 토큰은 이 브라우저 localStorage에만 보관합니다.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const won = n => `${Number(n).toLocaleString('ko-KR')}원`;
const day = iso => new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
const condText = p => p.commissionType === 'fixed' ? `정액 ${won(p.commissionValue)}/건` : `정률 ${p.commissionValue}%`;

const STATUS = { pending: '지급 예정', paid: '지급 완료', cancelled: '취소' };

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500); }
const fail = e => { $('err').textContent = e.message || String(e); };

const token = () => localStorage.getItem('referralAdminToken') || '';
async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', 'x-admin-token': token(), ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '요청이 실패했어요.');
  return data;
}
const copy = async text => { try { await navigator.clipboard.writeText(text); toast('복사했어요.'); } catch { toast(text); } };

let partners = [];
function renderPartners() {
  $('partners').innerHTML = partners.length ? partners.map(p => `
    <article class="card" style="margin-bottom:14px" data-partner="${p.id}">
      <div class="row"><h3>${esc(p.name)} <small>(${esc(p.code)})</small></h3>
        <span class="tag ${p.active ? 'check' : ''}">${p.active ? '활성' : '중지'}</span></div>
      <p><small>${p.parentName ? `${esc(p.parentName)}님 아래 파트너 · ` : ''}${esc(p.phone)} · ${condText(p)} · 클릭 ${p.clicks} · 신청 ${p.leads} · 계약 ${p.contracts}<br>
      지급 예정 ${won(p.pendingAmount)} · 지급 완료 ${won(p.paidAmount)}</small></p>
      <div class="g">
        <div class="f"><label>수수료 방식</label>
          <select data-field="type">
            <option value="fixed" ${p.commissionType === 'fixed' ? 'selected' : ''}>정액 (원/건)</option>
            <option value="rate" ${p.commissionType === 'rate' ? 'selected' : ''}>정률 (회사 수수료의 %)</option>
          </select></div>
        <div class="f"><label>값</label><input data-field="value" type="number" min="0" step="any" value="${p.commissionValue}"></div>
      </div>
      <div class="chips" style="margin:0">
        <button type="button" data-act="save-cond">조건 저장</button>
        <button type="button" data-act="toggle">${p.active ? '중지하기' : '다시 켜기'}</button>
        <button type="button" data-act="copy-link">추천 링크 복사</button>
        <button type="button" data-act="copy-partner">파트너 전용 링크 복사</button>
      </div>
      <p class="fine">조건을 바꿔도 이미 확정된 계약 지급액은 바뀌지 않아요.</p>
    </article>`).join('')
    : '<p class="hint">아직 등록된 파트너가 없어요.</p>';
}

function renderLeads(leads) {
  $('leads').innerHTML = leads.length ? leads.map(l => `
    <article class="card" style="margin-bottom:14px" data-lead="${l.id}">
      <div class="row"><h3>${esc(l.name)} · ${esc(l.car)}</h3><small>${day(l.createdAt)} 신청</small></div>
      <p><small>파트너 ${esc(l.partnerName)} (${esc(l.partnerCode)})</small></p>
      ${l.contractId ? `<p><b>계약 확정</b> · 지급액 ${won(l.payoutAmount)} · ${STATUS[l.contractStatus] || esc(l.contractStatus)}${l.parentStatus ? `<br>${esc(l.parentName)}님 몫 ${won(l.parentPayoutAmount)} · ${STATUS[l.parentStatus]}` : ''}</p>
        <div class="chips" style="margin:0">
          ${l.contractStatus === 'pending' ? `<button type="button" data-act="pay" data-contract="${l.contractId}">지급 완료 처리</button>
          <button type="button" data-act="cancel" data-contract="${l.contractId}">계약 취소</button>` : ''}
          ${l.parentStatus === 'pending' ? `<button type="button" data-act="pay" data-target="parent" data-contract="${l.contractId}">${esc(l.parentName)}님 몫 지급 완료 처리</button>` : ''}
          ${l.contractStatus === 'cancelled' ? `<button type="button" data-act="uncancel" data-contract="${l.contractId}">지급 예정으로 되돌리기</button>` : ''}
        </div>`
      : `<div class="more" style="margin:0">
          <input data-field="company" type="number" min="0" step="1" placeholder="회사 수수료 (원). 정액 파트너는 비워도 돼요" aria-label="회사 수수료">
          <button class="go" type="button" data-act="contract">계약 확정</button>
        </div>`}
    </article>`).join('')
    : '<p class="hint">아직 추천 링크로 들어온 신청이 없어요.</p>';
}

async function load() {
  if (!token()) return;
  try {
    $('err').textContent = '';
    const [p, l] = await Promise.all([api('/api/admin/referral/partners'), api('/api/admin/referral/leads')]);
    partners = p.partners;
    renderPartners();
    renderLeads(l.leads);
  } catch (e) { fail(e); }
}

$('admin-token').value = token();
$('save-token').addEventListener('click', () => {
  localStorage.setItem('referralAdminToken', $('admin-token').value.trim());
  load();
});

const syncValueLabel = () => { $('p-value-label').textContent = $('p-type').value === 'fixed' ? '건당 금액 (원)' : '회사 수수료의 몇 %'; };
$('p-type').addEventListener('change', syncValueLabel);
syncValueLabel();

$('partner-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    const { partner } = await api('/api/admin/referral/partners', {
      method: 'POST',
      body: JSON.stringify({
        name: $('p-name').value, phone: $('p-phone').value, code: $('p-code').value || undefined,
        commissionType: $('p-type').value, commissionValue: Number($('p-value').value),
      }),
    });
    const link = `${location.origin}/?ref=${partner.code}`;
    const mine = `${location.origin}/partner?token=${partner.token}`;
    $('created').hidden = false;
    $('created').innerHTML = `<div class="guard ok" style="margin-top:16px"><b>${esc(partner.name)}님 등록 완료 (${condText(partner)})</b>
      <p>추천 링크: ${esc(link)}<br>파트너 전용 현황 링크: ${esc(mine)}</p>
      <p>두 링크를 파트너에게 보내 주세요.</p></div>`;
    e.target.reset(); syncValueLabel();
    await load();
  } catch (err) { fail(err); }
});

document.addEventListener('click', async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('[data-partner], [data-lead]');
  try {
    $('err').textContent = '';
    if (btn.dataset.act === 'copy-link' || btn.dataset.act === 'copy-partner') {
      const p = partners.find(x => x.id === Number(card.dataset.partner));
      return copy(btn.dataset.act === 'copy-link' ? `${location.origin}/?ref=${p.code}` : `${location.origin}/partner?token=${p.token}`);
    }
    if (btn.dataset.act === 'save-cond') {
      await api(`/api/admin/referral/partners/${card.dataset.partner}`, {
        method: 'PATCH',
        body: JSON.stringify({
          commissionType: card.querySelector('[data-field=type]').value,
          commissionValue: Number(card.querySelector('[data-field=value]').value),
        }),
      });
      toast('조건을 저장했어요.');
    } else if (btn.dataset.act === 'toggle') {
      const p = partners.find(x => x.id === Number(card.dataset.partner));
      await api(`/api/admin/referral/partners/${p.id}`, { method: 'PATCH', body: JSON.stringify({ active: !p.active }) });
      toast(p.active ? '파트너를 중지했어요. 링크로는 더 이상 귀속되지 않아요.' : '파트너를 다시 켰어요.');
    } else if (btn.dataset.act === 'contract') {
      const company = card.querySelector('[data-field=company]').value;
      const { contract } = await api('/api/admin/referral/contracts', {
        method: 'POST',
        body: JSON.stringify({ leadId: Number(card.dataset.lead), companyCommission: company === '' ? undefined : Number(company) }),
      });
      toast(`계약 확정. 지급액은 ${won(contract.payoutAmount)}이에요.`);
    } else if (['pay', 'cancel', 'uncancel'].includes(btn.dataset.act)) {
      const status = { pay: 'paid', cancel: 'cancelled', uncancel: 'pending' }[btn.dataset.act];
      await api(`/api/admin/referral/contracts/${btn.dataset.contract}`, { method: 'PATCH', body: JSON.stringify({ status, target: btn.dataset.target }) });
      toast('처리했어요.');
    }
    await load();
  } catch (err) { fail(err); }
});

load();
