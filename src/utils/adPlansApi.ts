import { useEffect, useState } from 'react';
import { apiFetch } from '../hooks/useApi';

/** 직원에게 오는 기획안. 광고주 계정에는 제목·본문·공개 시각만 옵니다(lib/adPlans.mjs). */
export type AdPlanMeta = {
  id: string; advertiserId: string; advertiserName: string; title: string; publishedAt: string | null;
  revision?: number; updatedAt?: string; updatedBy?: string | null; publishedBy?: string | null;
  /** 공개한 뒤 고쳐서, 광고주가 보는 내용과 지금 내용이 다름 */
  hasUnpublishedChanges?: boolean;
  aiStatus?: 'running' | 'done' | 'failed' | null; aiError?: string | null; aiRequest?: string | null;
};
export type AdPlan = AdPlanMeta & { content: string; internalNote?: string; /** AI가 고치기 전 내용이 남아 있음 */ canRestore?: boolean; /** 로그인 없이 보는 공유 주소(/plan/…). 링크가 없으면 null */ sharePath?: string | null };
export type AdPlanInput = { title: string; content: string; internalNote: string };

const one = (r: { plan: AdPlan }) => r.plan;
export const adPlansApi = {
  list: (advertiserId: string) => apiFetch<{ plans: AdPlanMeta[]; /** 회사 AI 키가 있어 화면에서 AI에게 요청할 수 있음(직원에게만 옴) */ aiAvailable?: boolean }>(`/ad-plans?advertiserId=${encodeURIComponent(advertiserId)}`),
  get: (id: string) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}`).then(one),
  create: (advertiserId: string, input: AdPlanInput) => apiFetch<{ plan: AdPlan }>('/ad-plans', { method: 'POST', body: JSON.stringify({ advertiserId, ...input }) }).then(one),
  save: (id: string, revision: number, input: AdPlanInput) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}`, { method: 'PUT', body: JSON.stringify({ revision, ...input }) }).then(one),
  /** AI에게 새 기획안을 요청합니다. 바로 '만드는 중' 기획안이 오고, 내용은 몇 분 안에 채워집니다. */
  request: (advertiserId: string, request: string) => apiFetch<{ plan: AdPlan }>('/ad-plans', { method: 'POST', body: JSON.stringify({ advertiserId, request }) }).then(one),
  requestChange: (id: string, revision: number, request: string) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}/ai`, { method: 'POST', body: JSON.stringify({ revision, request }) }).then(one),
  restore: (id: string, revision: number) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}/restore`, { method: 'POST', body: JSON.stringify({ revision }) }).then(one),
  publish: (id: string, revision: number) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}/publish`, { method: 'POST', body: JSON.stringify({ revision }) }).then(one),
  share: (id: string) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}/share`, { method: 'POST' }).then(one),
  unshare: (id: string) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}/share`, { method: 'DELETE' }).then(one),
  unpublish: (id: string) => apiFetch<{ plan: AdPlan }>(`/ad-plans/${id}/publish`, { method: 'DELETE' }).then(one),
  remove: (id: string) => apiFetch<{ ok: true }>(`/ad-plans/${id}`, { method: 'DELETE' }),
};

/** 광고주 계정: 공개된 기획안이 하나라도 있는지. 직원이 공개한 뒤 광고주가 창으로 돌아오면 다시 확인합니다. */
export function useHasPublishedAdPlan(advertiserId: string): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!advertiserId) { setHas(false); return; }
    let alive = true;
    const load = () => adPlansApi.list(advertiserId).then(({ plans }) => { if (alive) setHas(plans.length > 0); }).catch(() => { if (alive) setHas(false); });
    void load();
    window.addEventListener('focus', load);
    return () => { alive = false; window.removeEventListener('focus', load); };
  }, [advertiserId]);
  return has;
}

/** 광고주 메뉴 key에 '운영 기획안'을 넣거나 뺍니다. 공개한 기획안이 없으면 빈 메뉴를 보이지 않게 합니다. */
export const withAdPlansKey = (keys: string[], published: boolean) => [...keys.filter(key => key !== 'ad-plans'), ...(published ? ['ad-plans'] : [])];

export const planTime = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
