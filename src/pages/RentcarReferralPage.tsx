import { useEffect, useState, type FormEvent } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel, ControlStatus } from '../control/ControlUi';
import { errMsg, json, phoneText, saveWithToast, timeText, aboutPerson } from '../features/howtocar/shared';
import { apiFetch } from '../hooks/useApi';
import { showToast } from '../utils/saveToast';

/** 하우투카 > 부업 파트너 (회사 직원 전용): 추천 링크 파트너를 등록하고, 계약이 되면 수수료를 확정해 지급합니다.
 *  수수료 조건은 사람마다 다릅니다. 정액(계약 건당 원) 또는 정률(회사 수수료의 %) 중 골라 값을 입력합니다. */
type CommissionType = 'fixed' | 'rate';
type Partner = {
  id: string; code: string; name: string; phone: string; token: string;
  commissionType: CommissionType; commissionValue: number; active: boolean; createdAt: string;
  gender: string | null; ageGroup: string | null; introAgreed: boolean;
  clicks: number; leads: number; contracts: number; pendingAmount: number; paidAmount: number;
};
type RefLead = {
  id: string; createdAt: string; name: string; car: string;
  partnerId: string; partnerName: string; partnerCode: string;
  commissionType: CommissionType; commissionValue: number;
  contractId: string | null; companyCommission: number | null; payoutAmount: number | null;
  contractStatus: 'pending' | 'paid' | 'cancelled' | null; contractedAt: string | null; paidAt: string | null;
};

const SITE = 'https://car.howtom.co.kr';
const refLink = (p: Partner) => `${SITE}/?ref=${p.code}`;
const partnerLink = (p: Partner) => `${SITE}/partner?token=${p.token}`;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const conditionText = (type: CommissionType, value: number) => (type === 'fixed' ? `정액 건당 ${won(value)}` : `정률 회사 수수료의 ${value}%`);
const payoutPreview = (type: CommissionType, value: number, companyCommission: number) =>
  (type === 'fixed' ? Math.round(value) : Math.round(companyCommission * value / 100));

async function copyText(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); showToast(done); }
  catch { showToast('복사하지 못했어요. 링크를 직접 복사해 주세요.', 'error'); }
}

/** 정액/정률 고르기와 값 입력. 등록 폼과 조건 수정에서 같이 씁니다. */
function CommissionFields({ type, value, onType, onValue, idPrefix }: {
  type: CommissionType; value: string; onType: (t: CommissionType) => void; onValue: (v: string) => void; idPrefix: string;
}) {
  return (
    <>
      <label>수수료 방식
        <select className="hc-field" aria-label="수수료 방식" value={type} onChange={e => onType(e.target.value as CommissionType)}>
          <option value="fixed">정액 (계약 건당)</option>
          <option value="rate">정률 (회사 수수료의 %)</option>
        </select>
      </label>
      <label>{type === 'fixed' ? '건당 금액 (원)' : '회사 수수료의 (%)'}
        <input className="hc-field" id={`${idPrefix}-value`} required type="number" min={0} max={type === 'fixed' ? 10000000 : 100}
          step={type === 'fixed' ? 1000 : 0.5} inputMode="decimal" placeholder={type === 'fixed' ? '예: 200000' : '예: 20'}
          value={value} onChange={e => onValue(e.target.value)} />
      </label>
    </>
  );
}

