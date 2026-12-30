import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { AdPreviewModal, AdThumb } from '../components/AdPreview';
import { Badge } from '../components/Badge';
import { ChannelTag } from '../components/ChannelTag';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { apiFetch } from '../hooks/useApi';
import type { Campaign } from '../types/operations';
import type { KpiMode } from '../utils/kpiMode';
import { CpaText, RoasText, childLevelLabel, kpiHeaders } from './CampaignAdSetsView';
import { cpcText } from '../utils/cpc';
import '../styles/campaigns.css';

export type CampaignAdRow = {
  adId: string;
  adName: string;
  adgroupName: string;
  thumbnailUrl: string | null;
  mediaType: string | null;
  videoUrl: string | null;
  title: string;
  body: string;
  cta: string;
  /** 마지막 동기화 때 확인한 상태 */
  status: 'on' | 'off' | 'unknown';
  statusCheckedAt: string | null;
  days: number;
  metrics: { impressions: number; clicks: number; spend: number; dbCount: number; purchases: number; revenue: number };
};

type Props = {
  campaign: Campaign;
  adgroupId: string;
  kpiMode: KpiMode;
  /** 맨 앞 이동 링크 이름(대시보드에서 들어왔으면 '대시보드') */
  backLabel?: string;
  /** 캠페인 전체로 */
  onBackToCampaigns: () => void;
  /** 세트(광고그룹) 목록으로 */
  onBack: () => void;
  /** AI 채팅에서 소재를 켜고 끈 뒤 목록을 다시 불러오라는 신호 */
  reloadSignal?: number;
};

const won = (v: number) => `₩${Math.round(v).toLocaleString()}`;

