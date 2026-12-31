import { apiFetch } from '../hooks/useApi';
import { METRIC_LABELS, formatCell, resolveRangeTotal } from '../features/reports/reportCore';
import type { CellFormat, MetricKey, ReportRow, ReportType } from '../features/reports/reportCore';

/** 직원이 확정해 서버에 남긴 표의 한 줄. values는 그 달 1일부터 말일까지이고, 기간 밖·계산 불가는 null입니다. */
export type ConfirmedReportRow = {
  id: string; label: string; platform: string | null; metric: string; format: CellFormat;
  values: (number | null)[]; total: number | null; emphasis: boolean;
  /** 직접 추가한 항목이나 사용자 수식 지표(지표별 묶음에 넣지 않고 맨 아래 '추가 항목'에 모읍니다) */
  extra: boolean;
};
export type ConfirmedReportMeta = {
  id: string; advertiserId: string; advertiserName: string; month: string; reportType: ReportType;
  periodType: 'daily' | 'weekly' | 'monthly'; periodStart: string; periodEnd: string; currency: 'KRW' | 'USD';
  confirmedAt: string; confirmedBy?: string | null;
};
export type ConfirmedReport = ConfirmedReportMeta & { rows: ConfirmedReportRow[] };
export type ConfirmedReportDraft = Pick<ConfirmedReportMeta, 'advertiserId' | 'advertiserName' | 'month' | 'reportType' | 'periodType' | 'currency'>
  & { fromDay: number; toDay: number; rows: ConfirmedReportRow[] };

export const confirmedReportsApi = {
  list: (advertiserId: string) => apiFetch<{ reports: ConfirmedReportMeta[] }>(`/confirmed-reports?advertiserId=${encodeURIComponent(advertiserId)}`).then(r => r.reports),
  get: (id: string) => apiFetch<{ report: ConfirmedReport }>(`/confirmed-reports/${id}`).then(r => r.report),
  confirm: (draft: ConfirmedReportDraft) => apiFetch<{ id: string; reportChecked: boolean }>('/confirmed-reports', { method: 'POST', body: JSON.stringify(draft) }),
  cancel: (id: string) => apiFetch<{ ok: true }>(`/confirmed-reports/${id}`, { method: 'DELETE' }),
};

const dayCount = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const finite = (n: number | null | undefined): number | null => (typeof n === 'number' && Number.isFinite(n) ? n : null);
const hasValue = (row: ConfirmedReportRow) => Boolean(row.total) || row.values.some(Boolean);

/**
 * 지금 표를 확정본으로 옮깁니다. 진행 중인 달은 값이 들어 있는 마지막 날까지만 담아, 아직 오지 않은 날이 0으로 보이지 않게 합니다.
 * TOTAL은 화면과 같은 계산(비율은 분자·분모 합으로 다시 계산)을 씁니다.
 */
export function snapshotReportRows(rows: ReportRow[], month: string, visibleDayIndexes?: number[]) {
  const all = visibleDayIndexes?.length ? visibleDayIndexes : Array.from({ length: dayCount(month) }, (_, i) => i);
  const last = visibleDayIndexes?.length === 1 ? all[0] : all.reduce((max, i) => (rows.some(row => row.values[i]) ? i : max), all[0]);
  const from = all[0];
  return {
    fromDay: from + 1,
    toDay: last + 1,
    rows: rows.map((row): ConfirmedReportRow => ({
      id: row.id, label: row.label, platform: row.platform ?? null, metric: row.metric, format: row.format,
      values: row.values.map(finite), total: finite(resolveRangeTotal(row, all, visibleDayIndexes)),
      emphasis: Boolean(row.emphasis), extra: Boolean(row.customMetricId) || (!row.platform && !row.emphasis),
    })),
  };
}

export type ConfirmedReportSection = { key: string; title: string; rows: (ConfirmedReportRow & { name: string })[] };

/** 광고주 화면용: 값이 하나도 없는 줄은 빼고, 지표(매출·광고비·ROAS …)별로 묶어 합계를 맨 아래에 둡니다. */
export function confirmedReportSections(rows: ConfirmedReportRow[]): ConfirmedReportSection[] {
  const sections = new Map<string, ConfirmedReportSection>();
  for (const row of rows.filter(hasValue)) {
    const key = row.extra ? 'extra' : row.metric;
    const title = row.extra ? '추가 항목' : METRIC_LABELS[row.metric as MetricKey] ?? row.metric;
    if (!sections.has(key)) sections.set(key, { key, title, rows: [] });
    // '메타 광고비'처럼 묶음 제목과 겹치는 말은 빼고 매체 이름만 보여줍니다. 직원이 바꾼 이름은 그대로 둡니다.
    const name = row.platform && row.label === `${row.platform} ${title}` ? row.platform : row.label;
    sections.get(key)!.rows.push({ ...row, name });
  }
  const list = [...sections.values()].map(s => ({ ...s, rows: [...s.rows.filter(r => !r.emphasis), ...s.rows.filter(r => r.emphasis)] }));
  return [...list.filter(s => s.key !== 'extra'), ...list.filter(s => s.key === 'extra')];
}

const SUMMARY: Record<ReportType, MetricKey[]> = {
  revenue: ['revenue', 'spend', 'roas', 'purchases'],
  lead: ['leads', 'spend', 'cpa', 'clicks'],
  click: ['clicks', 'spend', 'cpc', 'ctr'],
  reach: ['impressions', 'reach', 'spend', 'frequency'],
  integrated: ['spend', 'revenue', 'roas', 'leads', 'cpa', 'clicks'],
  custom: ['spend', 'revenue', 'roas', 'leads', 'cpa', 'clicks'],
};
/** 위쪽 요약 카드. 표의 합계 줄을 그대로 쓰므로 표와 숫자가 어긋나지 않습니다. */
export function confirmedReportSummary(rows: ConfirmedReportRow[], reportType: ReportType) {
  return SUMMARY[reportType].flatMap(metric => {
    const row = rows.find(r => r.emphasis && !r.extra && r.metric === metric && r.total);
    return row ? [row] : [];
  }).slice(0, 4);
}

export function formatConfirmed(value: number | null, format: CellFormat, currency: 'KRW' | 'USD') {
  if (value === null) return '-';
  const base = formatCell(value, format);
  return currency === 'USD' ? base.replace('₩', '$') : base;
}

export const CONFIRMED_PERIOD_LABEL = { daily: '일간', weekly: '주간', monthly: '월간' } as const;
const md = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8))}일`;
export function confirmedPeriodText(r: Pick<ConfirmedReportMeta, 'periodStart' | 'periodEnd'>) {
  return r.periodStart === r.periodEnd ? md(r.periodStart) : `${md(r.periodStart)} ~ ${md(r.periodEnd)}`;
}
export const confirmedTime = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
