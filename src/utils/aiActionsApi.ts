import { apiFetch } from '../hooks/useApi';

/** 광고 운영 > AI 추천·조치 (서버 lib/aiActions.mjs와 같은 모양) */
export type AiSignalCode = 'no_conversion' | 'low_roas' | 'high_cpa' | 'low_ctr' | 'cpc_rise' | 'fatigue';
export type AiUnit = 'campaign' | 'adset' | 'creative';

export type AiThresholds = {
  days: number;
  minImpressions: number;
  lowCtrRatio: number;
  cpcRisePct: number;
  minClicks: number;
  fatigueScore: number;
  noConversionSpend: number;
  lowRoasPct: number;
  lowRoasSpend: number;
  highCpaRatio: number;
};

export const DEFAULT_AI_THRESHOLDS: AiThresholds = {
  days: 7, minImpressions: 1000, lowCtrRatio: 0.5, cpcRisePct: 30, minClicks: 20,
  fatigueScore: 85, noConversionSpend: 50000, lowRoasPct: 100, lowRoasSpend: 100000, highCpaRatio: 2,
};

export const SIGNAL_LABEL: Record<AiSignalCode, string> = {
  no_conversion: '전환 0', low_roas: '낮은 ROAS', high_cpa: '높은 CPA', low_ctr: '낮은 CTR', cpc_rise: 'CPC 상승', fatigue: '소재 피로',
};
export const SIGNAL_HELP: Record<AiSignalCode, string> = {
  no_conversion: '정한 금액 이상 썼는데 전환이 없음',
  low_roas: '매출을 추적하는 대상의 ROAS가 기준 미만',
  high_cpa: 'CPA가 같은 광고주·매체 평균의 몇 배 이상',
  low_ctr: 'CTR이 같은 광고주·매체 평균보다 크게 낮음',
  cpc_rise: 'CPC가 직전 같은 기간보다 크게 오름',
  fatigue: '소재 피로도 점수(CPM·CTR·CPC 변화)가 높음',
};
export const UNIT_LABEL: Record<AiUnit, string> = { campaign: '캠페인', adset: '세트', creative: '소재' };

export type AiRecommendation = {
  key: string;
  unit: AiUnit;
  advertiserId: string;
  advertiserName: string;
  channel: string;
  id: string;
  name: string;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  thumbnailUrl: string | null;
  mediaType: string | null;
  status: 'on' | 'off' | 'unknown';
  canToggle: boolean;
  metrics: {
    spend: number; impressions: number; clicks: number; conv: number; revenue: number;
    ctr: number | null; cpc: number | null; roas: number | null; cpa: number | null; dailySpend: number;
    cpcChange: number | null; fatigue: number | null;
  };
  signals: { code: AiSignalCode; label: string; detail: string }[];
  score: number;
  severity: 'high' | 'medium';
};

export type AiRecommendationResponse = {
  items: AiRecommendation[];
  total: number;
  period: { from: string; to: string; compareFrom: string; compareTo: string };
  thresholds: AiThresholds;
};

export type PerformanceRuleConfig = {
  units: AiUnit[];
  signals: AiSignalCode[];
  minSignals: number;
  action: 'notify' | 'off';
  time: string;
  maxOffPerRun: number;
  thresholds: AiThresholds;
};

export type PerformanceRule = {
  id: string;
  name: string;
  advertiser_id: string | null;
  enabled: boolean;
  last_run_at: string | null;
  config: PerformanceRuleConfig;
  created_at: string;
};

export type AiActionRun = {
  id: string;
  rule_id: string | null;
  rule_type: string;
  rule_name: string | null;
  advertiser_id: string | null;
  trigger: string;
  status: 'running' | 'success' | 'failed';
  result: Record<string, unknown> | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

/** 네이버 비즈머니 감시 (서버 lib/naverBizmoney.mjs) - 처리 기록의 rule_type */
export const NAVER_BIZMONEY_RUN_TYPE = 'naver_bizmoney';

export type NaverBizmoneyStatus = {
  advertiser_id: string;
  advertiser_name: string;
  account_id: string;
  balance: number | string | null;
  budget_lock: boolean;
  exhausted: boolean;
  exhausted_since: string | null;
  checked_at: string;
  last_error: string | null;
};

export type AiOffItem = Pick<AiRecommendation, 'unit' | 'id' | 'channel' | 'advertiserId' | 'name' | 'campaignName' | 'signals' | 'metrics'>;

export const aiActionsApi = {
  recommendations: (input: { advertiserId?: string; thresholds?: Partial<AiThresholds> }) =>
    apiFetch<AiRecommendationResponse>('/ai-actions/recommendations', { method: 'POST', body: JSON.stringify(input) }),
  turnOff: (items: AiOffItem[]) =>
    apiFetch<{ results: { id: string; unit?: AiUnit; ok: boolean; error?: string }[]; okCount: number }>('/ai-actions/off', { method: 'POST', body: JSON.stringify({ items }) }),
  history: () => apiFetch<{ items: AiActionRun[] }>('/ai-actions/history').then(r => r.items),
  naverBizmoney: () => apiFetch<{ items: NaverBizmoneyStatus[] }>('/ai-actions/naver-bizmoney').then(r => r.items),
  checkNaverBizmoney: () =>
    apiFetch<{ checked: number; exhausted: number; recorded: number; failed: number; skipped?: string }>('/ai-actions/naver-bizmoney/check', { method: 'POST' }),
  listRules: () => apiFetch<{ items: PerformanceRule[] }>('/automation/rules?type=performance').then(r => r.items),
  createRule: (input: { name: string; advertiserId: string | null; config: PerformanceRuleConfig; enabled?: boolean }) =>
    apiFetch<PerformanceRule>('/automation/rules', { method: 'POST', body: JSON.stringify({ type: 'performance', ...input }) }),
  updateRule: (id: string, patch: Partial<{ name: string; config: PerformanceRuleConfig; enabled: boolean }>) =>
    apiFetch<PerformanceRule>(`/automation/rules/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteRule: (id: string) => apiFetch<{ ok: true }>(`/automation/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  runRule: (id: string) => apiFetch<{ runId: string; status: string; result: unknown }>(`/automation/rules/${encodeURIComponent(id)}/run`, { method: 'POST' }),
};

/** 402(유료 플랜 필요) 오류인지 */
export function isPlanRequiredError(error: unknown): boolean {
  const e = error as { status?: number; code?: string } | null;
  return Boolean(e && (e.status === 402 || e.code === 'automation_plan_required'));
}
