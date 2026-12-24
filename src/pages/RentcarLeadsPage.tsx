import { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import { CarCell, ConditionCell, ConsultSelect, ConsultSummary, CustomerCell, errMsg, json, leadSummary, matchesQuery, timeText, type ConsultStatus, type LeadBase } from '../features/howtocar/shared';
import { showToast } from '../utils/saveToast';

/**
 * 하우투카 > 상담 DB (회사 직원 전용)
 * 견적 사이트 하우투카(rentcar/)의 상담 신청에 업체를 배정하고, 업체가 남긴 상담 상태와 메모를 봅니다.
 * 고객이 정보 제공에 동의한 업체에만 배정할 수 있습니다(서버도 막습니다).
 */
type LeadStatus = 'new' | 'valid' | 'invalid_number' | 'invalid_duplicate' | 'invalid_other';
type Partner = { id: string; name: string; active: boolean };
type Lead = LeadBase & {
  source: Record<string, string>; entry: 'quote' | 'ai' | 'check';
  partners: Array<{ id: string; name: string }>; duplicate: boolean; status: LeadStatus;
  partnerId: string | null; memo: string | null; handledBy: string | null;
};
type LeadPatch = Partial<{ status: LeadStatus; partnerId: string | null; memo: string; consultStatus: ConsultStatus }>;

const STATUS: Record<LeadStatus, string> = {
  new: '확인 전', valid: '유효', invalid_number: '무효 (결번·허위)', invalid_duplicate: '무효 (중복)', invalid_other: '무효 (기타)',
};
const ENTRY: Record<Lead['entry'], string> = { quote: '직접 고르기', ai: 'AI 견적', check: '견적서 점검' };
const channelText = (s: Record<string, string>) => s.utm_source || (s.n_media ? '네이버' : s.gclid ? '구글' : s.fbclid ? '메타' : '직접 방문');

export function RentcarLeadsPage() {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [error, setError] = useState('');
  const [consult, setConsult] = useState<ConsultStatus | ''>('');
  const [partner, setPartner] = useState('');
  const [channel, setChannel] = useState('');
  const [validity, setValidity] = useState('');
  const [query, setQuery] = useState('');

  const refresh = async () => {
    try {
      const r = await apiFetch<{ leads: Lead[]; partners: Partner[] }>('/rentcar/leads');
      setLeads(r.leads); setPartners(r.partners); setError('');
    } catch (e) { setError(errMsg(e)); setLeads([]); }
  };
  useEffect(() => { void refresh(); }, []);

  const channels = useMemo(() => [...new Set((leads || []).map(l => channelText(l.source)))].sort(), [leads]);
  const filtered = useMemo(() => (leads || []).filter(l =>
    (!partner || (partner === 'none' ? !l.partnerId : l.partnerId === partner))
    && (!channel || channelText(l.source) === channel)
    && (!validity || (validity === 'invalid' ? l.status.startsWith('invalid') : l.status === validity))
    && matchesQuery(l, query, l.memo || '')), [leads, partner, channel, validity, query]);
  const visible = consult ? filtered.filter(l => l.consultStatus === consult) : filtered;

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
    try { await navigator.clipboard.writeText(leadSummary(l)); showToast('상담 내용을 복사했어요.'); } catch { showToast('복사하지 못했어요.', 'error'); }
  };

  return (
    <div className="ctrl-page">
      <PageHeader title="상담 DB" description="하우투카에서 들어온 장기렌트 상담 신청이에요. 업체에 배정하면 그 업체 계정에서만 보여요."
        action={<button type="button" className="btn secondary" onClick={() => void refresh()}>새로고침</button>} />
      <ConsultSummary leads={filtered} value={consult} onChange={setConsult} />
      <ControlPanel title="상담 신청" description="최근 500건까지 보여줘요. 내부 메모는 업체에 보이지 않아요. 이름과 연락처는 신청한 지 3개월이 지나면 자동으로 지워져요.">
        <div className="hc-filters">
          <input type="search" className="hc-field" aria-label="이름, 연락처, 차종, 메모 검색" placeholder="이름·연락처·차종·메모 검색" value={query} onChange={e => setQuery(e.target.value)} />
          <select className="hc-field" aria-label="배정 업체로 거르기" value={partner} onChange={e => setPartner(e.target.value)}>
            <option value="">모든 업체</option><option value="none">배정 전</option>{partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="hc-field" aria-label="플랫폼으로 거르기" value={channel} onChange={e => setChannel(e.target.value)}>
            <option value="">모든 플랫폼</option>{channels.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="hc-field" aria-label="유효 확인으로 거르기" value={validity} onChange={e => setValidity(e.target.value)}>
            <option value="">유효·무효 모두</option><option value="new">확인 전</option><option value="valid">유효</option><option value="invalid">무효</option>
          </select>
          <span role="status">{visible.length}건</span>
        </div>
        {error && <ControlEmpty>{error}</ControlEmpty>}
        {leads === null && <ControlEmpty>불러오는 중...</ControlEmpty>}
        {leads !== null && !error && !visible.length && <ControlEmpty>{leads.length ? '조건에 맞는 신청이 없어요.' : '아직 들어온 신청이 없어요.'}</ControlEmpty>}
        {visible.length > 0 && (
          <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
            <table className="hc-table">
              <thead><tr><th>번호·날짜</th><th>배정</th><th>플랫폼</th><th>차종·조건</th><th>고객</th><th>상담 상태</th><th>상담 메모</th><th>유효 확인</th><th>관리</th></tr></thead>
              <tbody>
                {visible.map(l => (
                  <tr key={l.id}>
                    <td data-label="번호·날짜">{l.id}<span className="hc-sub">{timeText(l.createdAt)}</span></td>
                    <td data-label="배정"><select className="hc-field" aria-label={`${l.name} 배정 업체`} value={l.partnerId || ''} disabled={l.erased || !l.partners.length} onChange={e => void update(l, { partnerId: e.target.value || null })}>
                      <option value="">{l.partners.length ? '배정 전' : '하우투엠 직접 상담'}</option>{l.partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select></td>
                    <td data-label="플랫폼">{channelText(l.source)}{l.source.utm_campaign && <span className="hc-sub">{l.source.utm_campaign}</span>}<span className="hc-sub">{ENTRY[l.entry]}</span></td>
                    <td data-label="차종·조건" style={{ minWidth: 180 }}><CarCell lead={l} /><ConditionCell lead={l} /></td>
                    <td data-label="고객" className="hc-nowrap"><CustomerCell lead={l} />{l.duplicate && <span className="hc-sub">30일 안에 같은 번호로 신청함</span>}</td>
                    <td data-label="상담 상태"><ConsultSelect lead={l} onChange={consultStatus => void update(l, { consultStatus })} />{l.consultedAt && <span className="hc-sub">{timeText(l.consultedAt)}</span>}</td>
                    <td data-label="상담 메모" className="hc-memo">{l.consultMemo && <>{l.consultMemo}<br /></>}
                      <input key={l.memo || ''} className="hc-field" aria-label={`${l.name} 내부 메모`} defaultValue={l.memo || ''} maxLength={2000} placeholder="내부 메모"
                        onBlur={e => { if (e.target.value !== (l.memo || '')) void update(l, { memo: e.target.value }); }} />{l.handledBy && <span className="hc-sub">{l.handledBy}</span>}</td>
                    <td data-label="유효 확인"><select className="hc-field" aria-label={`${l.name} 유효 확인`} value={l.status} onChange={e => void update(l, { status: e.target.value as LeadStatus })}>
                      {(Object.keys(STATUS) as LeadStatus[]).map(k => <option key={k} value={k}>{STATUS[k]}</option>)}
                    </select></td>
                    <td><div className="hc-actions">{!l.erased && <button type="button" className="btn secondary" onClick={() => void copy(l)}>복사</button>}<button type="button" className="btn secondary" onClick={() => void remove(l)}>삭제</button></div></td>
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
