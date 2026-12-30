import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarClock, ChevronRight, Lock, Pencil, Power, RefreshCw, Search } from 'lucide-react';
import { Badge } from '../components/Badge';
import { ChannelTag, CampaignTypeTag } from '../components/ChannelTag';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { apiFetch } from '../hooks/useApi';
import type { AdGroupRow, Campaign, CampaignStatus } from '../types/operations';
import type { KpiMode } from '../utils/kpiMode';
import { cpcText } from '../utils/cpc';
import '../styles/campaigns.css';

export const statusLabel: Record<CampaignStatus,string> = {on:'운영 중',off:'중지',scheduled:'예약 대기',review:'심사 중',error:'오류',unsupported:'지원 불가'};
export const statusTone: Record<CampaignStatus,'success'|'warning'|'danger'|'neutral'|'accent'> = {on:'success',off:'neutral',scheduled:'accent',review:'warning',error:'danger',unsupported:'neutral'};

/** 매체마다 다른 하위 단위 이름: Meta는 광고세트, 네이버·구글은 광고그룹 */
export function childLevelLabel(platform: string) { return platform === 'meta' ? '광고세트' : '광고그룹'; }
/** 이 화면에서 세트(광고그룹) 단위 관리를 지원하는 매체 */
export const ADSET_PLATFORMS = ['meta', 'naver', 'google'];

const pad = (n: number) => String(n).padStart(2, '0');
function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  // Meta는 "2026-11-17T14:56:51+0900"처럼 콜론 없는 시간대를 줘서 일부 브라우저가 못 읽습니다.
  const fixed = String(value).replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const d = new Date(fixed);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** 운영 기간 표시용: 2026-11-17 14:56 */
