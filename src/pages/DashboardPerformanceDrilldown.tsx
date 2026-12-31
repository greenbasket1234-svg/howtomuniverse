import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, ExternalLink, Pencil, Power, Settings2 } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AdPreviewModal, AdThumb } from '../components/AdPreview';
import { Badge } from '../components/Badge';
import { ChannelTag } from '../components/ChannelTag';
import { MediaLogo } from '../components/MediaLogo';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { apiFetch } from '../hooks/useApi';
import { metricQuery } from '../hooks/useMetrics';
import type { CampaignMetricRow } from '../types/metrics';
import type { AdGroupRow, Campaign } from '../types/operations';
import type { CampaignAdRow } from './CampaignAdsView';
import { ADSET_PLATFORMS, BudgetEditor, BudgetText, childLevelLabel, statusLabel, statusTone } from './CampaignAdSetsView';

/**
 * 대시보드 "광고 성과 지표" 표에서 행을 눌렀을 때 들어가는 아래 단계 화면입니다.
 *  매체(또는 광고주) → 캠페인 → 세트(광고그룹) → 소재(썸네일)
 * 데이터는 매체별 광고 관리(캠페인 관리)와 같은 API(/metrics/campaigns, /campaigns/adgroups, /campaigns/ads)를 그대로 씁니다.
 * 2026-12-30 메뉴 재구성: 캠페인 단계에서 바로 켜기·끄기·예산 수정을 하고, 캠페인을 누르면 캠페인 관리의
 * 세트(광고그룹) 관리 화면으로 들어갑니다(세트 켜기·끄기·예산·예약, 소재). 맨 앞 '대시보드' 링크로 이 화면에 돌아옵니다.
 * 캠페인 관리 목록에서 찾을 수 없는 캠페인(당근·틱톡 등 읽기 전용, 권한 없음)은 예전처럼 성과만 아래 단계로 봅니다.
 * 기간은 대시보드 상단 기간을, 광고주는 대시보드에서 보고 있던 광고주 범위를 그대로 따릅니다.
 */
export type PerfDrillTarget = { kind: 'media'; name: string } | { kind: 'account'; advertiserId: string; name: string };

type Raw = { spend: number; impressions: number; clicks: number; dbCount: number; purchases: number; revenue: number };
type Row = { key: string; name: string; sub?: string; channel: string; status?: AdGroupRow['status']; raw: Raw | null; drillable: boolean; onOpen?: () => void; ad?: CampaignAdRow; campaign?: Campaign | null };
type SortKey = 'name' | 'spend' | 'impressions' | 'cpm' | 'clicks' | 'ctr' | 'cpc' | 'conversions' | 'cvr' | 'revenue' | 'cpa' | 'roas';

const money = (v: number) => `₩${Math.round(v).toLocaleString()}`;
const emptyRaw = (): Raw => ({ spend: 0, impressions: 0, clicks: 0, dbCount: 0, purchases: 0, revenue: 0 });
const conv = (r: Raw) => r.dbCount + r.purchases;
const valueOf = (key: SortKey, r: Raw | null): number => {
  if (!r) return -1;
  switch (key) {
    case 'spend': return r.spend;
    case 'impressions': return r.impressions;
    case 'cpm': return r.impressions ? r.spend / r.impressions * 1000 : 0;
    case 'clicks': return r.clicks;
    case 'ctr': return r.impressions ? r.clicks / r.impressions * 100 : 0;
    case 'cpc': return r.clicks ? r.spend / r.clicks : 0;
    case 'conversions': return conv(r);
    case 'cvr': return r.clicks ? conv(r) / r.clicks * 100 : 0;
    case 'revenue': return r.revenue;
    case 'cpa': return conv(r) ? r.spend / conv(r) : 0;
    case 'roas': return r.spend ? r.revenue / r.spend * 100 : 0;
    default: return 0;
  }
};
const sumRaw = (rows: (Raw | null)[]) => rows.reduce<Raw>((t, r) => r ? { spend: t.spend + r.spend, impressions: t.impressions + r.impressions, clicks: t.clicks + r.clicks, dbCount: t.dbCount + r.dbCount, purchases: t.purchases + r.purchases, revenue: t.revenue + r.revenue } : t, emptyRaw());

