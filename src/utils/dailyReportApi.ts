import { apiFetch } from '../hooks/useApi';
import type { DailyReportBreakdown } from './dailyReportTemplate';
import type { DailyReportRange, DailyReportRow, DailyReportSettings, DailyReportStore, DailyReportWarning } from './dailyReportText';

export type DailyReportData = {
  advertiser: { id: string; name: string };
  today: string;
  range: DailyReportRange;
  basis: 'media' | 'store';
  rows: DailyReportRow[];
  store: DailyReportStore;
  channels: string[];
  warnings: DailyReportWarning[];
  settings: DailyReportSettings | null;
  /** 오늘 이미 보고한 문구 */
  message: { message: string; from: string; to: string; completedBy: string | null; completedAt: string } | null;
};

const post = (body: unknown, method = 'POST') => ({ method, body: JSON.stringify(body) });

export const dailyReportApi = {
  data: (advertiserId: string, from: string, to: string) =>
    apiFetch<DailyReportData>(`/daily-reports/data?advertiserId=${encodeURIComponent(advertiserId)}&from=${from}&to=${to}`),
  breakdown: (advertiserId: string, from: string, to: string, level: string, cumulativeFrom: string) =>
    apiFetch<DailyReportBreakdown>(`/daily-reports/breakdown?${new URLSearchParams({ advertiserId, from, to, level, cumulativeFrom })}`),
  saveSettings: (advertiserId: string, settings: DailyReportSettings) =>
    apiFetch<{ settings: DailyReportSettings }>('/daily-reports/settings', post({ advertiserId, settings }, 'PUT')),
  complete: (advertiserId: string, from: string, to: string, message: string) =>
    apiFetch<{ ok: boolean; date: string }>('/daily-reports/complete', post({ advertiserId, from, to, message })),
  cancel: (advertiserId: string) => apiFetch<{ ok: boolean }>('/daily-reports/cancel', post({ advertiserId })),
};
