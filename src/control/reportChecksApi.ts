import { apiFetch } from '../hooks/useApi';

/** 업무 > 보고 체크: 날짜 × 광고주 일일 보고 체크표 */
export type ReportCheckSource = 'manual' | 'sheet' | 'kakao' | 'report';
export const REPORT_CHECK_SOURCE_LABEL: Record<ReportCheckSource, string> = { manual: '직접 체크', sheet: '시트 보고', kakao: '카톡 보고', report: '보고서 확정' };

export type ReportCheckDate = { date: string; weekday: number; weekdayLabel: string; weekend: boolean };
export type ReportCheckColumn = { id: string; name: string; included: boolean };
export type ReportCheck = { advertiserId: string; date: string; source: ReportCheckSource; checkedBy: string; checkedAt: string | null };
export type ReportCheckView = {
  month: string;
  today: string;
  dates: ReportCheckDate[];
  columns: ReportCheckColumn[];
  allAdvertisers: ReportCheckColumn[];
  checks: ReportCheck[];
  memos: Record<string, string>;
  todaySummary: { done: number; total: number };
  canChooseAdvertisers: boolean;
};

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const reportChecksApi = {
  get: (month: string) => apiFetch<ReportCheckView>(`/report-checks?month=${encodeURIComponent(month)}`),
  setCell: (advertiserId: string, date: string, checked: boolean) =>
    apiFetch<{ ok: boolean }>('/report-checks/cell', { method: 'PUT', ...json({ advertiserId, date, checked }) }),
  setMemo: (date: string, memo: string) => apiFetch<{ ok: boolean; memo: string }>('/report-checks/memo', { method: 'PUT', ...json({ date, memo }) }),
  setAdvertisers: (ids: string[]) => apiFetch<{ ok: boolean; count: number }>('/report-checks/advertisers', { method: 'PUT', ...json({ ids }) }),
};

export function checkKey(advertiserId: string, date: string) {
  return `${advertiserId}|${date}`;
}

export function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * 표에 보일 날짜: 오늘 이후는 숨기고, 최신 날짜가 위로 옵니다.
 * 주말은 showWeekends가 꺼져 있으면 숨기되, 그날 체크나 비고가 있으면 보입니다.
 */
export function visibleDates(view: Pick<ReportCheckView, 'dates' | 'today' | 'checks' | 'memos'>, showWeekends: boolean) {
  const used = new Set(view.checks.map(c => c.date));
  return view.dates
    .filter(d => d.date <= view.today)
    .filter(d => showWeekends || !d.weekend || used.has(d.date) || Boolean(view.memos[d.date]))
    .slice()
    .reverse();
}
