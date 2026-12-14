import { apiFetch } from '../hooks/useApi';

export type SubscriptionFeature = 'blog' | 'video-script' | 'document' | 'ad-creation' | 'ai-generation';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'paused' | 'cancelled';

export type FeatureEntitlements = {
  blogEnabled: boolean;
  blogPostsPerMonth?: number | null;
  videoScriptsPerMonth?: number | null;
  documentsPerMonth?: number | null;
  adCreationsPerMonth?: number | null;
  aiCreditsPerMonth?: number | null;
  blogIntegrations?: number | null;
  /** 광고주 계정 좌측 메뉴에 보여줄 메뉴 key 목록(관리자가 계약·구독 화면에서 고름). 없으면 구독 등급 기본 메뉴. */
  menuKeys?: string[] | null;
  /** 광고 운영 > AI 추천·조치와 자동화 규칙 사용(유료). 광고주 계정은 true일 때만 쓸 수 있고, 내부 직원은 항상 씁니다. */
  automationEnabled?: boolean;
};

export type AdvertiserSubscriptionRow = {
  id: string;
  advertiser_id: string;
  plan_id: string | null;
  plan_name: string;
  status: SubscriptionStatus;
  entitlements: FeatureEntitlements;
  started_at: string;
  renews_at: string | null;
  note: string | null;
};

export type PlanEntitlement = { featureKey: string; enabled: boolean; limit?: number };
export type SubscriptionPlanRow = {
  id: string;
  name: string;
  description: string | null;
  monthly_price: number | null;
  vat_included: boolean;
  status: 'draft' | 'active' | 'archived';
  entitlements: PlanEntitlement[];
  created_at: string;
};

export type UsageEventRow = {
  id: string;
  advertiser_id: string;
  feature: string;
  action: string;
  quantity: number;
  source_id: string | null;
  provider: string | null;
  provider_cost: number | null;
  ai_cost: number | null;
  created_at: string;
};

export type FeatureCheckResult = {
  allowed: boolean;
  subscription: AdvertiserSubscriptionRow;
  limit?: number;
  used: number;
  remaining?: number;
  reason: string;
};

/** 광고주 계정에게 보여주는 판매중 상품(서버 publicPlan) */
export type PublicPlan = {
  id: string;
  name: string;
  description: string | null;
  monthlyPrice: number | null;
  vatIncluded: boolean;
  features: { key: string; label: string; limit: number | null }[];
};

export type SubscriptionRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
/** 광고주 구독 신청(결제 미연동: 광고주가 신청 → 직원이 계약·구독에서 승인) */
export type SubscriptionRequest = {
  id: string;
  advertiserId: string;
  planId: string | null;
  planName: string;
  monthlyPrice: number | null;
  status: SubscriptionRequestStatus;
  note: string | null;
  requestedByName: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string | null;
};

export const SUBSCRIPTION_STATUS_LABEL: Record<SubscriptionStatus, string> = {
  trial: '체험', active: '이용 중', past_due: '결제 지연', paused: '일시 중지', cancelled: '해지',
};
export const SUBSCRIPTION_REQUEST_STATUS_LABEL: Record<SubscriptionRequestStatus, string> = {
  pending: '승인 대기', approved: '승인됨', rejected: '거절됨', cancelled: '취소됨',
};
/** 다른 화면(좌측 메뉴 알림 숫자 등)에 신청 처리 결과를 알립니다. */
export const SUBSCRIPTION_REQUESTS_CHANGED = 'howtom:subscription-requests-changed';
const notifyRequestsChanged = <T,>(value: T): T => { window.dispatchEvent(new Event(SUBSCRIPTION_REQUESTS_CHANGED)); return value; };