export function RentcarReferralPage() {
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [leads, setLeads] = useState<RefLead[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', code: '', commissionType: 'fixed' as CommissionType, commissionValue: '' });
  const [created, setCreated] = useState<Partner | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ commissionType: 'fixed' as CommissionType, commissionValue: '' });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [companyCommission, setCompanyCommission] = useState('');

  const refresh = async () => {
    try {
      const [p, l] = await Promise.all([
        apiFetch<{ partners: Partner[] }>('/rentcar/referral/partners'),
        apiFetch<{ leads: RefLead[] }>('/rentcar/referral/leads'),
      ]);
      setPartners(p.partners); setLeads(l.leads); setError('');
    } catch (e) { setError(errMsg(e)); setPartners([]); }
  };
  useEffect(() => { void refresh(); }, []);

  const run = async (path: string, init: RequestInit, done: string) => { const ok = await saveWithToast(path, init, done); if (ok) await refresh(); return ok; };

  const addPartner = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await apiFetch<{ partner: Partner }>('/rentcar/referral/partners', json('POST', {
        name: form.name, phone: form.phone, code: form.code || undefined,
        commissionType: form.commissionType, commissionValue: Number(form.commissionValue),
      }));
      setCreated(r.partner);
      setForm({ name: '', phone: '', code: '', commissionType: 'fixed', commissionValue: '' });
      showToast('파트너를 등록했어요. 아래 링크 두 개를 파트너에게 주세요.');
      await refresh();
    } catch (err) { showToast(errMsg(err), 'error'); }
  };

  const saveCondition = async (p: Partner) => {
    const ok = await run(`/rentcar/referral/partners/${p.id}`,
      json('PATCH', { commissionType: editForm.commissionType, commissionValue: Number(editForm.commissionValue) }),
      '수수료 조건을 바꿨어요. 이미 확정된 계약 지급액은 그대로예요.');
    if (ok) setEditing(null);
  };

  const confirmContract = async (lead: RefLead) => {
    const ok = await run('/rentcar/referral/contracts',
      json('POST', { leadId: lead.id, companyCommission: Number(companyCommission || 0) }),
      '계약을 확정했어요. 지급 예정에 들어갔어요.');
    if (ok) { setConfirming(null); setCompanyCommission(''); }
  };

  const list = partners || [];
  const summary = [
    { label: '파트너', value: `${list.length}명`, bg: '#1f4fa3', fg: '#eaf2ff' },
    { label: '누적 신청', value: `${list.reduce((s, p) => s + p.leads, 0)}건`, bg: '#b4c8e4', fg: '#22344f' },
    { label: '계약', value: `${list.reduce((s, p) => s + p.contracts, 0)}건`, bg: '#d3edbf', fg: '#1f5a23' },
    { label: '지급 예정', value: won(list.reduce((s, p) => s + p.pendingAmount, 0)), bg: '#ffcba8', fg: '#7a3208' },
  ];
  const contracts = leads.filter(l => l.contractId);

  return (
    <div className="ctrl-page">
      <PageHeader title="부업 파트너" description="추천 링크로 들어온 상담이 계약까지 되면 파트너에게 수수료를 줘요. 조건은 사람마다 정액(건당 금액)이나 정률(회사 수수료의 %)로 다르게 정할 수 있어요." />
      {error && <ControlEmpty>{error}</ControlEmpty>}

      <div className="hc-summary" style={{ gridTemplateColumns: 'repeat(4,minmax(0,1fr))', marginBottom: 12 }} aria-label="부업 파트너 요약">
        {summary.map(s => <button key={s.label} type="button" style={{ background: s.bg, color: s.fg, cursor: 'default' }}><b>{s.value}</b>{s.label}</button>)}
      </div>

      <ControlPanel title="파트너 등록" description="등록하면 추천 링크와 파트너 전용 현황 링크가 나와요. 링크로 들어온 신청은 30일 안에 신청하면 그 파트너 것으로 잡히고, 본인 번호 신청은 세지 않아요.">
        <form className="hc-form" onSubmit={e => void addPartner(e)}>
          <label>이름<input className="hc-field" required maxLength={30} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></label>
          <label>휴대폰 번호<input className="hc-field" required inputMode="tel" placeholder="010-0000-0000" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} /></label>
          <label>링크 코드 (비우면 자동 생성)<input className="hc-field" autoCapitalize="none" placeholder="예: minsu" maxLength={30} value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value.toLowerCase() }))} /></label>
          <CommissionFields idPrefix="new" type={form.commissionType} value={form.commissionValue}
            onType={t => setForm(f => ({ ...f, commissionType: t }))} onValue={v => setForm(f => ({ ...f, commissionValue: v }))} />
          <button type="submit" className="btn primary">파트너 등록</button>
        </form>
        {created && (
          <div className="hc-filters" style={{ marginTop: 12 }}>
            <span style={{ marginLeft: 0 }}><b>{created.name}</b>님 링크가 나왔어요. 두 개를 파트너에게 주세요.</span>
            <button type="button" className="btn secondary" onClick={() => void copyText(refLink(created), '추천 링크를 복사했어요.')}>추천 링크 복사</button>
            <button type="button" className="btn secondary" onClick={() => void copyText(partnerLink(created), '파트너 전용 현황 링크를 복사했어요.')}>전용 현황 링크 복사</button>
          </div>
        )}
      </ControlPanel>

      <ControlPanel title="파트너 목록" description="조건을 바꿔도 이미 확정된 계약 지급액은 그대로예요. 끄면 그 링크로는 새 신청이 잡히지 않아요. 전용 현황 링크는 본인만 볼 수 있으니 파트너에게만 주세요.">
        {partners === null ? <ControlEmpty>불러오는 중...</ControlEmpty> : !list.length ? <ControlEmpty>아직 등록한 파트너가 없어요.</ControlEmpty> : (
          <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
            <table className="hc-table">
              <thead><tr><th>파트너</th><th>조건</th><th>클릭</th><th>신청</th><th>계약</th><th>지급 예정</th><th>지급 완료</th><th>상태</th><th>관리</th></tr></thead>
              <tbody>
                {list.map(p => (
                  <tr key={p.id}>
                    <td data-label="파트너"><b>{p.name}</b><span className="hc-sub">{phoneText(p.phone)} · 코드 {p.code}</span><span className="hc-sub">{p.introAgreed ? `소개 인사 동의함 · ${aboutPerson(p.gender, p.ageGroup)}` : '소개 인사 동의 전 (본인이 전용 링크에서 입력)'}</span></td>
                    <td data-label="조건">{conditionText(p.commissionType, p.commissionValue)}</td>
                    <td data-label="클릭">{p.clicks}</td>
                    <td data-label="신청">{p.leads}</td>
                    <td data-label="계약">{p.contracts}</td>
                    <td data-label="지급 예정">{won(p.pendingAmount)}</td>
                    <td data-label="지급 완료">{won(p.paidAmount)}</td>
                    <td data-label="상태"><ControlStatus tone={p.active ? 'success' : 'neutral'}>{p.active ? '사용 중' : '중지'}</ControlStatus></td>
                    <td>
                      {editing === p.id ? (
                        <div className="hc-form" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))' }}>
                          <CommissionFields idPrefix={`edit-${p.id}`} type={editForm.commissionType} value={editForm.commissionValue}
                            onType={t => setEditForm(f => ({ ...f, commissionType: t }))} onValue={v => setEditForm(f => ({ ...f, commissionValue: v }))} />
                          <div className="hc-actions">
                            <button type="button" className="btn primary" onClick={() => void saveCondition(p)}>저장</button>
                            <button type="button" className="btn secondary" onClick={() => setEditing(null)}>취소</button>
                          </div>
                        </div>
                      ) : (
                        <div className="hc-actions">
                          <button type="button" className="btn secondary" onClick={() => void copyText(refLink(p), '추천 링크를 복사했어요.')}>추천 링크</button>
                          <button type="button" className="btn secondary" onClick={() => void copyText(partnerLink(p), '파트너 전용 현황 링크를 복사했어요.')}>전용 링크</button>
                          <button type="button" className="btn secondary" onClick={() => { setEditing(p.id); setEditForm({ commissionType: p.commissionType, commissionValue: String(p.commissionValue) }); }}>조건 수정</button>
                          <button type="button" className="btn secondary" onClick={() => void run(`/rentcar/referral/partners/${p.id}`, json('PATCH', { active: !p.active }), p.active ? '파트너를 중지했어요.' : '파트너를 다시 켰어요.')}>{p.active ? '중지' : '다시 사용'}</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ControlPanel>

      <ControlPanel title="추천으로 들어온 신청" description="계약이 되면 회사 수수료를 입력하고 확정하세요. 정률 파트너는 그 금액의 %로, 정액 파트너는 정한 금액으로 지급액이 계산돼요.">
        {!leads.length ? <ControlEmpty>아직 추천 링크로 들어온 신청이 없어요.</ControlEmpty> : (
          <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
            <table className="hc-table">
              <thead><tr><th>날짜</th><th>고객</th><th>차종</th><th>파트너</th><th>계약</th></tr></thead>
              <tbody>
                {leads.map(l => (
                  <tr key={l.id}>
                    <td data-label="날짜" className="hc-nowrap">{timeText(l.createdAt)}</td>
                    <td data-label="고객"><b>{l.name}</b></td>
                    <td data-label="차종">{l.car}</td>
                    <td data-label="파트너">{l.partnerName}<span className="hc-sub">{conditionText(l.commissionType, l.commissionValue)}</span></td>
                    <td data-label="계약">
                      {l.contractId ? (
                        <>{l.contractStatus === 'paid' ? '지급 완료' : l.contractStatus === 'cancelled' ? '취소됨' : '지급 예정'} · {won(l.payoutAmount || 0)}</>
                      ) : confirming === l.id ? (
                        <div className="hc-filters" style={{ margin: 0 }}>
                          <input className="hc-field" aria-label="회사 수수료" type="number" min={0} step={10000} inputMode="numeric"
                            placeholder={l.commissionType === 'rate' ? '회사 수수료 (원)' : '회사 수수료 (선택)'}
                            value={companyCommission} onChange={e => setCompanyCommission(e.target.value)} />
                          <span style={{ marginLeft: 0 }}>지급액 {won(payoutPreview(l.commissionType, l.commissionValue, Number(companyCommission || 0)))}</span>
                          <button type="button" className="btn primary" onClick={() => void confirmContract(l)}>계약 확정</button>
                          <button type="button" className="btn secondary" onClick={() => { setConfirming(null); setCompanyCommission(''); }}>취소</button>
                        </div>
                      ) : (
                        <button type="button" className="btn secondary" onClick={() => { setConfirming(l.id); setCompanyCommission(''); }}>계약 확정하기</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ControlPanel>

      <ControlPanel title="계약·지급" description="개인에게 지급할 때는 3.3% 원천징수 후 지급하는 게 원칙이에요.">
        {!contracts.length ? <ControlEmpty>아직 확정된 계약이 없어요.</ControlEmpty> : (
          <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
            <table className="hc-table">
              <thead><tr><th>계약일</th><th>고객·차종</th><th>파트너</th><th>회사 수수료</th><th>지급액</th><th>상태</th><th>관리</th></tr></thead>
              <tbody>
                {contracts.map(l => (
                  <tr key={l.contractId}>
                    <td data-label="계약일" className="hc-nowrap">{l.contractedAt ? timeText(l.contractedAt) : '-'}</td>
                    <td data-label="고객·차종"><b>{l.name}</b><span className="hc-sub">{l.car}</span></td>
                    <td data-label="파트너">{l.partnerName}</td>
                    <td data-label="회사 수수료">{won(l.companyCommission || 0)}</td>
                    <td data-label="지급액"><b>{won(l.payoutAmount || 0)}</b></td>
                    <td data-label="상태"><ControlStatus tone={l.contractStatus === 'paid' ? 'success' : l.contractStatus === 'cancelled' ? 'neutral' : 'warning'}>
                      {l.contractStatus === 'paid' ? '지급 완료' : l.contractStatus === 'cancelled' ? '취소됨' : '지급 예정'}</ControlStatus></td>
                    <td>
                      <div className="hc-actions">
                        {l.contractStatus === 'pending' && <>
                          <button type="button" className="btn primary" onClick={() => void run(`/rentcar/referral/contracts/${l.contractId}`, json('PATCH', { status: 'paid' }), '지급 완료로 처리했어요.')}>지급 완료</button>
                          <button type="button" className="btn secondary" onClick={() => { if (window.confirm('이 계약 지급을 취소할까요?')) void run(`/rentcar/referral/contracts/${l.contractId}`, json('PATCH', { status: 'cancelled' }), '지급을 취소했어요.'); }}>취소</button>
                        </>}
                        {l.contractStatus !== 'pending' && (
                          <button type="button" className="btn secondary" onClick={() => void run(`/rentcar/referral/contracts/${l.contractId}`, json('PATCH', { status: 'pending' }), '지급 예정으로 되돌렸어요.')}>되돌리기</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ControlPanel>
    </div>
  );
}
