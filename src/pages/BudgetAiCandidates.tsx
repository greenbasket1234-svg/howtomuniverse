import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricRows } from '../hooks/useMetrics';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import type { CampaignMetricRow, CreativeMetricRow, KeywordMetricRow } from '../types/metrics';
import { buildLiveRecommendations } from '../analytics/recommendations/liveRecommendationEngine';
import { advertiserMatcher } from '../analytics/recommendations/recommendationSections';

/**
 * AI 광고 관리 > AI 예산 추천(2026-12-30, 유료)의 윗부분.
 * AI 진단과 같은 계산(실제 캠페인·소재·키워드 성과)에서 예산 확대·축소 후보만 모아 보여줍니다.
 * 계산할 데이터가 없으면 아무것도 만들어 내지 않고 '후보 없음'으로 보여줍니다.
 */
export function BudgetAiCandidates() {
  const { filterValue } = useAdvertiserFilter();
  const campaign = useMetricRows<CampaignMetricRow>('/metrics/campaigns');
  const creative = useMetricRows<CreativeMetricRow>('/metrics/creatives');
  const keyword = useMetricRows<KeywordMetricRow>('/metrics/keywords');
  const recs = useMemo(() => {
    const all = buildLiveRecommendations(campaign.rows, creative.rows, keyword.rows).filter(r => r.type === 'increase_budget' || r.type === 'decrease_budget');
    const match = advertiserMatcher(filterValue, all.map(r => r.advertiserName));
    return all.filter(r => match(r.advertiserName)).sort((a, b) => b.priorityScore - a.priorityScore);
  }, [campaign.rows, creative.rows, keyword.rows, filterValue]);
  const loading = campaign.loading || creative.loading || keyword.loading;
  const error = campaign.error || creative.error || keyword.error;
  return <>
    <MetricsDateBar />
    <section className="card ops-card">
      <div className="ops-card-head"><h3>AI 진단 기준 예산 조정 후보</h3><span className="muted">선택 기간 실제 성과 기준</span></div>
      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}
      {loading ? <p className="muted">캠페인·소재·키워드 성과를 분석하는 중입니다.</p>
        : recs.length === 0 ? <p className="muted">지금 광고주·기간에서 예산을 늘리거나 줄일 후보를 찾지 못했어요.</p>
        : <table className="ops-table"><thead><tr><th>광고주</th><th>매체</th><th>대상</th><th>제안</th><th>근거</th><th>신뢰도</th><th /></tr></thead><tbody>
          {recs.map(r => <tr key={r.recommendationId}>
            <td><b>{r.advertiserName}</b></td>
            <td>{r.mediaName || '-'}</td>
            <td>{r.targetLabel}{r.campaignName && r.campaignName !== r.targetLabel && <small style={{ display: 'block', color: '#94a3b8' }}>{r.campaignName}</small>}</td>
            <td><span style={{ padding: '3px 8px', borderRadius: 999, fontWeight: 800, fontSize: 12, background: r.type === 'increase_budget' ? '#dcfce7' : '#ffedd5', color: r.type === 'increase_budget' ? '#15803d' : '#c2410c' }}>{r.type === 'increase_budget' ? '확대' : '축소'}</span></td>
            <td style={{ maxWidth: 320, whiteSpace: 'normal', fontSize: 12.5, color: '#475569' }}>{r.summary}</td>
            <td>{r.confidence.label}</td>
            <td><Link className="btn secondary sm" to={`/insights/ai-recommendations/${encodeURIComponent(r.recommendationId)}`}>자세히</Link></td>
          </tr>)}
        </tbody></table>}
    </section>
  </>;
}
