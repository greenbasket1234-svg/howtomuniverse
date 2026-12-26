import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

/** 업무 > 원장·손익 (허브 2단계) */
export type FinanceStatus = 'draft' | 'confirmed' | 'void';
export type FinanceSource = 'ad_settlement' | 'expense_request' | 'sales_sheet' | 'manual';
export type FinanceEntry = {
  id: string; legalEntityCode: string | null; unitCode: string | null; unitName?: string; period: string; occurredOn: string | null;
  direction: 'revenue' | 'cost'; account: string; supply: number; vat: number; total: number; counterparty: string; memo: string;
  sourceSystem: FinanceSource; sourceRef: string | null; status: FinanceStatus; needsReview: string | null; originalPeriod: string | null;
  adjustsEntryId: string | null; classifiedBy: string | null; createdBy: string; confirmedBy: string; voidReason: string | null;
};
export type PnlBucket = { code: string | null; name: string; status?: string; revenue: number; cost: number; contribution: number; draftRevenue: number; draftCost: number;
  accounts: Array<{ account: string; label: string; direction: 'revenue' | 'cost'; amount: number }> };
export type PnlEntity = { code: string; name: string; units: PnlBucket[]; common: PnlBucket; total: PnlBucket; contributionSum: number; net: number };
export type FinanceUnit = { code: string; name: string; status: string; entity: string | null };
export type FinanceSourceStatus = { key: string; unit: string | null; name: string; state: 'connected' | 'manual' | 'not_connected' | 'error'; detail: string;
  last: { at: string; error: string; result: Record<string, number>; trigger: string } | null };
export type FinanceOverview = {
  from: string; to: string;
  pnl: { entities: PnlEntity[]; unclassified: { count: number; revenue: number; cost: number } };
  counts: { draft: number; review: number; confirmed: number };
  recon: Array<{ month: string; settlement: { revenue: number; payouts: number; allowances: number }; ledger: { revenue: number; payouts: number; allowances: number } }>;
  periods: Array<{ period: string; closed: string[] }>;
  units: FinanceUnit[]; entities: Array<{ code: string; name: string }>; sources: FinanceSourceStatus[];
  accounts: Record<string, { label: string; direction: 'revenue' | 'cost' }>; sourceLabels: Record<string, string>; reviewLabels: Record<string, string>;
};
export type FinanceRun = { id: string; startedAt: string; finishedAt: string | null; trigger: 'auto' | 'manual'; source: string; scope: string; actorName: string; result: Record<string, number>; error: string };
export type FinanceSheet = { id: string; unitCode: string; entity: string; period: string; spreadsheetId: string; sheetName: string; title: string; url: string;
  lastReadAt: string | null; lastValues: { revenue: number | null; cogs: number | null; fees: number | null; net: number | null } | null; lastError: string };
type SheetRead = { ok: boolean; error?: string; inserted?: number; updated?: number; voided?: number };
export type ManualEntryInput = { legalEntityCode: string; unitCode: string; period: string; occurredOn?: string; account: string; supply: string; vat: string; counterparty?: string; memo?: string; adjustsEntryId?: string };

const json = (body: unknown) => ({ body: JSON.stringify(body) });
const qs = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v) as Array<[string, string]>).toString();

export const financeApi = {
  overview: (from: string, to: string) => apiFetch<FinanceOverview>(`/hub/finance/overview?${qs({ from, to })}`),
  entries: (f: { from: string; to: string; entity?: string; unit?: string; status?: string; source?: string; review?: string }) =>
    apiFetch<{ items: FinanceEntry[] }>(`/hub/finance/entries?${qs(f)}`),
  create: (input: ManualEntryInput) => apiFetch<{ item: FinanceEntry }>('/hub/finance/entries', { method: 'POST', ...json(input) }),
  update: (id: string, input: Partial<ManualEntryInput>) => apiFetch<{ item: FinanceEntry }>(`/hub/finance/entries/${encodeURIComponent(id)}`, { method: 'PATCH', ...json(input) }),
  voidEntry: (id: string, reason: string) => apiFetch<{ ok: true }>(`/hub/finance/entries/${encodeURIComponent(id)}/void`, { method: 'POST', ...json({ reason }) }),
  confirm: (ids: string[]) => apiFetch<{ confirmed: number; skipped: Array<{ id: string; reason: string }> }>('/hub/finance/confirm', { method: 'POST', ...json({ ids }) }),
  closePeriod: (entity: string, period: string) => apiFetch<{ ok: true }>(`/hub/finance/periods/${entity}/${period}/close`, { method: 'POST', ...json({}) }),
  reopenPeriod: (entity: string, period: string) => apiFetch<{ ok: true }>(`/hub/finance/periods/${entity}/${period}/reopen`, { method: 'POST', ...json({}) }),
  sync: (from: string) => apiFetch<{ months: Array<{ month: string; closed: boolean; ok: boolean; inserted?: number; updated?: number; voided?: number }>; expenses: { done: number; removed: number; errors: number }; sheets?: Array<{ period: string; ok: boolean; error: string }>; errors: string[] }>(
    '/hub/finance/sync', { method: 'POST', ...json({ from }) }),
  runs: () => apiFetch<{ items: FinanceRun[] }>('/hub/finance/runs'),
  sheets: () => apiFetch<{ configured: boolean; serviceAccountEmail: string; items: FinanceSheet[] }>('/hub/finance/sheets'),
  addSheet: (period: string, url: string) => apiFetch<{ item: FinanceSheet; read: SheetRead }>('/hub/finance/sheets', { method: 'POST', ...json({ period, url }) }),
  readSheet: (id: string) => apiFetch<{ item: FinanceSheet; read: SheetRead }>(`/hub/finance/sheets/${encodeURIComponent(id)}/read`, { method: 'POST', ...json({}) }),
  removeSheet: (id: string) => apiFetch<{ ok: true }>(`/hub/finance/sheets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  async exportXlsx(entity: string, from: string, to: string) {
    let token: string | null = null;
    try { token = localStorage.getItem('acc_token'); } catch { token = null; }
    const res = await fetch(`${API_BASE}/hub/finance/export?${qs({ entity, from, to })}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      throw new Error(data.error || '내려받지 못했어요.');
    }
    const blob = await res.blob();
    const match = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = match ? decodeURIComponent(match[1]) : `ledger-${from}.xlsx`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export const ENTITY_LABEL: Record<string, string> = { howtom: '하우투엠', anna: '안나앤컴퍼니' };
export function currentPeriod(today = new Date()) {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
}
export function shiftPeriod(period: string, by: number) {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
