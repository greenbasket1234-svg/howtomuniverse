import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

/** 광고 운영 > 부정클릭차단 (서버 lib/clickGuard.mjs와 같은 모양) */
export type ClickGuardSettings = {
  enabled: boolean;
  autoBlock: boolean;
  blockNaver: boolean;
  blockGoogle: boolean;
  thresholdClicks: number;
  windowHours: number;
  blockDays: number;
  retentionDays: number;
  whitelistIps: string[];
};

export type ClickGuardSuspect = {
  ip: string;
  clicks: number;
  devices: number;
  mobile: boolean;
  media: string[];
  last_at: string;
  keyword: string | null;
  blocked: boolean;
  overThreshold: boolean;
};

export type ClickGuardBlockStatus = 'blocked' | 'partial' | 'failed' | 'skipped' | 'released' | null;
export type ClickGuardBlock = {
  id: string;
  ip: string;
  reason: string | null;
  click_count: number;
  source: 'auto' | 'manual';
  status: 'active' | 'failed' | 'released';
  naver_status: ClickGuardBlockStatus;
  google_status: ClickGuardBlockStatus;
  last_error: string | null;
  expires_at: string | null;
  created_at: string;
  released_at: string | null;
};

export type ClickGuardRunResult = { checkedAt: string; suspicious: number; blocked: number; failed: number; errors: string[] };

export type ClickGuardOverview = {
  siteKey: string;
  settings: ClickGuardSettings;
  lastRunAt: string | null;
  lastRunResult: ClickGuardRunResult | null;
  subscribed: boolean;
  connections: { naver: boolean; google: boolean };
  daily: { day: string; media: string; clicks: number; ips: number }[];
  suspects: ClickGuardSuspect[];
  blocks: ClickGuardBlock[];
  canManage: boolean;
};

const q = (advertiserId: string) => `advertiserId=${encodeURIComponent(advertiserId)}`;

export const clickGuardApi = {
  overview: (advertiserId: string) => apiFetch<ClickGuardOverview>(`/click-guard?${q(advertiserId)}`),
  saveSettings: (advertiserId: string, settings: Partial<ClickGuardSettings>) =>
    apiFetch<{ settings: ClickGuardSettings }>('/click-guard/settings', { method: 'PUT', body: JSON.stringify({ advertiserId, settings }) }),
  runNow: (advertiserId: string) => apiFetch<{ result: ClickGuardRunResult }>('/click-guard/run', { method: 'POST', body: JSON.stringify({ advertiserId }) }),
  block: (advertiserId: string, ip: string) =>
    apiFetch<{ summary: { blocked: number; failed: number; errors: string[] } }>('/click-guard/blocks', { method: 'POST', body: JSON.stringify({ advertiserId, ip }) }),
  release: (advertiserId: string, blockId: string) =>
    apiFetch<{ errors: string[] }>(`/click-guard/blocks/${blockId}/release`, { method: 'POST', body: JSON.stringify({ advertiserId }) }),
};

export function isClickGuardPlanError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: string }).code === 'clickguard_plan_required');
}

/** 화면에 보여줄 설치 코드. 유니버스 API 주소에서 스크립트를 받습니다(스크립트는 같은 서버의 /api/cg/c로 보냄). */
export function clickGuardSnippet(siteKey: string, origin = typeof window !== 'undefined' ? window.location.origin : 'https://example.com') {
  const base = new URL(API_BASE.replace(/\/+$/, ''), origin).toString().replace(/\/+$/, '');
  return `<script async src="${base}/cg/t.js?k=${siteKey}"></script>`;
}
