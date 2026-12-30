import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ChannelTag } from '../components/ChannelTag';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { apiFetch } from '../hooks/useApi';
import { metricQuery } from '../hooks/useMetrics';
import { automationApi, nextRunAt, ruleScheduleSummary, type AutomationRule } from '../automation/automationApi';
import { AdvertiserScopeBadge, useAutomationAdvertiserScope } from '../automation/advertiserScope';
import type { Campaign } from '../types/operations';
import type { CampaignMetricRow } from '../types/metrics';
import { scopeCampaignsToAdvertiserFilter } from '../utils/campaignAdvertiser';
import { configuredKpiMode, guessKpiMode } from '../utils/kpiMode';
import { CampaignAiChat, type AiChatTarget } from './CampaignAiChat';
import '../styles/campaigns.css';

/**
 * AI 광고 관리 > AI 예약 비서(2026-12-30, 유료).
 * 캠페인 관리 아래에 있던 AI 예약 채팅을 따로 쓰는 화면입니다. "금요일 6시에 끄고 일요일 12시에 켜줘"처럼 쓰면
 * 확인 카드가 뜨고, "예약하기"를 눌러야 예약 작업(automation_rules)으로 저장됩니다. 실제 실행은 서버 스케줄러가 합니다.
 * 위에는 지금 광고주 범위의 캠페인 예약 목록을 보여주고 중지·재개·삭제를 할 수 있습니다.
 * 잠금(유료 플랜)은 메뉴·주소 단계(AppLayout)와 서버(402)가 함께 막습니다.
 */