/** 세트(광고그룹) 하나를 눌러 들어오는 소재 목록. 성과는 동기화된 DB 값만 읽습니다. */
export function CampaignAdsView({ campaign, adgroupId, kpiMode, onBackToCampaigns, onBack, reloadSignal = 0, backLabel = '캠페인 전체' }: Props) {
  const isDb = kpiMode === 'db';
  const kh = kpiHeaders(kpiMode);
  const unit = childLevelLabel(campaign.platform);
  const { range } = useMetricsQuery();
  const [rows, setRows] = useState<CampaignAdRow[]>([]);
  const [adgroupName, setAdgroupName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<CampaignAdRow | null>(null);

  const load = () => {
    setLoading(true); setError('');
    const q = new URLSearchParams({ campaignId: campaign.id, adgroupId, channel: campaign.platform, advertiserId: campaign.advertiserId, from: range.from, to: range.to });
    return apiFetch<{ rows: CampaignAdRow[]; adgroupName: string }>(`/campaigns/ads?${q.toString()}`)
      .then(r => { setRows(r?.rows || []); if (r?.adgroupName) setAdgroupName(r.adgroupName); })
      .catch(e => { setRows([]); setError(e instanceof Error ? e.message : '소재 목록을 불러오지 못했습니다.'); })
      .finally(() => setLoading(false));
  };
  useEffect(() => { void load(); }, [campaign.id, adgroupId, campaign.platform, campaign.advertiserId, range.from, range.to, reloadSignal]);

  // 화면을 열 때는 DB만 읽습니다. 이 버튼을 눌렀을 때만 이 캠페인의 오늘 소재 성과를 매체에서 새로 받아옵니다.
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState('');
  const syncToday = async () => {
    if (syncing) return;
    setSyncing(true); setSyncNote('');
    try {
      const r = await apiFetch<{ failed: { label: string; error: string }[]; syncedAt: string }>('/campaigns/sync-today', { method: 'POST', body: JSON.stringify({ advertiserIds: [campaign.advertiserId], channel: campaign.platform, campaignId: campaign.id }) });
      const time = new Date(r.syncedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      setSyncNote(r.failed.length ? `오늘 데이터 불러오기 실패: ${r.failed.map(f => f.error).join(', ')}` : `${time} 기준 오늘 소재 성과를 매체에서 새로 불러왔습니다.`);
    } catch (e) {
      setSyncNote(`오늘 데이터 불러오기 실패: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSyncing(false);
      await load();
    }
  };

  type SortKey = 'spend' | 'result' | 'eff' | 'ctr' | 'cpc' | 'conv';
  const [sortKey, setSortKey] = useState<SortKey>('spend');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const sortValue = (r: CampaignAdRow) => {
    const m = r.metrics;
    if (sortKey === 'spend') return m.spend;
    if (sortKey === 'result') return isDb ? m.dbCount : m.revenue;
    if (sortKey === 'eff') return isDb ? (m.dbCount ? m.spend / m.dbCount : (m.spend ? Number.MAX_SAFE_INTEGER : -1)) : (m.spend ? m.revenue / m.spend : 0);
    if (sortKey === 'ctr') return m.impressions ? m.clicks / m.impressions : 0;
    if (sortKey === 'cpc') return m.clicks ? m.spend / m.clicks : (m.spend ? Number.MAX_SAFE_INTEGER : -1);
    return m.dbCount + m.purchases;
  };
  const filtered = useMemo(() => rows
    .filter(r => `${r.adName} ${r.title} ${r.body}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => { const d = sortValue(a) - sortValue(b) || a.adName.localeCompare(b.adName, undefined, { numeric: true }); return sortDir === 'asc' ? d : -d; }),
  [rows, query, sortKey, sortDir, kpiMode]);
  const toggleSort = (k: SortKey) => { if (k === sortKey) setSortDir(sortDir === 'asc' ? 'desc' : 'asc'); else { setSortKey(k); setSortDir(k === 'cpc' ? 'asc' : 'desc'); } };
  const arrow = (k: SortKey) => sortKey === k ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';

  const totals = useMemo(() => rows.reduce((t, r) => ({
    spend: t.spend + r.metrics.spend, revenue: t.revenue + r.metrics.revenue, db: t.db + r.metrics.dbCount,
    clicks: t.clicks + r.metrics.clicks, impressions: t.impressions + r.metrics.impressions,
  }), { spend: 0, revenue: 0, db: 0, clicks: 0, impressions: 0 }), [rows]);
  const colCount = isDb ? 9 : 11;
  const title = adgroupName || `${unit} ${adgroupId}`;

  return <div>
    <nav className="cm-breadcrumb" aria-label="경로">
      <button type="button" className="cm-crumb-link" onClick={onBackToCampaigns}>{backLabel}</button>
      <ChevronRight size={14} className="cm-muted" />
      <button type="button" className="cm-crumb-link" onClick={onBack}><ArrowLeft size={14} /><ChannelTag channel={campaign.platform} /> {campaign.name}</button>
      <ChevronRight size={14} className="cm-muted" />
      <span className="cm-crumb-current">{title}</span>
    </nav>

    <MetricsDateBar />

    <div className="summary-grid summary-grid-compact">
      <div className="summary-card"><div className="summary-card-label">소재 수 (기간 내 집행)</div><div className="summary-card-value">{rows.length}</div></div>
      <div className="summary-card"><div className="summary-card-label">기간 소진 금액</div><div className="summary-card-value">{won(totals.spend)}</div></div>
      {isDb
        ? <div className="summary-card"><div className="summary-card-label">기간 DB 수 · DB당 단가</div><div className="summary-card-value">{totals.db.toLocaleString()}건 <small style={{ fontSize: 14 }}><CpaText spend={totals.spend} count={totals.db} /></small></div></div>
        : <div className="summary-card"><div className="summary-card-label">기간 매출 · ROAS</div><div className="summary-card-value">{won(totals.revenue)} <small style={{ fontSize: 14 }}><RoasText spend={totals.spend} revenue={totals.revenue} /></small></div></div>}
      <div className="summary-card"><div className="summary-card-label">평균 CPC · CTR</div><div className="summary-card-value">{cpcText(totals.spend, totals.clicks)} <small style={{ fontSize: 14 }}>{totals.impressions ? `${(totals.clicks / totals.impressions * 100).toFixed(2)}%` : '-'}</small></div></div>
    </div>

    <div className="card compact-card">
      <div className="filter-row">
        <div className="campaign-search-box"><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="소재명·문구 검색" /></div>
        <button className="btn" onClick={() => void syncToday()} disabled={loading || syncing} title="이 캠페인의 오늘 소재 성과를 매체에서 새로 받아옵니다"><RefreshCw size={14} />{syncing ? '오늘 데이터 불러오는 중' : '동기화'}</button>
      </div>
      {syncNote && <div className="footnote" style={{ margin: '8px 0 0', color: syncNote.includes('실패') ? '#b91c1c' : undefined }}>{syncNote}</div>}
    </div>

    {error && <div className="card" style={{ color: '#b91c1c', borderColor: '#fecaca' }}>{error}</div>}

    <div className="card" style={{ padding: 0 }}>
      <div className="table-scroll fixed-scroll-box"><table className="data-table campaign-table cm-table">
        <thead><tr>
          <th>소재</th><th>상태</th>
          <th className="num cm-sort-th" onClick={() => toggleSort('spend')}>소진 금액{arrow('spend')}</th>
          <th className="num cm-sort-th" onClick={() => toggleSort('result')}>{kh.result}{arrow('result')}</th>
          <th className="num cm-sort-th" onClick={() => toggleSort('eff')}>{kh.eff}{arrow('eff')}</th>
          <th className="num">노출</th><th className="num">클릭</th>
          <th className="num cm-sort-th" onClick={() => toggleSort('ctr')}>CTR{arrow('ctr')}</th>
          <th className="num cm-sort-th" onClick={() => toggleSort('cpc')}>CPC{arrow('cpc')}</th>
          {!isDb && <><th className="num cm-sort-th" onClick={() => toggleSort('conv')}>전환{arrow('conv')}</th><th className="num">전환당 비용</th></>}
        </tr></thead>
        <tbody>
          {loading && <tr><td colSpan={colCount} className="cm-empty">소재 불러오는 중...</td></tr>}
          {!loading && !error && filtered.length === 0 && <tr><td colSpan={colCount} className="cm-empty">{rows.length ? '조건에 맞는 소재가 없습니다.' : '선택한 기간에 이 세트의 소재 성과가 없습니다. 기간을 넓히거나 동기화를 눌러 주세요.'}</td></tr>}
          {!loading && filtered.map(ad => {
            const m = ad.metrics;
            const conv = m.dbCount + m.purchases;
            const ctr = m.impressions ? (m.clicks / m.impressions) * 100 : 0;
            return <tr key={ad.adId}>
              <td>
                <button type="button" className="cm-ad-cell" onClick={() => setPreview(ad)} title="소재 크게 보기">
                  <AdThumb ad={ad} channel={campaign.platform} />
                  <span className="cm-ad-text"><b>{ad.adName}</b>{(ad.title || ad.body) && <small>{ad.title || ad.body}</small>}</span>
                </button>
              </td>
              <td>{ad.status === 'unknown' ? <span className="cm-muted">-</span> : <Badge tone={ad.status === 'on' ? 'success' : 'neutral'}>{ad.status === 'on' ? '운영 중' : '중지'}</Badge>}</td>
              <td className="num cm-metric-strong">{m.spend ? won(m.spend) : <span className="cm-muted">-</span>}</td>
              {isDb
                ? <><td className="num cm-metric-strong">{m.dbCount.toLocaleString()}건</td><td className="num"><CpaText spend={m.spend} count={m.dbCount} /></td></>
                : <><td className="num">{m.revenue ? won(m.revenue) : <span className="cm-muted">-</span>}</td><td className="num"><RoasText spend={m.spend} revenue={m.revenue} /></td></>}
              <td className="num">{m.impressions.toLocaleString()}</td>
              <td className="num">{m.clicks.toLocaleString()}</td>
              <td className="num">{m.impressions ? `${ctr.toFixed(2)}%` : '-'}</td>
              <td className="num">{cpcText(m.spend, m.clicks)}</td>
              {!isDb && <><td className="num">{conv.toLocaleString()}</td><td className="num">{conv ? won(m.spend / conv) : '-'}</td></>}
            </tr>;
          })}
        </tbody>
      </table></div>
    </div>
    <div className="footnote">소재 성과와 상태는 마지막 동기화(자동 9시·18시, 또는 동기화 버튼) 때 받아 둔 값입니다. 이 화면을 열 때는 매체를 부르지 않습니다. 소재를 누르면 이미지·영상과 문구를 크게 볼 수 있습니다.</div>

    {preview && <AdPreviewModal ad={preview} channel={campaign.platform} onClose={() => setPreview(null)} kpis={[
      { label: '소진 금액', value: won(preview.metrics.spend) },
      { label: kh.result, value: isDb ? `${preview.metrics.dbCount.toLocaleString()}건` : won(preview.metrics.revenue) },
      { label: 'CTR', value: preview.metrics.impressions ? `${(preview.metrics.clicks / preview.metrics.impressions * 100).toFixed(2)}%` : '-' },
      { label: 'CPC', value: cpcText(preview.metrics.spend, preview.metrics.clicks) },
    ]} />}
  </div>;
}