function MetricCells({ r }: { r: Raw | null }) {
  if (!r) return <>{Array.from({ length: 11 }, (_, i) => <td key={i} className="cm-muted">-</td>)}</>;
  const c = conv(r);
  const parts: string[] = [];
  if (r.dbCount > 0) parts.push(`DB ${r.dbCount.toLocaleString()}`);
  if (r.purchases > 0) parts.push(`구매 ${r.purchases.toLocaleString()}`);
  return <>
    <td>{money(r.spend)}</td>
    <td>{r.impressions.toLocaleString()}</td>
    <td>{money(valueOf('cpm', r))}</td>
    <td>{r.clicks.toLocaleString()}</td>
    <td>{valueOf('ctr', r).toFixed(2)}%</td>
    <td>{money(valueOf('cpc', r))}</td>
    <td><span className="conversion-breakdown-cell"><b>{c.toLocaleString()}</b>{parts.length > 0 && <small>{parts.join(' · ')}</small>}</span></td>
    <td>{valueOf('cvr', r).toFixed(2)}%</td>
    <td>{r.revenue ? money(r.revenue) : '-'}</td>
    <td>{c ? money(valueOf('cpa', r)) : '-'}</td>
    <td>{r.spend && r.revenue ? `${valueOf('roas', r).toFixed(0)}%` : '-'}</td>
  </>;
}

type Props = {
  target: PerfDrillTarget;
  /** 대시보드에서 보고 있던 광고주 범위(상단 광고주 선택·검색 결과) */
  advertiserIds: string[];
  /** 매체 키(naver, gfa 등)를 대시보드 매체 이름(네이버 등)으로 바꾸는 함수 - 대시보드 표와 같은 묶음을 쓰기 위함 */
  platformOf: (channel: string) => string;
  onBackToTop: () => void;
  /** 대시보드 새로고침이 끝날 때마다 올라가며, 캠페인 성과를 다시 읽습니다. */
  refreshKey?: number;
};

