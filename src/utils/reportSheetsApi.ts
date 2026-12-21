import { apiFetch } from '../hooks/useApi';

/** 보고서 센터 > 시트 데일리 보고 (서버 /api/report-sheets, lib/reportSheets.mjs와 같은 모양) */
export type ReportSheetCell = {
  date: string;
  /** 유니버스가 매체 데이터로 채운 값(없으면 null) */
  auto: number | null;
  /** 마케터가 고친 값(없으면 null). 다음 수집이 와도 덮어쓰지 않습니다. */
  edit: number | null;
  /** 보이는 값 = 수정값 ?? 자동값 */
  value: number | null;
  /** 지금 시트에 적힌 값 */
  sheet: number | null;
  /** 시트에서 수식 칸(쓰지 않음) */
  formula: boolean;
  /** 시트에 이 날짜 칸이 있음 */
  inSheet: boolean;
};
export type ReportSheetRow = { label: string; key: string; source: string; formulaRow: boolean; inSheet: boolean; cells: ReportSheetCell[] };
export type ReportSheetLink = {
  spreadsheetId: string; spreadsheetTitle: string; tabPattern: string; rowMap: Record<string, string>;
  lastPushedAt: string | null; lastPushedBy: string; lastPushCount: number; lastError: string | null;
};
/** 자사몰 매출용 GA4 속성(GA4 구매 매출, 취소·환불 미반영) */
export type ReportSheetGa4 = { propertyId: string; lastSyncedAt: string | null; lastError: string | null; note: string };
export type ReportSheetGrid = {
  advertiser: { id: string; name: string };
  month: string;
  canEdit: boolean;
  configured: boolean;
  serviceAccountEmail: string;
  link: ReportSheetLink | null;
  ga4: ReportSheetGa4 | null;
  tabName: string | null;
  sheetError: string | null;
  sources: { key: string; label: string }[];
  dates: string[];
  rows: ReportSheetRow[];
  edits: { date: string; rowKey: string; value: number; editedBy: string | null; editedAt: string }[];
};
export type ReportSheetChange = { range: string; label: string; rowKey: string; date: string; before: number | null; after: number; edited: boolean };
export type ReportSheetPushResult = { dryRun: boolean; written?: number; tabName: string; changes: ReportSheetChange[]; reportChecked?: boolean };

const q = (advertiserId: string, extra: Record<string, string> = {}) => new URLSearchParams({ advertiserId, ...extra }).toString();

export const reportSheetsApi = {
  grid: (advertiserId: string, month: string, refreshGa4 = false) =>
    apiFetch<ReportSheetGrid>(`/report-sheets/grid?${q(advertiserId, refreshGa4 ? { month, refreshGa4: '1' } : { month })}`),
  linkGa4: (advertiserId: string, propertyId: string) =>
    apiFetch<{ ok: boolean; propertyId: string }>('/report-sheets/ga4', { method: 'PUT', body: JSON.stringify({ advertiserId, propertyId }) }),
  unlinkGa4: (advertiserId: string) => apiFetch<{ ok: boolean }>(`/report-sheets/ga4?${q(advertiserId)}`, { method: 'DELETE' }),
  link: (advertiserId: string, sheetUrl: string, tabPattern: string) =>
    apiFetch<{ ok: boolean; spreadsheetTitle: string; tabs: string[] }>('/report-sheets/link', { method: 'PUT', body: JSON.stringify({ advertiserId, sheetUrl, tabPattern }) }),
  unlink: (advertiserId: string) => apiFetch<{ ok: boolean }>(`/report-sheets/link?${q(advertiserId)}`, { method: 'DELETE' }),
  setRowSource: (advertiserId: string, label: string, source: string) =>
    apiFetch<{ ok: boolean }>('/report-sheets/row-source', { method: 'PUT', body: JSON.stringify({ advertiserId, label, source }) }),
  saveEdits: (advertiserId: string, items: { label: string; date: string; value: number | null }[]) =>
    apiFetch<{ ok: boolean; saved: number }>('/report-sheets/edits', { method: 'PUT', body: JSON.stringify({ advertiserId, items }) }),
  push: (advertiserId: string, month: string, from: string, to: string, dryRun: boolean) =>
    apiFetch<ReportSheetPushResult>('/report-sheets/push', { method: 'POST', body: JSON.stringify({ advertiserId, month, from, to, dryRun }) }),
};
