import { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlKpi, ControlPanel, ControlStatus } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import { showToast } from '../utils/saveToast';

/**
 * 플러스 서비스 > 렌트카 디비 (회사 직원 전용, 2026-12-23)
 * 견적 사이트 하우투카(rentcar/)의 상담 신청을 보고 유효·무효와 배정 업체를 정합니다.
 * 고객이 정보 제공에 동의한 업체에만 배정할 수 있습니다(서버도 막습니다).
 */
type LeadStatus = 'new' | 'valid' | 'invalid_number' | 'invalid_duplicate' | 'invalid_other';
type Partner = { id: string; name: string; active: boolean };
/** 고객이 다른 업체에서 받은 견적을 점검한 결과. 금액은 원 단위, missing은 항목 키입니다. */
type QuoteCheck = { car: string; monthly: number | null; months: number | null; prepay: number | null; deposit: number | null; missing: string[] };
type Lead = {
  id: string; name: string; phone: string; customerType: string; term: string; km: string; timing: string;
  car: string; engine: string | null; trim: string | null; options: string[]; priceManwon: number | null; source: Record<string, string>;
  entry: 'quote' | 'ai' | 'check'; need: string | null; check: QuoteCheck | null;
  partners: Array<{ id: string; name: string }>; marketingAgreed: boolean; duplicate: boolean; status: LeadStatus;
  partnerId: string | null; memo: string | null; handledBy: string | null; createdAt: string; erased: boolean;
};
type LeadPatch = Partial<{ status: LeadStatus; partnerId: string | null; memo: string }>;

const STATUS: Record<LeadStatus, { label: string; tone: 'info' | 'success' | 'neutral' }> = {
  new: { label: '확인 전', tone: 'info' },
  valid: { label: '유효', tone: 'success' },
  invalid_number: { label: '무효 (결번·허위)', tone: 'neutral' },
  invalid_duplicate: { label: '무효 (중복)', tone: 'neutral' },
  invalid_other: { label: '무효 (기타)', tone: 'neutral' },
};
const FILTERS = [['all', '전체'], ['new', '확인 전'], ['valid', '유효'], ['invalid', '무효']] as const;
type Filter = typeof FILTERS[number][0];
const matches = (lead: Lead, filter: Filter) => filter === 'all' || (filter === 'invalid' ? lead.status.startsWith('invalid') : lead.status === filter);