export function DashboardPerformanceDrilldown({ target, advertiserIds, platformOf, onBackToTop, refreshKey = 0 }: Props) {
  const { range } = useMetricsQuery();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // 캠페인 관리(세트 관리)로 넘어갈 때 지금 주소를 넘겨서, 그 화면의 맨 앞 링크가 이 대시보드로 돌아오게 합니다.
  const manageHref = (channel: string, campaignId: string, adset = '') => `/campaigns?campaign=${encodeURIComponent(`${channel}~${campaignId}`)}${adset ? `&adset=${encodeURIComponent(adset)}` : ''}`;
  const goManage = (channel: string, campaignId: string, adset = '') => navigate(manageHref(channel, campaignId, adset), { state: { from: `${location.pathname}${location.search}` } });
  // 캠페인 단계는 주소(?pc=매체~광고주~캠페인ID)에 남겨서 뒤로가기·새로고침에도 같은 화면이 유지됩니다.
  const pc = searchParams.get('pc') || '';
  const [pcChannel, pcAdvertiser, ...pcRest] = pc.split('~');
  const pcCampaignId = pcRest.join('~');
  const openCampaign = (r: CampaignMetricRow) => { const next = new URLSearchParams(searchParams); next.set('pc', `${r.channel}~${r.advertiserId}~${r.campaignId}`); next.delete('ps'); setSearchParams(next); };
  const backToCampaigns = () => { const next = new URLSearchParams(searchParams); next.delete('pc'); next.delete('ps'); setSearchParams(next); };
  // 세트(광고그룹)를 누르면 그 아래 소재로 들어갑니다(?ps=세트ID).
  const ps = pc ? searchParams.get('ps') || '' : '';
  const openSet = (id: string) => { const next = new URLSearchParams(searchParams); next.set('ps', id); setSearchParams(next); };
  const backToSets = () => { const next = new URLSearchParams(searchParams); next.delete('ps'); setSearchParams(next); };

  // ── 캠페인 목록 ──
  const [campaigns, setCampaigns] = useState<CampaignMetricRow[]>([]);
  const [campLoading, setCampLoading] = useState(true);
  const [campError, setCampError] = useState('');
  const advertiserFilter = target.kind === 'account' ? target.advertiserId : '';
  const campLoadedFor = useRef('');
  useEffect(() => {
    let alive = true;
    const target = `${range.from}|${range.to}|${advertiserFilter}`;
    const quiet = campLoadedFor.current === target;
    if (!quiet) { campLoadedFor.current = ''; setCampLoading(true); setCampError(''); }
    apiFetch<{ rows: CampaignMetricRow[] }>(`/metrics/campaigns?${metricQuery(range, advertiserFilter ? { advertiserId: advertiserFilter } : {})}`)
      .then(r => { if (alive) { campLoadedFor.current = target; setCampaigns(r.rows || []); } })
      .catch(e => { if (alive && !quiet) { setCampaigns([]); setCampError(e instanceof Error ? e.message : '캠페인 성과를 불러오지 못했습니다.'); } })
      .finally(() => { if (alive) setCampLoading(false); });
    return () => { alive = false; };
  }, [range.from, range.to, advertiserFilter, refreshKey]);

  // ── 캠페인 관리용 목록(상태·예산·가능 작업) ── 캠페인 관리 화면과 같은 /campaigns 목록을 씁니다.
  const [managed, setManaged] = useState<Map<string, Campaign>>(new Map());
  useEffect(() => {
    let alive = true;
    apiFetch<Campaign[]>('/campaigns?status=all')
      .then(list => { if (alive) setManaged(new Map((list || []).map(c => [`${c.platform}|${c.id}`, c]))); })
      .catch(() => { /* 목록을 못 받으면 예전처럼 성과만 보여줍니다. */ });
    return () => { alive = false; };
  }, []);
  const managedOf = (channel: string, campaignId: string) => managed.get(`${channel}|${campaignId}`) || null;
  const [busy, setBusy] = useState('');
  const [editingBudget, setEditingBudget] = useState('');
  const [budgetSaving, setBudgetSaving] = useState(false);
  const toggleCampaign = async (c: Campaign) => {
    if (!c.capability.toggle) return;
    const nextStatus = c.status === 'on' ? 'off' : 'on';
    if (!confirm(`${c.name} 캠페인을 실제로 ${nextStatus === 'off' ? '중지' : '재개'}할까요? 이 작업은 실제 광고 계정에 바로 반영됩니다.`)) return;
    setBusy(`${c.platform}|${c.id}`);
    try {
      await apiFetch('/campaigns', { method: 'PUT', body: JSON.stringify({ id: c.id, channel: c.platform, advertiserId: c.advertiserId, status: nextStatus }) });
      setManaged(prev => { const next = new Map(prev); next.set(`${c.platform}|${c.id}`, { ...c, status: nextStatus }); return next; });
    } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(''); }
  };
  const saveBudget = async (c: Campaign, v: number) => {
    setBudgetSaving(true);
    try {
      await apiFetch('/campaigns/budget', { method: 'PATCH', body: JSON.stringify({ id: c.id, targetType: 'campaign', channel: c.platform, advertiserId: c.advertiserId, budget: v, budgetType: c.budgetType }) });
      setManaged(prev => { const next = new Map(prev); next.set(`${c.platform}|${c.id}`, { ...c, budget: v }); return next; });
      setEditingBudget('');
    } catch (e) { alert(e instanceof Error ? e.message : '예산 변경에 실패했습니다.'); }
    finally { setBudgetSaving(false); }
  };

  const scope = useMemo(() => new Set(advertiserIds.map(String)), [advertiserIds]);
  const scopedCampaigns = useMemo(() => campaigns.filter(r => {
    if (!scope.has(String(r.advertiserId))) return false;
    if (target.kind === 'media') return platformOf(r.channel) === target.name;
    return String(r.advertiserId) === target.advertiserId;
  }), [campaigns, scope, target, platformOf]);
  const multiAdvertiser = new Set(scopedCampaigns.map(r => String(r.advertiserId))).size > 1;
  const currentCampaign = pc ? campaigns.find(r => r.channel === pcChannel && String(r.advertiserId) === pcAdvertiser && String(r.campaignId) === pcCampaignId) || null : null;

  // ── 세트(광고그룹) 목록 ──
  const [sets, setSets] = useState<AdGroupRow[]>([]);
  const [setLoading, setSetLoading] = useState(false);
  const [setError, setSetError] = useState('');
  const [showIdleSets, setShowIdleSets] = useState(false);
  useEffect(() => {
    if (!pc || !pcCampaignId) return;
    let alive = true;
    setSetLoading(true); setSetError(''); setSets([]);
    const q = new URLSearchParams({ campaignId: pcCampaignId, channel: pcChannel, advertiserId: pcAdvertiser, from: range.from, to: range.to, status: 'all' });
    apiFetch<AdGroupRow[]>(`/campaigns/adgroups?${q.toString()}`)
      .then(r => { if (alive) setSets(r || []); })
      .catch(e => { if (alive) setSetError(e instanceof Error ? e.message : `${childLevelLabel(pcChannel)} 목록을 불러오지 못했습니다.`); })
      .finally(() => { if (alive) setSetLoading(false); });
    return () => { alive = false; };
  }, [pc, range.from, range.to]);

  // ── 소재 목록 ── 동기화된 DB 값만 읽습니다.
  const [ads, setAds] = useState<CampaignAdRow[]>([]);
  const [adsSetName, setAdsSetName] = useState('');
  const [adLoading, setAdLoading] = useState(false);
  const [adError, setAdError] = useState('');
  const [preview, setPreview] = useState<CampaignAdRow | null>(null);
  useEffect(() => {
    setPreview(null);
    if (!ps || !pcCampaignId) return;
    let alive = true;
    setAdLoading(true); setAdError(''); setAds([]); setAdsSetName('');
    const q = new URLSearchParams({ campaignId: pcCampaignId, adgroupId: ps, channel: pcChannel, advertiserId: pcAdvertiser, from: range.from, to: range.to });
    apiFetch<{ rows: CampaignAdRow[]; adgroupName: string }>(`/campaigns/ads?${q.toString()}`)
      .then(r => { if (alive) { setAds(r?.rows || []); setAdsSetName(r?.adgroupName || ''); } })
      .catch(e => { if (alive) setAdError(e instanceof Error ? e.message : '소재 목록을 불러오지 못했습니다.'); })
      .finally(() => { if (alive) setAdLoading(false); });
    return () => { alive = false; };
  }, [pc, ps, range.from, range.to]);
  const setName = sets.find(s => String(s.id) === ps)?.name || adsSetName || ps;

  // ── 정렬(대시보드 표와 같은 방식: 머리글 클릭) ──
  const [sortKey, setSortKey] = useState<SortKey>('spend');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const toggleSort = (k: SortKey) => { if (k === sortKey) setSortDir(sortDir === 'asc' ? 'desc' : 'asc'); else { setSortKey(k); setSortDir(k === 'name' ? 'asc' : 'desc'); } };
  const arrow = (k: SortKey) => sortKey === k ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
  const sortRows = (list: Row[]) => [...list].sort((a, b) => {
    const d = sortKey === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : (valueOf(sortKey, a.raw) - valueOf(sortKey, b.raw)) || a.name.localeCompare(b.name, undefined, { numeric: true });
    return sortDir === 'asc' ? d : -d;
  });

  const level: 'campaign' | 'set' | 'ad' = ps ? 'ad' : pc ? 'set' : 'campaign';
  const unit = childLevelLabel(pcChannel);
  const hiddenIdle = sets.filter(s => s.status === 'off' && !(s.metrics && (s.metrics.spend || s.metrics.impressions))).length;

  const rows: Row[] = level === 'campaign'
    ? scopedCampaigns.map(r => {
      const drillable = ADSET_PLATFORMS.includes(r.channel) && !!r.campaignId;
      const campaign = r.campaignId ? managedOf(r.channel, String(r.campaignId)) : null;
      // 캠페인 관리 목록에 있는 캠페인은 세트 관리 화면(켜기·끄기·예산·예약)으로, 없으면 예전처럼 성과만 아래 단계로 봅니다.
      const onOpen = drillable ? (campaign ? () => goManage(r.channel, String(r.campaignId)) : () => openCampaign(r)) : undefined;
      return { key: `${r.channel}~${r.advertiserId}~${r.campaignId}`, name: r.campaignName || r.campaignId, sub: multiAdvertiser || target.kind === 'account' ? [multiAdvertiser ? r.advertiserName : '', target.kind === 'account' ? platformOf(r.channel) : ''].filter(Boolean).join(' · ') : undefined, channel: r.channel,
        raw: { spend: r.spend, impressions: r.impressions, clicks: r.clicks, dbCount: r.dbCount, purchases: r.purchases || 0, revenue: r.revenue || 0 }, drillable, onOpen, campaign };
    })
    : level === 'ad'
    ? ads.map(a => ({ key: a.adId, name: a.adName, sub: a.title || a.body || undefined, channel: pcChannel, status: a.status === 'unknown' ? undefined : a.status, raw: a.metrics, drillable: false, onOpen: () => setPreview(a), ad: a }))
    : sets.filter(s => showIdleSets || !(s.status === 'off' && !(s.metrics && (s.metrics.spend || s.metrics.impressions))))
      .map(s => ({ key: s.id, name: s.name, channel: s.platform, status: s.status, raw: s.metrics ? { ...s.metrics } : null, drillable: !!s.metrics, onOpen: s.metrics ? () => openSet(String(s.id)) : undefined }));
  const sorted = sortRows(rows);
  const total = sumRaw(rows.map(r => r.raw));
  const loading = level === 'campaign' ? campLoading : level === 'ad' ? adLoading : setLoading;
  const error = level === 'campaign' ? campError : level === 'ad' ? adError : setError;
  const topLabel = target.kind === 'media' ? '매체 전체' : '계정 전체';
  const colCount = 13;
  const levelName = level === 'campaign' ? '캠페인' : level === 'ad' ? '소재' : unit;

  return <div className="perf-drill">
    <nav className="cm-breadcrumb perf-drill-crumbs" aria-label="경로">
      <button type="button" className="cm-crumb-link" onClick={onBackToTop}><ArrowLeft size={14} />{topLabel}</button>
      <ChevronRight size={14} className="cm-muted" />
      {level === 'campaign'
        ? <span className="cm-crumb-current">{target.kind === 'media' && <MediaLogo name={target.name} size={16} />}{target.name} 캠페인</span>
        : <>
          <button type="button" className="cm-crumb-link" onClick={backToCampaigns}>{target.kind === 'media' && <MediaLogo name={target.name} size={14} />}{target.name}</button>
          <ChevronRight size={14} className="cm-muted" />
          {level === 'set'
            ? <span className="cm-crumb-current"><ChannelTag channel={pcChannel} /> {currentCampaign?.campaignName || pcCampaignId} · {unit}</span>
            : <>
              <button type="button" className="cm-crumb-link" onClick={backToSets}><ChannelTag channel={pcChannel} /> {currentCampaign?.campaignName || pcCampaignId}</button>
              <ChevronRight size={14} className="cm-muted" />
              <span className="cm-crumb-current">{setName} · 소재</span>
            </>}
          {managedOf(pcChannel, pcCampaignId) && <button type="button" className="btn sm secondary perf-drill-manage" onClick={() => goManage(pcChannel, pcCampaignId, ps)} title="켜기·끄기·예산 수정·예약을 하는 캠페인 관리 화면으로 갑니다"><ExternalLink size={13} />캠페인 관리에서 열기</button>}
        </>}
    </nav>
    <div className="perf-drill-note">
      {level === 'campaign'
        ? <>선택한 기간({range.from} ~ {range.to}) 동안 성과가 있는 캠페인입니다. 여기서 바로 켜기·끄기와 예산 수정을 하고, 캠페인을 누르면 {target.kind === 'media' ? childLevelLabel(CHANNEL_OF[target.name] || '') : '세트(광고그룹)'} 관리로 들어갑니다.</>
        : level === 'ad'
        ? <>선택한 기간({range.from} ~ {range.to})에 집행된 소재별 성과입니다. 소재를 누르면 이미지·영상과 문구를 크게 볼 수 있습니다.</>
        : <>선택한 기간({range.from} ~ {range.to})의 {unit}별 성과입니다. {unit === '광고그룹' ? '광고그룹을' : '광고세트를'} 누르면 소재로 들어갑니다. {hiddenIdle > 0 && <button type="button" className={`btn sm ${showIdleSets ? 'primary' : 'secondary'}`} onClick={() => setShowIdleSets(v => !v)}>{showIdleSets ? `성과 없는 꺼진 ${unit} 숨기기` : `성과 없는 꺼진 ${unit} ${hiddenIdle}개 더 보기`}</button>}</>}
    </div>
    {/* 단계·기간이 바뀌면 표를 새로 그립니다. 공통 표 검색이 처음 본 행만 기억해서, 같은 표를 다시 쓰면 아래 단계에서 검색이 안 됩니다. */}
    <div className="capture-table-wrap" key={[level, pc, ps, range.from, range.to, showIdleSets].join('|')}><table><thead><tr>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('name')}>{levelName}{arrow('name')}</th>
      <th>{level === 'campaign' ? '상태·관리' : '상태'}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('spend')}>광고비{arrow('spend')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('impressions')}>노출{arrow('impressions')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('cpm')}>CPM{arrow('cpm')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('clicks')}>클릭{arrow('clicks')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('ctr')}>CTR{arrow('ctr')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('cpc')}>CPC{arrow('cpc')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('conversions')}>전환{arrow('conversions')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('cvr')}>전환율{arrow('cvr')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('revenue')}>전환매출{arrow('revenue')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('cpa')}>CPA{arrow('cpa')}</th>
      <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('roas')}>ROAS{arrow('roas')}</th>
    </tr></thead><tbody>
      {loading && <tr><td colSpan={colCount} className="cm-empty">{levelName} 불러오는 중...</td></tr>}
      {!loading && error && <tr><td colSpan={colCount} className="cm-empty" style={{ color: '#b91c1c' }}>{error}</td></tr>}
      {!loading && !error && sorted.length === 0 && <tr><td colSpan={colCount} className="cm-empty">{level === 'campaign' ? '이 기간에 성과가 잡힌 캠페인이 없습니다.' : level === 'ad' ? `이 ${unit}에는 소재별로 받아 둔 성과가 없습니다. 쇼핑검색처럼 키워드로만 성과가 잡히는 광고는 소재가 나오지 않을 수 있습니다.` : `이 기간에 성과가 잡힌 ${unit}가 없습니다.`}</td></tr>}
      {!loading && !error && sorted.map(r => <tr key={r.key} className={r.onOpen ? 'perf-drill-row' : undefined} onClick={r.onOpen} title={r.ad ? '눌러서 소재 크게 보기' : r.drillable ? `눌러서 ${level === 'set' ? '소재' : childLevelLabel(r.channel)} 보기` : undefined}>
        <td><span className="media-name-cell perf-drill-name">
          {level === 'campaign' && <ChannelTag channel={r.channel} />}
          {r.ad && <AdThumb ad={r.ad} channel={r.channel} />}
          <span className={r.ad ? 'perf-drill-ad-text' : undefined}><span className="perf-drill-title">{r.name}</span>{r.sub && <small className="cm-muted perf-drill-sub">{r.sub}</small>}</span>
          {r.drillable && <ChevronRight size={14} className="perf-drill-chevron" />}
        </span></td>
        {level === 'campaign'
          ? <td onClick={e => e.stopPropagation()} className="perf-drill-manage-cell">{r.campaign ? <CampaignQuickActions c={r.campaign} busy={busy === `${r.campaign.platform}|${r.campaign.id}`}
              editing={editingBudget === `${r.campaign.platform}|${r.campaign.id}`} saving={budgetSaving}
              onToggle={() => toggleCampaign(r.campaign!)} onEditBudget={() => setEditingBudget(`${r.campaign!.platform}|${r.campaign!.id}`)} onCancelBudget={() => setEditingBudget('')}
              onSaveBudget={v => saveBudget(r.campaign!, v)} onManage={r.drillable ? () => goManage(r.channel, r.campaign!.id) : undefined} /> : <span className="cm-muted" title="이 캠페인은 여기서 켜고 끌 수 없어요(읽기 전용 매체이거나 목록에 없음)">-</span>}</td>
          : <td>{r.status ? <Badge tone={statusTone[r.status]}>{statusLabel[r.status]}</Badge> : '-'}</td>}
        <MetricCells r={r.raw} />
      </tr>)}
      {!loading && !error && sorted.length > 0 && <tr className="sum"><td>합계</td><td /><MetricCells r={total} /></tr>}
    </tbody></table></div>
    {level === 'campaign' && !loading && rows.some(r => !r.drillable) && <div className="perf-drill-note">당근·카카오·틱톡 캠페인은 아직 세트 단위 데이터를 지원하지 않아 캠페인까지만 볼 수 있습니다.</div>}
    {preview && <AdPreviewModal ad={preview} channel={pcChannel} onClose={() => setPreview(null)} kpis={[
      { label: '광고비', value: money(preview.metrics.spend) },
      { label: '전환', value: conv(preview.metrics).toLocaleString() },
      { label: 'CTR', value: `${valueOf('ctr', preview.metrics).toFixed(2)}%` },
      { label: 'ROAS', value: preview.metrics.spend && preview.metrics.revenue ? `${valueOf('roas', preview.metrics).toFixed(0)}%` : '-' },
    ]} />}
  </div>;
}

