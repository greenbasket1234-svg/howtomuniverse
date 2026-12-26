import { apiFetch } from '../hooks/useApi';

/** 회사 업무 > 통합 대시보드 (서버 lib/hub/dashboard) */
export type CardState = 'ok' | 'partial' | 'not_connected' | 'stale' | 'error';
export type DashCard = {
  key: string; label: string; unit: string | null; value: number | null; unitLabel: string; compare: number | null; state: CardState;
  source: string | null; asOf?: string | null; note: string; link: string | null; secondary?: { label: string; value: number } | null;
};
export type DashSource = { key: string; name: string; unit: string | null; state: string; note: string; at: string; error: string };
export type PeopleRow = { key: string; name: string; ambiguous?: boolean; counts: Record<string, number>; sales?: number | null };
export type DashboardData = {
  range: { kind: string; from: string; to: string; label: string; days: number; prev: { from: string; to: string } };
  generatedAt: string; canSeeMoney: boolean;
  sections: {
    money?: Array<{ entity: string; name: string; cards: DashCard[] }>;
    customers: DashCard[];
    units: Array<{ unit: string; name: string; link: string; cards: DashCard[] }>;
    people: { state: string; note?: string; columns?: Array<{ key: string; label: string }>; rows: PeopleRow[]; salesVisible?: boolean };
  };
  sources: DashSource[];
  trend?: { days: string[]; series: Record<string, Array<number | null>> } | null;
  lastSnapshot?: SnapshotRun | null;
};
export type SnapshotRun = { id: string; trigger: 'auto' | 'manual'; actor: string; startedAt: string; finishedAt: string | null; ok: boolean | null; date: string; error: string; counts: { day: number; month: number } };
export type RangeKind = 'today' | 'week' | 'month' | 'last_month' | 'custom';

export const dashboardApi = {
  get: (range: RangeKind, from = '', to = '', refresh = false) => {
    const q = new URLSearchParams({ range });
    if (range === 'custom') { q.set('from', from); q.set('to', to); }
    if (refresh) q.set('refresh', '1');
    return apiFetch<DashboardData>(`/hub/dashboard?${q.toString()}`);
  },
  runs: () => apiFetch<{ items: SnapshotRun[] }>('/hub/dashboard/runs'),
  snapshot: (date: string) => apiFetch<{ ok: boolean; skipped?: boolean; error?: string; result?: { day: number; month: number } }>('/hub/dashboard/snapshot', { method: 'POST', body: JSON.stringify({ date }) }),
};