const json = (method: string, body?: unknown) => ({ method, ...(body ? { body: JSON.stringify(body) } : {}) });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : '요청을 처리하지 못했어요.');
const phoneText = (p: string) => p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
const timeText = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const carText = (l: Lead) => [l.car, l.engine, l.trim].filter(Boolean).join(' ');
const priceText = (l: Lead) => (l.priceManwon ? `${l.priceManwon.toLocaleString('ko-KR')}만 원` : '');
const sourceText = (s: Record<string, string>) => [s.utm_source || (s.n_media ? '네이버' : s.gclid ? '구글' : s.fbclid ? '메타' : ''), s.utm_campaign].filter(Boolean).join(' / ') || '직접 방문';
const ENTRY: Record<Lead['entry'], string> = { quote: '직접 고르기', ai: 'AI 견적', check: '견적서 점검' };
const checkText = (c: QuoteCheck) => [
  c.car, c.monthly && `월 ${c.monthly.toLocaleString('ko-KR')}원`, c.months && `${c.months}개월`, c.prepay && `선납금 ${c.prepay.toLocaleString('ko-KR')}원`, c.deposit && `보증금 ${c.deposit.toLocaleString('ko-KR')}원`,
].filter(Boolean).join(', ');
const fieldStyle = { padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border, #d0d5dd)', width: '100%', minWidth: 130 };

export function RentcarLeadsPage() {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [partnerName, setPartnerName] = useState('');

  const refresh = async () => {
    try {
      const r = await apiFetch<{ leads: Lead[]; partners: Partner[] }>('/rentcar/leads');
      setLeads(r.leads); setPartners(r.partners); setError('');
    } catch (e) { setError(errMsg(e)); setLeads([]); }
  };
  useEffect(() => { void refresh(); }, []);

  const count = (f: Filter) => (leads || []).filter(l => matches(l, f)).length;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase(); const digits = q.replace(/\D/g, '');
    return (leads || []).filter(l => matches(l, filter) && (!q || `${l.name} ${carText(l)} ${l.memo || ''}`.toLowerCase().includes(q) || (digits.length > 2 && l.phone.includes(digits))));
  }, [leads, filter, query]);

  const update = async (lead: Lead, patch: LeadPatch) => {
    try {
      const next = await apiFetch<Lead>(`/rentcar/leads/${lead.id}`, json('PATCH', patch));
      setLeads(list => (list || []).map(l => (l.id === lead.id ? next : l)));
      showToast('저장했어요.');
    } catch (e) { showToast(errMsg(e), 'error'); }
  };
  const remove = async (lead: Lead) => {
    if (!window.confirm(`${lead.name || '이'} 신청을 삭제할까요? 삭제하면 되돌릴 수 없어요.`)) return;
    try {
      await apiFetch(`/rentcar/leads/${lead.id}`, json('DELETE'));
      setLeads(list => (list || []).filter(l => l.id !== lead.id));
      showToast('삭제했어요.');
    } catch (e) { showToast(errMsg(e), 'error'); }
  };
  const copy = async (l: Lead) => {
    const lines = [`이름: ${l.name}`, `연락처: ${phoneText(l.phone)}`, `차량: ${carText(l)}`, l.options.length ? `옵션: ${l.options.join(', ')}` : '', priceText(l) ? `차량 가격: ${priceText(l)}` : '', `조건: ${l.customerType}, ${l.term}, 연 ${l.km}, ${l.timing}`,
      l.need ? `고객이 적은 조건: ${l.need}` : '', l.check && checkText(l.check) ? `지금 받은 견적: ${checkText(l.check)}` : ''];
    try { await navigator.clipboard.writeText(lines.filter(Boolean).join('\n')); showToast('업체에 보낼 내용을 복사했어요.'); } catch { showToast('복사하지 못했어요.', 'error'); }
  };
  const addPartner = async () => {
    try {
      const p = await apiFetch<Partner>('/rentcar/partners', json('POST', { name: partnerName }));
      setPartners(list => [...list, p]); setPartnerName(''); showToast('업체를 등록했어요.');
    } catch (e) { showToast(errMsg(e), 'error'); }
  };
  const togglePartner = async (p: Partner) => {
    try {
      const next = await apiFetch<Partner>(`/rentcar/partners/${p.id}`, json('PATCH', { active: !p.active }));
      setPartners(list => list.map(x => (x.id === p.id ? next : x)));
    } catch (e) { showToast(errMsg(e), 'error'); }
  };

  return (
    <div className="ctrl-page">
      <PageHeader title="렌트카 디비" description="하우투카에서 들어온 장기렌트 상담 신청이에요. 디비 1건은 고객이 동의한 업체 한 곳에만 배정해요."
        action={<button type="button" className="btn secondary" onClick={() => void refresh()}>새로고침</button>} />

      <div className="ctrl-kpi-grid">
        {FILTERS.map(([key, label]) => <ControlKpi key={key} label={label} value={`${count(key)}건`} />)}
      </div>

      <ControlPanel title="제휴 업체" description="켜 둔 업체 이름이 사이트의 정보 제공 동의 문구에 그대로 나와요. 사업자 이름을 정확히 적어 주세요. 켜 둔 업체가 없으면 하우투엠이 직접 상담하는 신청으로 받고, 그 신청은 업체에 배정할 수 없어요.">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {partners.map(p => (
            <label key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 12px', border: '1px solid var(--border, #d0d5dd)', borderRadius: 8 }}>
              <input type="checkbox" checked={p.active} onChange={() => void togglePartner(p)} />{p.name}
            </label>
          ))}
          <form style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); void addPartner(); }}>
            <input aria-label="새 업체 이름" placeholder="새 업체 이름" value={partnerName} maxLength={60} onChange={e => setPartnerName(e.target.value)} style={fieldStyle} />
            <button type="submit" className="btn secondary" style={{ whiteSpace: 'nowrap' }} disabled={!partnerName.trim()}>업체 등록</button>
          </form>
        </div>
      </ControlPanel>

      <ControlPanel title="상담 신청" description="최근 500건까지 보여줘요. 이름과 연락처는 신청한 지 3개월이 지나면 자동으로 지워져요."
        actions={<input type="search" aria-label="이름, 연락처, 차종 검색" placeholder="이름·연락처·차종 검색" value={query} onChange={e => setQuery(e.target.value)} style={{ ...fieldStyle, width: 220 }} />}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {FILTERS.map(([key, label]) => <button key={key} type="button" className={`btn ${filter === key ? 'primary' : 'secondary'}`} onClick={() => setFilter(key)}>{label} {count(key)}</button>)}
        </div>
        {error && <ControlEmpty>{error}</ControlEmpty>}
        {leads === null && <ControlEmpty>불러오는 중...</ControlEmpty>}
        {leads !== null && !error && !visible.length && <ControlEmpty>{leads.length ? '조건에 맞는 신청이 없어요.' : '아직 들어온 신청이 없어요.'}</ControlEmpty>}
        {visible.length > 0 && (
          <div className="ctrl-table-wrap">
            <table className="ctrl-table">
              <thead><tr><th>신청일</th><th>고객</th><th>차량</th><th>조건</th><th>상태</th><th>배정 업체</th><th>메모</th><th></th></tr></thead>
              <tbody>
                {visible.map(l => (
                  <tr key={l.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{timeText(l.createdAt)}<small className="ctrl-cell-sub">{sourceText(l.source)}</small><small className="ctrl-cell-sub">{ENTRY[l.entry]}</small></td>
                    <td style={{ whiteSpace: 'nowrap' }}>{l.erased ? '정보 삭제됨' : <><b>{l.name}</b><br /><a href={`tel:${l.phone}`}>{phoneText(l.phone)}</a></>}{l.duplicate && <small className="ctrl-cell-sub">30일 안에 같은 번호로 신청함</small>}</td>
                    <td style={{ minWidth: 200 }}><b>{carText(l)}</b>{priceText(l) && <><br />{priceText(l)}</>}<small className="ctrl-cell-sub">{l.options.join(', ') || (l.engine ? '추가 옵션 없음' : '차종만 선택')}</small>
                      {l.need && <small className="ctrl-cell-sub">고객이 적은 조건: {l.need}</small>}
                      {l.check && <small className="ctrl-cell-sub">지금 받은 견적: {checkText(l.check) || '금액을 찾지 못함'}</small>}</td>
                    <td style={{ minWidth: 140 }}>{l.customerType}, {l.term}<small className="ctrl-cell-sub">연 {l.km}, {l.timing}</small></td>
                    <td><ControlStatus tone={STATUS[l.status].tone}>{STATUS[l.status].label}</ControlStatus>
                      <select aria-label={`${l.name} 상태`} value={l.status} onChange={e => void update(l, { status: e.target.value as LeadStatus })} style={{ ...fieldStyle, marginTop: 6 }}>
                        {(Object.keys(STATUS) as LeadStatus[]).map(k => <option key={k} value={k}>{STATUS[k].label}</option>)}
                      </select></td>
                    <td><select aria-label={`${l.name} 배정 업체`} value={l.partnerId || ''} disabled={l.erased || !l.partners.length} onChange={e => void update(l, { partnerId: e.target.value || null })} style={fieldStyle}>
                      <option value="">{l.partners.length ? '배정 전' : '하우투엠 직접 상담'}</option>{l.partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select></td>
                    <td><input key={l.memo || ''} aria-label={`${l.name} 메모`} defaultValue={l.memo || ''} maxLength={2000} placeholder="메모" style={fieldStyle}
                      onBlur={e => { if (e.target.value !== (l.memo || '')) void update(l, { memo: e.target.value }); }} />{l.handledBy && <small className="ctrl-cell-sub">{l.handledBy}</small>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{!l.erased && <button type="button" className="btn secondary" onClick={() => void copy(l)}>복사</button>} <button type="button" className="btn secondary" onClick={() => void remove(l)}>삭제</button></td>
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
