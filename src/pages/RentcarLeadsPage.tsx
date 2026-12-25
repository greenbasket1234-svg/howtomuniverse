import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { ControlEmpty, ControlPanel } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import { CarCell, ConditionCell, ConsultSelect, ConsultSummary, CustomerCell, MemoButton, errMsg, json, leadSummary, matchesQuery, timeText, type ConsultStatus, type LeadBase } from '../features/howtocar/shared';
import { showToast } from '../utils/saveToast';

/**
 * 하우투카 > 상담 DB (회사 직원 전용)
 * 견적 사이트 하우투카(rentcar/)의 상담 신청에 업체를 배정하고, 업체가 남긴 상담 상태와 메모를 봅니다.
 * 고객이 정보 제공에 동의한 업체에 배정합니다. 관리자는 따로 동의받은 것을 확인하면 다른 업체에도 배정하고, 확인한 기록이 남습니다(서버도 막습니다).
 */
type LeadStatus = 'new' | 'valid' | 'invalid_number' | 'invalid_duplicate' | 'invalid_other';
type Partner = { id: string; name: string; active: boolean };
type Lead = LeadBase & {
  source: Record<string, string>; entry: 'quote' | 'ai' | 'check';
  partners: Array<{ id: string; name: string }>; duplicate: boolean; status: LeadStatus;
  partnerId: string | null; memo: string | null; handledBy: string | null; salesName: string | null;
  owner: string | null; nextContact: string | null; dealMonthly: number | null;
  finder?: { budget?: string; body?: string; origin?: string; contract?: string } | null;
  aiTalk?: Array<{ q: string; a: string }> | null;
  touches?: { first: Touch | null; last: Touch | null };
};
/** 광고 유입(최초·최종). 2026-12-25 전 신청에는 없고 source만 있습니다. */
type Touch = { media: string; utm_campaign: string | null; campaign_id: string | null; adgroup_id: string | null; ad_id: string | null; keyword: string | null; landing: string | null; touched_at: string | null };
type LeadPatch = Partial<{ status: LeadStatus; partnerId: string | null; memo: string; consultStatus: ConsultStatus; consentConfirmed: true; owner: string | null; nextContact: string | null; dealMonthly: number | null }>;

const STATUS: Record<LeadStatus, string> = {
  new: '확인 전', valid: '유효', invalid_number: '무효 (결번·허위)', invalid_duplicate: '무효 (중복)', invalid_other: '무효 (기타)',
};
const ENTRY: Record<Lead['entry'], string> = { quote: '직접 고르기', ai: 'AI 견적', check: '견적서 점검' };
const MEDIA: Record<string, string> = { naver: '네이버', meta: '메타', google: '구글', tiktok: '틱톡', kakao: '카카오', daangn: '당근', naver_organic: '네이버 검색', google_organic: '구글 검색', kakao_organic: '다음 검색', search: '검색', referral: '다른 사이트', direct: '직접 방문' };
const mediaText = (m: string) => MEDIA[m] || m;
const legacyChannel = (s: Record<string, string>) => s.utm_source || (s.n_media ? '네이버' : s.gclid ? '구글' : s.fbclid ? '메타' : '직접 방문');
const channelOf = (l: { source: Record<string, string>; touches?: { last: Touch | null } }) => (l.touches?.last ? mediaText(l.touches.last.media) : legacyChannel(l.source));
const idsText = (t: Touch) => [t.campaign_id && `캠페인 ${t.campaign_id}`, t.adgroup_id && `그룹 ${t.adgroup_id}`, t.ad_id && `소재 ${t.ad_id}`, t.keyword && `키워드 ${t.keyword}`].filter(Boolean).join(' · ');

const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
/** 다음 연락일이 오늘이거나 지난 신청 (무효는 뺍니다) */
const isDue = (l: Lead, today: string) => Boolean(l.nextContact) && l.nextContact! <= today && !l.status.startsWith('invalid');
/** 적은 월 납입금을 원 단위로. '65만', '650,000원'. 비우면 null, 읽을 수 없으면 undefined */
export function parseMonthly(input: string): number | null | undefined {
  const text = input.replace(/[,\s원]/g, '');
  if (!text) return null;
  const m = text.match(/^(\d+(?:\.\d+)?)(만)?$/);
  const won = m ? Math.round(Number(m[1]) * (m[2] ? 10_000 : 1)) : 0;
  return won > 0 ? won : undefined;
}