export function AiSchedulerPage() {
  const { range } = useMetricsQuery();
  const { filterValue } = useAdvertiserFilter();
  const [advertisers] = useAdvertisers();
  const advScope = useAutomationAdvertiserScope();
  const advertiserNameById = useMemo(() => { const m = new Map<string, string>(); for (const a of advertisers) m.set(String(a.id), a.name); return m; }, [advertisers]);

  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(true);
  const [rulesError, setRulesError] = useState('');
  const reloadRules = () => {
    setRulesError('');
    automationApi.rules.list('campaign')
      .then(setRules)
      .catch(e => { setRules([]); setRulesError(e instanceof Error ? e.message : '예약 목록을 불러오지 못했습니다.'); })
      .finally(() => setRulesLoading(false));
  };
  useEffect(reloadRules, []);
  const scopedRules = useMemo(() => rules.filter(advScope.rule).sort((a, b) => (nextRunAt(a)?.getTime() ?? Infinity) - (nextRunAt(b)?.getTime() ?? Infinity)), [rules, advScope]);

  // 채팅이 찾을 캠페인: 꺼진 캠페인도 켤 수 있어야 하므로 전체 목록을 쓰고, 5분간 다시 쓰지 않습니다.
  const cache = useRef<{ at: number; rows: Campaign[] } | null>(null);
  const [perf, setPerf] = useState<CampaignMetricRow[]>([]);
  useEffect(() => {
    let alive = true;
    apiFetch<{ rows: CampaignMetricRow[] }>(`/metrics/campaigns?${metricQuery(range)}`).then(r => { if (alive) setPerf(r.rows || []); }).catch(() => { if (alive) setPerf([]); });
    return () => { alive = false; };
  }, [range.from, range.to]);
  const getCampaigns = async (): Promise<AiChatTarget[]> => {
    let list: Campaign[];
    if (cache.current && Date.now() - cache.current.at < 5 * 60_000) list = cache.current.rows;
    else { list = (await apiFetch<Campaign[]>('/campaigns?status=all')) || []; cache.current = { at: Date.now(), rows: list }; }
    const scoped = scopeCampaignsToAdvertiserFilter(list, id => advertiserNameById.get(id), filterValue);
    const byId = new Map<string, { spend: number; clicks: number; impressions: number; dbCount: number; purchases: number; revenue: number }>();
    const advRevenue = new Map<string, number>();
    for (const p of perf) {
      const key = `${p.channel}|${p.campaignId}`;
      const cur = byId.get(key) || { spend: 0, clicks: 0, impressions: 0, dbCount: 0, purchases: 0, revenue: 0 };
      cur.spend += p.spend; cur.clicks += p.clicks; cur.impressions += p.impressions; cur.dbCount += p.dbCount; cur.purchases += p.purchases || 0; cur.revenue += p.revenue || 0;
      byId.set(key, cur);
      advRevenue.set(String(p.advertiserId), (advRevenue.get(String(p.advertiserId)) || 0) + (p.revenue || 0));
    }
    return scoped.map(c => {
      const name = advertiserNameById.get(String(c.advertiserId)) || '';
      const mode = configuredKpiMode(name)?.mode || guessKpiMode(advRevenue.get(String(c.advertiserId)) || 0);
      return { id: c.id, name: c.name, platform: c.platform, advertiserId: c.advertiserId, status: c.status, targetType: 'campaign' as const, kpiMode: mode, metrics: byId.get(`${c.platform}|${c.id}`) };
    });
  };

  const toggleRule = async (rule: AutomationRule) => {
    try { await automationApi.rules.update(rule.id, { enabled: !rule.enabled }); reloadRules(); }
    catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };
  const removeRule = async (rule: AutomationRule) => {
    if (!confirm(`'${rule.name}' 예약을 삭제할까요?`)) return;
    try { await automationApi.rules.remove(rule.id); reloadRules(); }
    catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };
  const actionText = (rule: AutomationRule) => rule.config?.action === 'on' ? '켜기' : rule.config?.action === 'off' ? '끄기' : rule.config?.action === 'budget' ? '예산 변경' : '-';
  const when = (rule: AutomationRule) => { const d = nextRunAt(rule); return d ? d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '-'; };

  return <div>
    <PageHeader title="AI 예약 비서" description="캠페인·세트·소재의 켜기·끄기를 말로 예약해요. 아래 채팅에 '금요일 6시에 끄고 일요일 12시에 켜줘'처럼 쓰면 확인 카드가 뜨고, 예약하기를 눌러야 저장돼요." />
    <MetricsDateBar />
    <div className="card compact-card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      <AdvertiserScopeBadge scope={advScope} />
      <span className="footnote" style={{ margin: 0 }}>세트·소재 단위 예약은 <Link to="/campaigns">캠페인 관리</Link>에서 캠페인을 눌러 들어간 화면의 채팅에서도 할 수 있어요.</span>
    </div>
    <section className="card" style={{ padding: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px 6px' }}><CalendarClock size={16} /><b>예약된 작업</b><span className="cm-muted">{scopedRules.length}건</span></div>
      <div className="table-scroll"><table className="data-table cm-table">
        <thead><tr><th>예약 이름</th><th>대상</th><th>하는 일</th><th>일정</th><th>다음 실행</th><th>상태</th><th>작업</th></tr></thead>
        <tbody>
          {rulesLoading && <tr><td colSpan={7} className="cm-empty">예약 목록 불러오는 중...</td></tr>}
          {!rulesLoading && rulesError && <tr><td colSpan={7} className="cm-empty" style={{ color: '#b91c1c' }}>{rulesError}</td></tr>}
          {!rulesLoading && !rulesError && scopedRules.length === 0 && <tr><td colSpan={7} className="cm-empty">예약된 작업이 없어요. 아래 채팅으로 첫 예약을 만들어 보세요.</td></tr>}
          {!rulesLoading && !rulesError && scopedRules.map(rule => <tr key={rule.id}>
            <td><b>{rule.name}</b>{rule.advertiser_id && <><br /><small className="cm-muted">{advertiserNameById.get(String(rule.advertiser_id)) || ''}</small></>}</td>
            <td>{rule.config?.channel && <ChannelTag channel={String(rule.config.channel)} />} {rule.config?.targetName || rule.config?.targetId || '-'}</td>
            <td>{actionText(rule)}</td>
            <td>{ruleScheduleSummary(rule)}</td>
            <td>{when(rule)}</td>
            <td>{rule.enabled ? '사용 중' : '중지됨'}</td>
            <td><div className="row-actions"><button type="button" className="btn secondary sm" onClick={() => toggleRule(rule)}>{rule.enabled ? '중지' : '재개'}</button><button type="button" className="icon-btn danger" aria-label="예약 삭제" onClick={() => removeRule(rule)}>×</button></div></td>
          </tr>)}
        </tbody>
      </table></div>
    </section>
    <div style={{ height: 72 }} aria-hidden />
    <CampaignAiChat getCampaigns={getCampaigns} period={range} onToggled={() => { cache.current = null; }} advertiserNameOf={id => advertiserNameById.get(String(id)) || ''} rules={scopedRules} onChanged={reloadRules} />
  </div>;
}