export const subscriptionApi = {
  // 광고주별 구독 (없으면 서버가 '미설정' 기본값으로 자동 생성)
  getSubscription: (advertiserId: string) => apiFetch<AdvertiserSubscriptionRow>(`/advertisers/${encodeURIComponent(advertiserId)}/subscription`),
  patchSubscription: (advertiserId: string, patch: Partial<{ status: SubscriptionStatus; note: string; renewsAt: string; entitlements: Partial<FeatureEntitlements> }>) =>
    apiFetch<AdvertiserSubscriptionRow>(`/advertisers/${encodeURIComponent(advertiserId)}/subscription`, { method: 'PATCH', body: JSON.stringify(patch) }),
  applyPlan: (advertiserId: string, planId: string) =>
    apiFetch<AdvertiserSubscriptionRow>(`/advertisers/${encodeURIComponent(advertiserId)}/subscription`, { method: 'PATCH', body: JSON.stringify({ planId }) }),
  listAllSubscriptions: () => apiFetch<{ items: AdvertiserSubscriptionRow[] }>('/subscriptions').then(r => r.items),

  // 구독 상품(관리자가 설계하는 템플릿)
  listPlans: () => apiFetch<{ items: SubscriptionPlanRow[] }>('/subscription-plans').then(r => r.items),
  createPlan: (input: { name: string; description?: string; monthlyPrice?: number; entitlements?: PlanEntitlement[]; status?: string }) =>
    apiFetch<SubscriptionPlanRow>('/subscription-plans', { method: 'POST', body: JSON.stringify(input) }),
  patchPlan: (id: string, patch: Partial<{ name: string; description: string; monthlyPrice: number; status: string; entitlements: PlanEntitlement[] }>) =>
    apiFetch<SubscriptionPlanRow>(`/subscription-plans/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deletePlan: (id: string) => apiFetch<{ ok: true }>(`/subscription-plans/${id}`, { method: 'DELETE' }),

  // 광고주 구독 신청
  listAvailablePlans: () => apiFetch<{ items: PublicPlan[] }>('/subscription-plans/available').then(r => r.items),
  listRequests: (advertiserId: string) =>
    apiFetch<{ items: SubscriptionRequest[] }>(`/advertisers/${encodeURIComponent(advertiserId)}/subscription-requests`).then(r => r.items),
  createRequest: (advertiserId: string, input: { planId: string; note?: string }) =>
    apiFetch<SubscriptionRequest>(`/advertisers/${encodeURIComponent(advertiserId)}/subscription-requests`, { method: 'POST', body: JSON.stringify(input) }).then(notifyRequestsChanged),
  cancelRequest: (id: string) => apiFetch<SubscriptionRequest>(`/subscription-requests/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: '{}' }).then(notifyRequestsChanged),
  /** 직원용: 대기 중인 신청 전체(담당 광고주 범위) */
  listPendingRequests: () => apiFetch<{ items: SubscriptionRequest[] }>('/subscription-requests').then(r => r.items),
  decideRequest: (id: string, action: 'approve' | 'reject', note?: string) =>
    apiFetch<{ request: SubscriptionRequest; subscription: AdvertiserSubscriptionRow | null }>(`/subscription-requests/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: JSON.stringify({ note: note || '' }) }).then(notifyRequestsChanged),

  // 사용량 - 한도 체크(허용 여부만 확인, 기록 안 함)와 실제 기록은 별개입니다.
  checkFeature: (advertiserId: string, feature: SubscriptionFeature) =>
    apiFetch<FeatureCheckResult>(`/usage-events/check?advertiserId=${encodeURIComponent(advertiserId)}&feature=${encodeURIComponent(feature)}`),
  listUsage: (params?: { advertiserId?: string; feature?: string }) => {
    const q = new URLSearchParams();
    if (params?.advertiserId) q.set('advertiserId', params.advertiserId);
    if (params?.feature) q.set('feature', params.feature);
    return apiFetch<{ items: UsageEventRow[] }>(`/usage-events?${q.toString()}`).then(r => r.items);
  },
  /** recordUsageOnce와 동일 - sourceId가 이미 기록되어 있으면 서버가 중복 집계 없이 기존 값을 돌려줍니다. */
  recordUsage: (input: { advertiserId: string; feature: SubscriptionFeature; action: string; quantity?: number; sourceId?: string; provider?: string; providerCost?: number; aiCost?: number }) =>
    apiFetch<UsageEventRow>('/usage-events', { method: 'POST', body: JSON.stringify(input) }),
};