export function RentcarLeadsPage() {
  const { isAdmin } = useAuth();
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [error, setError] = useState('');
  const [consult, setConsult] = useState<ConsultStatus | ''>('');
  const [partner, setPartner] = useState('');
  const [channel, setChannel] = useState('');
  const [validity, setValidity] = useState('');
  const [query, setQuery] = useState('');
  const [staff, setStaff] = useState<string[]>([]);
  const [paused, setPaused] = useState(false);
  const [owner, setOwner] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const today = kstToday();

  const refresh = async () => {
    try {
      const r = await apiFetch<{ leads: Lead[]; partners: Partner[]; staff: string[]; paused: boolean }>('/rentcar/leads');
      setLeads(r.leads); setPartners(r.partners); setStaff(r.staff); setPaused(r.paused); setError('');
    } catch (e) { setError(errMsg(e)); setLeads([]); }
  };
  useEffect(() => { void refresh(); }, []);

  const channels = useMemo(() => [...new Set((leads || []).map(l => channelOf(l)))].sort(), [leads]);
  const filtered = useMemo(() => (leads || []).filter(l =>
    (!partner || (partner === 'none' ? !l.partnerId : l.partnerId === partner))
    && (!channel || channelOf(l) === channel)
    && (!validity || (validity === 'invalid' ? l.status.startsWith('invalid') : l.status === validity))
    && (!owner || (owner === 'none' ? !l.owner : l.owner === owner)) && (!dueOnly || isDue(l, today))
    && matchesQuery(l, query, l.memo || '')), [leads, partner, channel, validity, query, owner, dueOnly, today]);
  const visible = consult ? filtered.filter(l => l.consultStatus === consult) : filtered;

  const update = async (lead: Lead, patch: LeadPatch) => {
    try {
      const next = await apiFetch<Lead>(`/rentcar/leads/${lead.id}`, json('PATCH', patch));
      setLeads(list => (list || []).map(l => (l.id === lead.id ? next : l)));
      showToast('저장했어요.');
    } catch (e) { showToast(errMsg(e), 'error'); }
  };
  /** 배정을 바꿀 때 고를 수 있는 업체. 관리자에게는 고객이 신청할 때 동의하지 않은 업체도 보여 줍니다. */
  const extraPartners = (l: Lead) => (isAdmin ? partners.filter(p => p.active && !l.partners.some(c => c.id === p.id)) : []);
  const assign = (lead: Lead, partnerId: string) => {
    const extra = extraPartners(lead).find(p => p.id === partnerId);
    if (!extra) return void update(lead, { partnerId: partnerId || null });
    if (window.confirm(`${lead.name} 고객은 ${extra.name}에 정보를 넘기는 데 아직 동의하지 않았어요.\n\n전화나 문자로 업체 이름을 알리고 동의를 받았으면 확인을 눌러 주세요. 확인한 사람과 시각이 기록돼요.`)) void update(lead, { partnerId, consentConfirmed: true });
  };
  const toggleIntake = async () => {
    if (!paused && !window.confirm('하우투카에서 상담 신청을 받지 않을까요? 사이트 화면은 그대로 보이고 신청만 막혀요.')) return;
    try {
      const r = await apiFetch<{ paused: boolean }>('/rentcar/site', json('PATCH', { paused: !paused }));
      setPaused(r.paused); showToast(r.paused ? '신청 받기를 껐어요.' : '신청 받기를 켰어요.');
    } catch (e) { showToast(errMsg(e), 'error'); }
  };
  const saveMonthly = (lead: Lead, field: HTMLInputElement) => {
    const dealMonthly = parseMonthly(field.value);
    if (dealMonthly === undefined) { showToast('월 납입금은 65만이나 650,000처럼 적어 주세요.', 'error'); field.value = lead.dealMonthly?.toLocaleString('ko-KR') || ''; return; }
    if (dealMonthly !== lead.dealMonthly) void update(lead, { dealMonthly });
  };
  const owners = (l?: Lead) => [...new Set([...staff, ...(l ? [l.owner] : (leads || []).map(x => x.owner))])].filter((name): name is string => Boolean(name));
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
        action={<div className="hc-actions">
          {leads !== null && !error && <button type="button" className="btn secondary" onClick={() => void toggleIntake()}>{paused ? '신청 받기 켜기' : '신청 받기 끄기'}</button>}
          <button type="button" className="btn secondary" onClick={() => void refresh()}>새로고침</button></div>} />
      {paused && <p className="hc-error" role="status">지금 하우투카에서 상담 신청을 받지 않고 있어요.</p>}
      <ConsultSummary leads={filtered} value={consult} onChange={setConsult} />
      <ControlPanel title="상담 신청" description="최근 500건까지 보여줘요. 내부 메모는 업체에 보이지 않아요. 이름과 연락처는 신청한 지 1년이 지나면 자동으로 지워져요. 12월 24일에 1년으로 바꾸기 전 신청은 3개월이에요.">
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
          <select className="hc-field" aria-label="담당자로 거르기" value={owner} onChange={e => setOwner(e.target.value)}>
            <option value="">모든 담당자</option><option value="none">담당자 없음</option>{owners().map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <button type="button" className={`btn ${dueOnly ? 'primary' : 'secondary'}`} aria-pressed={dueOnly} onClick={() => setDueOnly(v => !v)}>오늘 연락 {(leads || []).filter(l => isDue(l, today)).length}</button>
          <span role="status">{visible.length}건</span>
        </div>
        {error && <ControlEmpty>{error}</ControlEmpty>}
        {leads === null && <ControlEmpty>불러오는 중...</ControlEmpty>}
        {leads !== null && !error && !visible.length && <ControlEmpty>{leads.length ? '조건에 맞는 신청이 없어요.' : '아직 들어온 신청이 없어요.'}</ControlEmpty>}
        {visible.length > 0 && (
          <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
            <table className="hc-table">
              <thead><tr><th>번호·날짜</th><th>배정</th><th>플랫폼</th><th>차종·조건</th><th>고객</th><th>상담 상태</th><th>상담 메모</th><th>담당·다음 연락</th><th>유효 확인</th><th>관리</th></tr></thead>
              <tbody>
                {visible.map(l => (
                  <tr key={l.id}>
                    <td data-label="번호·날짜">{l.id}<span className="hc-sub">{timeText(l.createdAt)}</span></td>
                    <td data-label="배정"><select className="hc-field" aria-label={`${l.name} 배정 업체`} value={l.partnerId || ''} disabled={l.erased || !(l.partners.length || extraPartners(l).length)} onChange={e => assign(l, e.target.value)}>
                      <option value="">{l.partners.length ? '배정 전' : '하우투엠 직접 상담'}</option>{l.partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      {extraPartners(l).map(p => <option key={p.id} value={p.id}>{p.name} (동의 확인 필요)</option>)}
                    </select>{l.salesName && <span className="hc-sub">영업사원 {l.salesName}</span>}
                      {!partners.length && <Link className="hc-sub" to="/howtocar/partners">상담 업체를 먼저 등록해 주세요</Link>}</td>
                    <td data-label="플랫폼">{channelOf(l)}{(l.touches?.last?.utm_campaign || l.source.utm_campaign) && <span className="hc-sub">{l.touches?.last?.utm_campaign || l.source.utm_campaign}</span>}
                      {l.touches?.last && idsText(l.touches.last) && <span className="hc-sub">{idsText(l.touches.last)}</span>}
                      {l.touches?.first && l.touches.last && (l.touches.first.media !== l.touches.last.media || l.touches.first.utm_campaign !== l.touches.last.utm_campaign) && <span className="hc-sub">처음 유입: {mediaText(l.touches.first.media)}{l.touches.first.utm_campaign ? ` · ${l.touches.first.utm_campaign}` : ''}</span>}
                      <span className="hc-sub">{ENTRY[l.entry]}</span></td>
                    <td data-label="차종·조건" style={{ minWidth: 180 }}><CarCell lead={l} /><ConditionCell lead={l} />
                      {l.aiTalk?.length ? <details className="hc-sub"><summary>AI 대화 {l.aiTalk.length}번</summary>{l.aiTalk.map((t, i) => <p key={i}><b>고객:</b> {t.q}<br /><b>AI:</b> {t.a}</p>)}</details> : null}</td>
                    <td data-label="고객" className="hc-nowrap"><CustomerCell lead={l} />{l.duplicate && <span className="hc-sub">30일 안에 같은 번호로 신청함</span>}</td>
                    <td data-label="상담 상태"><ConsultSelect lead={l} onChange={consultStatus => void update(l, { consultStatus })} />{l.consultedAt && <span className="hc-sub">{timeText(l.consultedAt)}</span>}</td>
                    <td data-label="상담 메모" className="hc-memo">{l.consultMemo && <>{l.consultMemo}<br /></>}
                      <input key={l.memo || ''} className="hc-field" aria-label={`${l.name} 내부 메모`} defaultValue={l.memo || ''} maxLength={2000} placeholder="내부 메모"
                        onBlur={e => { if (e.target.value !== (l.memo || '')) void update(l, { memo: e.target.value }); }} />{l.handledBy && <span className="hc-sub">{l.handledBy}</span>}</td>
                    <td data-label="담당·다음 연락"><div className="hc-stack">
                      <select className="hc-field" aria-label={`${l.name} 담당자`} value={l.owner || ''} onChange={e => void update(l, { owner: e.target.value || null })}>
                        <option value="">담당자 없음</option>{owners(l).map(name => <option key={name} value={name}>{name}</option>)}
                      </select>
                      <input key={`d${l.nextContact}`} type="date" className={`hc-field${isDue(l, today) ? ' is-due' : ''}`} aria-label={`${l.name} 다음 연락일`} title="다음 연락일" defaultValue={l.nextContact || ''}
                        onBlur={e => { const day = e.target.value || null; if (day !== l.nextContact) void update(l, { nextContact: day }); }} />
                      <input key={`m${l.dealMonthly}`} className="hc-field" aria-label={`${l.name} 월 납입금(원)`} placeholder="월 납입금 (예: 65만)" defaultValue={l.dealMonthly?.toLocaleString('ko-KR') || ''} onBlur={e => saveMonthly(l, e.target)} />
                    </div></td>
                    <td data-label="유효 확인"><select className="hc-field" aria-label={`${l.name} 유효 확인`} value={l.status} onChange={e => void update(l, { status: e.target.value as LeadStatus })}>
                      {(Object.keys(STATUS) as LeadStatus[]).map(k => <option key={k} value={k}>{STATUS[k]}</option>)}
                    </select></td>
                    <td><div className="hc-actions">{!l.erased && <><MemoButton lead={l} /><button type="button" className="btn secondary" onClick={() => void copy(l)}>복사</button></>}<button type="button" className="btn secondary" onClick={() => void remove(l)}>삭제</button></div></td>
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