const CHANNEL_OF: Record<string, string> = { 메타: 'meta', 네이버: 'naver', 구글: 'google' };

/** 대시보드 캠페인 단계의 상태·켜기·끄기·예산 칸(캠페인 관리와 같은 API) */
function CampaignQuickActions({ c, busy, editing, saving, onToggle, onEditBudget, onCancelBudget, onSaveBudget, onManage }: {
  c: Campaign; busy: boolean; editing: boolean; saving: boolean;
  onToggle: () => void; onEditBudget: () => void; onCancelBudget: () => void; onSaveBudget: (v: number) => void; onManage?: () => void;
}) {
  if (editing) return <BudgetEditor initial={c.budget} budgetType={c.budgetType} saving={saving} onSave={onSaveBudget} onCancel={onCancelBudget} />;
  return <div className="perf-quick">
    <Badge tone={statusTone[c.status]}>{statusLabel[c.status]}</Badge>
    <small className="perf-quick-budget"><BudgetText budget={c.budget} budgetType={c.budgetType} budgetLevel={c.budgetLevel} level="campaign" sharedBudget={c.sharedBudget} /></small>
    <span className="perf-quick-btns">
      <button type="button" className="icon-btn" title={c.status === 'on' ? '끄기' : '켜기'} aria-label={c.status === 'on' ? '캠페인 끄기' : '캠페인 켜기'} disabled={!c.capability.toggle || busy} onClick={onToggle}><Power size={14} /></button>
      <button type="button" className="icon-btn" title={c.capability.budgetEdit ? '예산 즉시 수정' : (c.budgetLevel === 'adset' ? '세트별 예산 캠페인입니다. 세트 관리에서 수정하세요.' : '예산을 수정할 수 없습니다')} aria-label="예산 수정" disabled={!c.capability.budgetEdit} onClick={onEditBudget}><Pencil size={13} /></button>
      {onManage && <button type="button" className="icon-btn" title="세트(광고그룹) 관리" aria-label="세트 관리" onClick={onManage}><Settings2 size={14} /></button>}
    </span>
  </div>;
}