export function formatDateTime(value?: string | null) {
  const d = parseDate(value);
  if (!d) return value ? String(value) : '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** 최근 동기화 표시용: 오늘이면 "오늘 17:06", 아니면 "12-07 17:06" */
export function formatSyncTime(value?: string | null) {
  const d = parseDate(value);
  if (!d) return '-';
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return `${sameDay ? '오늘' : `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const won = (v: number) => `₩${Math.round(v).toLocaleString()}`;

/** ROAS(매출÷소진) 표시. 100% 미만은 빨강, 300% 이상은 초록으로 바로 눈에 띄게 합니다. */
export function RoasText({ spend, revenue }: { spend: number; revenue: number }) {
  if (!spend) return <span className="cm-muted">-</span>;
  const roas = (revenue / spend) * 100;
  const cls = roas >= 300 ? 'cm-roas-good' : roas < 100 ? 'cm-roas-bad' : 'cm-roas-mid';
  return <span className={`cm-roas ${cls}`}>{roas.toFixed(0)}%</span>;
}

/** DB당 단가 표시. 돈은 썼는데 DB가 없으면 빨간 "DB 없음"으로 바로 눈에 띄게 합니다. */
export function CpaText({ spend, count }: { spend: number; count: number }) {
  if (!spend) return <span className="cm-muted">-</span>;
  if (!count) return <span className="cm-roas cm-roas-bad">DB 없음</span>;
  return <span className="cm-cpa">₩{Math.round(spend / count).toLocaleString()}</span>;
}

/** 광고주 KPI에 따라 핵심 두 열(성과·효율)의 이름 */
export function kpiHeaders(mode: KpiMode) { return mode === 'db' ? { result: 'DB 수', eff: 'DB당 단가' } : { result: '매출', eff: 'ROAS' }; }

/** 예산 인라인 편집기 - 캠페인 목록과 세트 목록이 같이 씁니다. */
export function BudgetEditor({ initial, budgetType, saving, onSave, onCancel }: { initial: number; budgetType: 'daily' | 'total'; saving: boolean; onSave: (v: number) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial > 0 ? initial.toLocaleString() : '');
  const submit = () => {
    const v = Number(value.replace(/[^\d]/g, ''));
    if (!v || v <= 0) { alert('유효한 금액을 입력하세요.'); return; }
    onSave(v);
  };
  return <div className="cm-budget-editor">
    <span className="cm-budget-type">{budgetType === 'daily' ? '일' : '총'}</span>
    <input type="text" inputMode="numeric" value={value} placeholder="금액" autoFocus
      onChange={e => setValue(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') onCancel(); }} />
    <button type="button" className="btn btn-primary cm-mini-btn" disabled={saving} onClick={submit}>{saving ? '저장 중' : '저장'}</button>
    <button type="button" className="btn cm-mini-btn" onClick={onCancel}>취소</button>
  </div>;
}

/** 예산 칸 표시: 캠페인 예산(CBO)/세트 예산(ABO)/구글 광고그룹(캠페인 예산 공유)을 구분합니다. */
export function BudgetText({ budget, budgetType, budgetLevel, level, sharedBudget }: { budget: number; budgetType: 'daily' | 'total'; budgetLevel?: 'campaign' | 'adset'; level: 'campaign' | 'adset'; sharedBudget?: boolean }) {
  if (level === 'campaign' && budgetLevel === 'adset') return <span className="cm-muted" title="이 캠페인은 세트마다 예산을 따로 씁니다. 캠페인을 눌러 세트에서 수정하세요.">세트별 예산</span>;
  if (level === 'adset' && budgetLevel === 'campaign') return <span className="cm-muted" title="캠페인 예산을 세트들이 함께 씁니다.">캠페인 예산 사용</span>;
  if (!budget) return <span className="cm-muted">-</span>;
  return <span>{budgetType === 'daily' ? '일 ' : '총 '}{won(budget)}{sharedBudget ? <small className="cm-muted"> (공유)</small> : null}</span>;
}

type Props = {
  campaign: Campaign;
  onBack: () => void;
  onToggleCampaign: (c: Campaign) => void;
  onSchedule: (row: AdGroupRow) => void;
  /** 이 광고주가 무엇으로 성과를 보는지(매출·ROAS / DB 수·단가) */
  kpiMode: KpiMode;
  scheduleSummary: (row: AdGroupRow) => string;
  /** 바뀌면 세트 목록을 다시 불러옵니다(AI 추천에서 세트를 끈 뒤 등). */
  reloadSignal?: number;
  /** 세트(광고그룹)를 누르면 그 아래 소재 목록으로 들어갑니다. */
  onOpenAdSet?: (row: AdGroupRow) => void;
  /** 맨 앞 이동 링크 이름(대시보드에서 들어왔으면 '대시보드') */
  backLabel?: string;
  /** 예약이 유료 플랜이라 잠긴 계정이면 예약 버튼에 자물쇠를 붙입니다(누르면 안내). */
  scheduleLocked?: boolean;
};

/** 캠페인 하나를 눌러 들어오는 세트(광고그룹) 관리 화면 */
// 광고세트 화면 '오늘 동기화' 마지막 실행 시각(캠페인별) - 화면을 들락날락할 때 매번 매체를 부르지 않도록.
const lastTodaySync = new Map<string, number>();

export function CampaignAdSetsView({ campaign, onBack, onToggleCampaign, onSchedule, scheduleSummary, kpiMode, reloadSignal, onOpenAdSet, backLabel = '캠페인 전체', scheduleLocked = false }: Props) {
  const isDb = kpiMode === 'db';
  const kh = kpiHeaders(kpiMode);
  const { range } = useMetricsQuery();
  const unit = childLevelLabel(campaign.platform);
  const [rows, setRows] = useState<AdGroupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  // 기본은 운영 중인 세트만 불러옵니다. 캠페인 자체가 꺼져 있으면 세트도 다 꺼져 있으므로 처음부터 전부 보여줍니다.
  const [showOff, setShowOff] = useState(campaign.status === 'off');
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => {
    setLoading(true); setError('');
    const q = new URLSearchParams({ campaignId: campaign.id, channel: campaign.platform, advertiserId: campaign.advertiserId, from: range.from, to: range.to, status: showOff ? 'all' : 'active' });
    apiFetch<AdGroupRow[]>(`/campaigns/adgroups?${q.toString()}`)
      .then(r => setRows(r || []))
      .catch(e => { setRows([]); setError(e instanceof Error ? e.message : `${unit} 목록을 불러오지 못했습니다.`); })
      .finally(() => setLoading(false));
  };
  useEffect(load, [campaign.id, campaign.platform, campaign.advertiserId, range.from, range.to, showOff, reloadSignal]);

  // 세트 성과는 DB(자동 동기화 9시·18시) 값이라, 오늘이 포함된 기간이면 이 캠페인의 오늘 세트 성과만
  // 매체에서 바로 가져와 덮어쓴 뒤 다시 그립니다. 새로고침 버튼도 같은 동작이고, 들어올 때는 2분에 한 번만 자동 실행합니다.
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState('');
  const todayKst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const includesToday = range.to >= todayKst;
  const syncToday = async () => {
    if (syncing) return;
    setSyncing(true); setSyncNote('');
    try {
      const r = await apiFetch<{ total: number; failed: { label: string; error: string }[]; synced: { ads?: number; adSpend?: number; campaignSpend?: number }[]; syncedAt: string }>('/campaigns/sync-today', { method: 'POST', body: JSON.stringify({ advertiserIds: [campaign.advertiserId], channel: campaign.platform, campaignId: campaign.id }) });
      lastTodaySync.set(`${campaign.platform}~${campaign.id}`, Date.now());
      const time = new Date(r.syncedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      const s0 = r.synced[0];
      // 매체가 실제로 돌려준 오늘 숫자를 함께 보여줍니다 - 표가 안 바뀌면 매체 값 자체가 그대로인지, 저장/조회 문제인지 바로 구분됩니다.
      setSyncNote(r.failed.length ? `오늘 데이터 불러오기 실패: ${r.failed.map(f => f.error).join(', ')}`
        : !s0 ? `${time} 오늘 데이터 불러오기 실패: 이 캠페인의 연결된 광고계정을 찾지 못했습니다(대상 ${r.total}개).`
        : s0.ads === undefined ? `${time} 서버가 아직 이전 버전이라 ${unit} 성과는 갱신되지 않았습니다. 배포가 끝난 뒤 다시 눌러 주세요.`
        : `${time} 기준 오늘 ${unit} 성과를 매체에서 새로 불러왔습니다 (매체 기준 캠페인 오늘 소진 ₩${(s0.campaignSpend ?? 0).toLocaleString()} · 소재 ${s0.ads}건 합계 ₩${(s0.adSpend ?? 0).toLocaleString()}).`);
    } catch (e) {
      setSyncNote(`오늘 데이터 불러오기 실패: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSyncing(false);
      load();
    }
  };
  useEffect(() => {
    if (!includesToday) return;
    const last = lastTodaySync.get(`${campaign.platform}~${campaign.id}`) || 0;
    if (Date.now() - last < 120_000) return;
    void syncToday();
  }, [campaign.id, campaign.platform, includesToday]);

  // 기본은 소진 금액이 큰 순서. 소진·매출·ROAS·전환 머리글을 누르면 그 기준으로 바꿉니다.
  type SortKey = 'spend' | 'result' | 'eff' | 'conv' | 'cpc';
  const [sortKey, setSortKey] = useState<SortKey>('spend');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const sortValue = (r: AdGroupRow) => {
    const m = r.metrics; if (!m) return -1;
    if (sortKey === 'spend') return m.spend;
    if (sortKey === 'result') return isDb ? m.dbCount : m.revenue;
    if (sortKey === 'eff') return isDb ? (m.dbCount ? m.spend / m.dbCount : (m.spend ? Number.MAX_SAFE_INTEGER : -1)) : (m.spend ? m.revenue / m.spend : 0);
    if (sortKey === 'cpc') return m.clicks ? m.spend / m.clicks : (m.spend ? Number.MAX_SAFE_INTEGER : -1);
    return m.dbCount + m.purchases;
  };
  const filtered = useMemo(() => rows
    .filter(r => r.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => { const d = sortValue(a) - sortValue(b) || a.name.localeCompare(b.name, undefined, { numeric: true }); return sortDir === 'asc' ? d : -d; }),
  [rows, query, sortKey, sortDir, kpiMode]);
  const toggleSort = (k: SortKey) => { if (k === sortKey) setSortDir(sortDir === 'asc' ? 'desc' : 'asc'); else { setSortKey(k); setSortDir(k === 'cpc' ? 'asc' : 'desc'); } };
  const arrow = (k: SortKey) => sortKey === k ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';

  const totals = useMemo(() => rows.reduce((t, r) => {
    const m = r.metrics; if (!m) return t;
    return { spend: t.spend + m.spend, revenue: t.revenue + m.revenue, db: t.db + m.dbCount, clicks: t.clicks + m.clicks, impressions: t.impressions + m.impressions, conv: t.conv + m.dbCount + m.purchases };
  }, { spend: 0, revenue: 0, db: 0, clicks: 0, impressions: 0, conv: 0 }), [rows]);
  const colCount = isDb ? 13 : 15;

  const toggle = async (ag: AdGroupRow) => {
    const next = ag.status === 'on' ? 'off' : 'on';
    if (!confirm(`${unit} "${ag.name}"을(를) 실제로 ${next === 'off' ? '중지' : '재개'}할까요? 실제 광고 계정에 바로 반영됩니다.`)) return;
    setBusy(ag.id);
    try {
      await apiFetch('/campaigns', { method: 'PUT', body: JSON.stringify({ id: ag.id, targetType: 'adset', channel: ag.platform, advertiserId: ag.advertiserId, status: next }) });
      setRows(prev => prev.map(r => r.id === ag.id ? { ...r, status: next } : r));
    } catch (e) { alert(e instanceof Error ? e.message : '상태 변경에 실패했습니다.'); }
    finally { setBusy(null); }
  };

  const saveBudget = async (ag: AdGroupRow, v: number) => {
    setSaving(true);
    try {
      await apiFetch('/campaigns/budget', { method: 'PATCH', body: JSON.stringify({ id: ag.id, targetType: 'adset', channel: ag.platform, advertiserId: ag.advertiserId, budget: v, budgetType: ag.budgetType }) });
      setRows(prev => prev.map(r => r.id === ag.id ? { ...r, budget: v } : r));
      setEditing(null);
    } catch (e) { alert(e instanceof Error ? e.message : '예산 변경에 실패했습니다.'); }
    finally { setSaving(false); }
  };

  const onCount = rows.filter(r => r.status === 'on').length;

  return <div>
    <nav className="cm-breadcrumb" aria-label="경로">
      <button type="button" className="cm-crumb-link" onClick={onBack}><ArrowLeft size={14} />{backLabel}</button>
      <ChevronRight size={14} className="cm-muted" />
      <span className="cm-crumb-current"><ChannelTag channel={campaign.platform} /> {campaign.name}</span>
    </nav>

    <div className="card cm-campaign-head">
      <div className="cm-campaign-title">
        <div>
          <div className="cm-campaign-name">{campaign.name} {campaign.campaignType && <CampaignTypeTag type={campaign.campaignType} />}</div>
          <div className="cm-muted">{campaign.accountName}{campaign.startAt ? ` · ${formatDateTime(campaign.startAt)} ~ ${campaign.endAt ? formatDateTime(campaign.endAt) : '종료일 없음'}` : ''}</div>
        </div>
        <div className="cm-campaign-actions">
          <Badge tone={statusTone[campaign.status]}>{statusLabel[campaign.status]}</Badge>
          <span className="cm-campaign-budget"><BudgetText budget={campaign.budget} budgetType={campaign.budgetType} budgetLevel={campaign.budgetLevel} level="campaign" sharedBudget={campaign.sharedBudget} /></span>
          <button type="button" className="btn" disabled={!campaign.capability.toggle} onClick={() => onToggleCampaign(campaign)}><Power size={14} />캠페인 {campaign.status === 'on' ? '끄기' : '켜기'}</button>
        </div>
      </div>
    </div>

    <MetricsDateBar />

    <div className="summary-grid summary-grid-compact">
      <div className="summary-card"><div className="summary-card-label">{showOff ? `전체 ${unit}` : `${unit} (운영 중)`}</div><div className="summary-card-value">{rows.length}</div></div>
      <div className="summary-card"><div className="summary-card-label">운영 중</div><div className="summary-card-value text-success">{onCount}</div></div>
      <div className="summary-card"><div className="summary-card-label">기간 소진 금액</div><div className="summary-card-value">{won(totals.spend)}</div></div>
      {isDb
        ? <div className="summary-card"><div className="summary-card-label">기간 DB 수 · DB당 단가</div><div className="summary-card-value">{totals.db.toLocaleString()}건 <small style={{ fontSize: 14 }}><CpaText spend={totals.spend} count={totals.db} /></small></div></div>
        : <div className="summary-card"><div className="summary-card-label">기간 매출 · ROAS</div><div className="summary-card-value">{won(totals.revenue)} <small style={{ fontSize: 14 }}><RoasText spend={totals.spend} revenue={totals.revenue} /></small></div></div>}
    </div>

    <div className="card compact-card">
      <div className="filter-row">
        <div className="campaign-search-box"><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={`${unit}명 검색`} /></div>
        <button type="button" className={`btn cm-off-toggle${showOff ? ' is-on' : ''}`} aria-pressed={showOff} disabled={loading} onClick={() => setShowOff(!showOff)}><span className="cm-switch" aria-hidden />꺼진 {unit}도 보기</button>
        <button className="btn" onClick={() => { if (includesToday) void syncToday(); else load(); }} disabled={loading || syncing} title="오늘이 포함된 기간이면 이 캠페인의 오늘 성과를 매체에서 바로 가져옵니다"><RefreshCw size={14} />{syncing ? '오늘 데이터 불러오는 중' : '새로고침'}</button>
      </div>
      {syncNote && <div className="footnote" style={{ margin: '8px 0 0', color: syncNote.includes('실패') ? '#b91c1c' : undefined }}>{syncNote}</div>}
      {!showOff && <div className="footnote" style={{ margin: '8px 0 0' }}>운영 중인 {unit}만 보여주고 있습니다. 꺼진 {unit}는 "꺼진 {unit}도 보기"를 켰을 때만 불러옵니다.</div>}
    </div>

    {error && <div className="card" style={{ color: '#b91c1c', borderColor: '#fecaca' }}>{error}</div>}

    <div className="card" style={{ padding: 0 }}>
      <div className="table-scroll fixed-scroll-box"><table className="data-table campaign-table cm-table">
        <thead><tr>
          <th>{unit}</th><th>상태</th>
          <th className="num cm-sort-th" onClick={() => toggleSort('spend')}>소진 금액{arrow('spend')}</th><th className="num cm-sort-th" onClick={() => toggleSort('result')}>{kh.result}{arrow('result')}</th><th className="num cm-sort-th" onClick={() => toggleSort('eff')}>{kh.eff}{arrow('eff')}</th>
          <th className="num">예산</th><th>운영 기간</th>
          <th className="num">노출</th><th className="num">클릭</th><th className="num">CTR</th><th className="num cm-sort-th" onClick={() => toggleSort('cpc')}>CPC{arrow('cpc')}</th>{!isDb && <><th className="num cm-sort-th" onClick={() => toggleSort('conv')}>전환{arrow('conv')}</th><th className="num">전환당 비용</th></>}
          <th>자동 일정</th><th>작업</th>
        </tr></thead>
        <tbody>
          {loading && <tr><td colSpan={colCount} className="cm-empty">{unit} 불러오는 중...</td></tr>}
          {!loading && !error && filtered.length === 0 && <tr><td colSpan={colCount} className="cm-empty">{rows.length ? '조건에 맞는 항목이 없습니다.' : showOff ? `이 캠페인에 ${unit}가 없습니다.` : <>운영 중인 {unit}가 없습니다. <button type="button" className="cm-name-link" style={{ color: '#2563eb' }} onClick={() => setShowOff(true)}>꺼진 {unit} 불러오기</button></>}</td></tr>}
          {!loading && filtered.map(ag => {
            const m = ag.metrics;
            const conv = m ? m.dbCount + m.purchases : 0;
            const ctr = m && m.impressions ? (m.clicks / m.impressions) * 100 : 0;
            const sched = scheduleSummary(ag);
            return <tr key={ag.id}>
              <td>{onOpenAdSet ? <button type="button" className="cm-name-link" title="이 세트의 소재 보기" onClick={() => onOpenAdSet(ag)}>{ag.name}</button> : <strong>{ag.name}</strong>}{onOpenAdSet && <div><button type="button" className="cm-drill-btn" style={{ marginTop: 4 }} onClick={() => onOpenAdSet(ag)}>소재 보기<ChevronRight size={13} /></button></div>}{ag.platform === 'google' && ag.cpcBid ? <div className="cm-muted">CPC 입찰 {won(ag.cpcBid)}</div> : null}</td>
              <td><Badge tone={statusTone[ag.status]}>{statusLabel[ag.status]}</Badge></td>
              <td className="num cm-metric-strong">{m && m.spend ? won(m.spend) : <span className="cm-muted">-</span>}</td>
              {isDb
                ? <><td className="num cm-metric-strong">{m ? `${m.dbCount.toLocaleString()}건` : <span className="cm-muted">-</span>}</td>
                    <td className="num"><CpaText spend={m?.spend || 0} count={m?.dbCount || 0} /></td></>
                : <><td className="num">{m && m.revenue ? won(m.revenue) : <span className="cm-muted">-</span>}</td>
                    <td className="num"><RoasText spend={m?.spend || 0} revenue={m?.revenue || 0} /></td></>}
              <td className="num metric-emphasis" style={{ minWidth: 150 }}>
                {editing === ag.id
                  ? <BudgetEditor initial={ag.budget} budgetType={ag.budgetType} saving={saving} onSave={v => saveBudget(ag, v)} onCancel={() => setEditing(null)} />
                  : <BudgetText budget={ag.budget} budgetType={ag.budgetType} budgetLevel={ag.budgetLevel} level="adset" />}
              </td>
              <td>{ag.startAt ? <>{formatDateTime(ag.startAt)}<br /><span className="cm-muted">{ag.endAt ? formatDateTime(ag.endAt) : '종료일 없음'}</span></> : <span className="cm-muted">캠페인 기간 따름</span>}</td>
              <td className="num">{m ? m.impressions.toLocaleString() : '-'}</td>
              <td className="num">{m ? m.clicks.toLocaleString() : '-'}</td>
              <td className="num">{m ? `${ctr.toFixed(2)}%` : '-'}</td>
              <td className="num">{m ? cpcText(m.spend, m.clicks) : '-'}</td>
              {!isDb && <><td className="num">{m ? conv.toLocaleString() : '-'}</td>
              <td className="num">{m && conv ? won(m.spend / conv) : '-'}</td></>}
              <td>{sched || '-'}</td>
              <td><div className="row-actions">
                <button className="icon-btn" title={ag.status === 'on' ? '끄기' : '켜기'} disabled={!ag.capability.toggle || busy === ag.id} onClick={() => toggle(ag)}><Power size={15} /></button>
                <button className="icon-btn" title={ag.capability.budgetEdit ? '예산 즉시 수정' : '이 단위에서는 예산을 수정할 수 없습니다'} disabled={!ag.capability.budgetEdit} onClick={() => setEditing(ag.id)}><Pencil size={14} /></button>
                <button className={`icon-btn${scheduleLocked ? ' cm-pro-btn' : ''}`} title={scheduleLocked ? '예약은 AI 광고 관리(PRO)에서 쓸 수 있어요' : 'ON/OFF·예산 예약 설정'} disabled={!ag.capability.schedule} onClick={() => onSchedule(ag)}>{scheduleLocked ? <Lock size={14} /> : <CalendarClock size={15} />}</button>
              </div></td>
            </tr>;
          })}
        </tbody>
      </table></div>
    </div>
    <div className="footnote">성과는 위에서 고른 기간에 동기화된 데이터를 {unit} 단위로 합산한 값입니다(오늘 데이터는 다음 자동 동기화 후 반영). 상태·예산은 매체 API에서 바로 읽어 옵니다.{campaign.platform === 'google' ? ' 구글은 예산이 캠페인에만 있어 광고그룹 예산은 수정할 수 없습니다.' : ''}</div>
  </div>;
}
