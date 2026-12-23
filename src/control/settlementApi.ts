import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

/** 업무 > 정산 */
export type SettlementMonthSummary = { month: string; status: 'open' | 'closed'; files: Record<string, { name: string; at: string; by: string; count: number }>; closedAt: string | null; items: number; amount: number };
export type SettlementItem = { id: string; source: 'protelcom' | 'adefficiency' | 'manual'; media: string; product: string; advertiserName: string; accountNo: string; amount: number; vat: number; houseRate: number | null; houseFee?: number | null; entryId: string; memo: string };
export type SettlementTaxStatus = 'pending' | 'pre_issued' | 'issued' | 'skip';
export const TAX_STATUS_LABEL: Record<SettlementTaxStatus, string> = { pending: '발행 전', pre_issued: '선발급', issued: '발행함', skip: '발행 안 함' };
export type SettlementTaxItem = { id: string; media: string; product: string; accountNo: string; accountName: string; supply: number; vat: number; total: number; status: SettlementTaxStatus; memo: string };
export type AllowanceRules = { minSales: number; upperSales: number; baseRate: number; upperRate: number; feeRate: number; excludeAbove: number };
export type SettlementMonth = {
  id: string; month: string; status: 'open' | 'closed'; houseRates: Record<string, number>; rules: Partial<AllowanceRules>;
  files: SettlementMonthSummary['files']; closedBy: string; closedAt: string | null; items: SettlementItem[]; taxItems: SettlementTaxItem[];
};
export type ComputedRow = {
  id: string; source: string; media: string; product: string; mediaKey: string; advertiserName: string; accountNo: string; amount: number; vat: number;
  entryId: string; entryLabel: string; owner: string; team: string; isFee: boolean; houseRate: number; net: number; partnerRate: number | null; partnerPay: number;
  payee: { name: string; mode: 'personal' | 'business'; rate: number | null; pay: number } | null; bonus?: { name: string; rate: number; pay: number } | null; salesPerson: string; salesType: '' | 'general' | 'fee'; salesExcluded: boolean; memo: string; hasFee?: boolean;
};
export type Payout = {
  name: string; mode: 'business' | 'personal'; kindLabel: string; lines: Array<{ label: string; rate: number | null; base: number; pay: number }>;
  supply?: number; vat?: number; gross?: number; incomeTax?: number; localTax?: number; transfer: number;
};
export type Allowance = { name: string; general: number; fee: number; excluded: number; rows: number; lines: Array<{ label: string; base: number; rate: number; pay: number }>; total: number; note: string };
export type Computed = {
  rows: ComputedRow[]; unmatched: ComputedRow[]; warnings: string[]; rules: AllowanceRules;
  report: { byMedia: Array<{ media: string; amount: number; net: number; vat: number; total: number }>; byOwner: Array<{ owner: string; amount: number; net: number; paid: number; profit: number; byMedia: Record<string, number> }>; total: { amount: number; net: number; paid: number; profit: number } };
  payouts: Payout[]; allowances: Allowance[];
  tax: Array<SettlementTaxItem & { entryId: string; advertiserName: string; businessNo: string; missing: string }>;
};
export type SettlementView = { month: SettlementMonth; computed: Computed; canEdit: boolean; uploaded?: { kind: string; label: string; count: number } };
export type PartnerRates = Record<string, { rate?: number; feeRate?: number }>;
export type RatePartner = { id: string; name: string; kind: 'agency' | 'internal' | 'freelancer' | 'unknown'; rates: PartnerRates; payMode: '' | 'business' | 'personal'; endedOn?: string; activeCount?: number };
export type RateImportPlan = {
  partners: Array<{ id: string; name: string; sheet: string; set: { kind?: string; payMode?: string; rates?: PartnerRates }; filled: string[]; kept: string[] }>;
  entries: Array<{ id: string; label: string; sheet: string; set: Record<string, unknown>; filled: string[]; kept: string[] }>;
  notes: string[];
};
export type ManualItemInput = { media: string; product?: string; advertiserName: string; accountNo?: string; amount: string; houseRate: string; entryId?: string; memo?: string };

const json = (body: unknown) => ({ body: JSON.stringify(body) });
const m = (month: string) => `/settlement/months/${encodeURIComponent(month)}`;

export const settlementApi = {
  months: () => apiFetch<{ items: SettlementMonthSummary[]; canEdit: boolean }>('/settlement/months'),
  open: (month: string) => apiFetch<SettlementView>('/settlement/months', { method: 'POST', ...json({ month }) }),
  get: (month: string) => apiFetch<SettlementView>(m(month)),
  upload: (month: string, rows: string[][], fileName: string) => apiFetch<SettlementView>(`${m(month)}/upload`, { method: 'POST', ...json({ rows, fileName }) }),
  uploadAdEfficiency: (month: string, sheets: Array<{ name: string; rows: string[][] }>, fileName: string) =>
    apiFetch<SettlementView>(`${m(month)}/upload-adefficiency`, { method: 'POST', ...json({ sheets, fileName }) }),
  addItem: (month: string, input: ManualItemInput) => apiFetch<SettlementView>(`${m(month)}/items`, { method: 'POST', ...json(input) }),
  removeItem: (month: string, id: string) => apiFetch<SettlementView>(`${m(month)}/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  linkItem: (month: string, id: string, entryId: string) => apiFetch<SettlementView>(`${m(month)}/items/${encodeURIComponent(id)}`, { method: 'PATCH', ...json({ entryId }) }),
  setTax: (month: string, id: string, status: SettlementTaxStatus, memo: string) => apiFetch<SettlementView>(`${m(month)}/tax/${encodeURIComponent(id)}`, { method: 'PATCH', ...json({ status, memo }) }),
  saveRules: (month: string, rules: Partial<AllowanceRules>, houseRates: Record<string, number>) => apiFetch<SettlementView>(`${m(month)}/rules`, { method: 'PUT', ...json({ rules, houseRates }) }),
  close: (month: string) => apiFetch<SettlementView>(`${m(month)}/close`, { method: 'POST', ...json({}) }),
  reopen: (month: string) => apiFetch<SettlementView>(`${m(month)}/reopen`, { method: 'POST', ...json({}) }),
  partners: () => apiFetch<{ partners: RatePartner[]; media: string[]; canEdit: boolean }>('/settlement/partners'),
  saveRates: (id: string, rates: PartnerRates, payMode: string) => apiFetch<{ partners: RatePartner[] }>(`/settlement/partners/${encodeURIComponent(id)}`, { method: 'PUT', ...json({ rates, payMode }) }),
  importRates: (sheets: Array<{ name: string; rows: string[][] }>, fileName: string, apply: boolean) =>
    apiFetch<{ applied: boolean; plan: RateImportPlan; partners?: RatePartner[] }>('/settlement/rates-import', { method: 'POST', ...json({ sheets, fileName, apply }) }),
  async exportXlsx(month: string) {
    let token: string | null = null;
    try { token = localStorage.getItem('acc_token'); } catch { token = null; }
    const res = await fetch(`${API_BASE}${m(month)}/export`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      throw new Error(data.error || '내려받지 못했어요.');
    }
    const blob = await res.blob();
    const match = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = match ? decodeURIComponent(match[1]) : `settlement-${month}.xlsx`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

/** 글로 된 표(탭으로 나뉜 텍스트)를 행 배열로 */
export function textTableRows(text: string): string[][] {
  return text.split(/\r?\n/).filter(l => l.trim()).map(l => l.split('\t').map(c => c.trim()));
}

/**
 * 프로텔컴에서 받은 파일(엑셀 xls·xlsx, 엑셀로 저장된 html, csv, 탭 텍스트)을 표로 읽습니다.
 * 첫 시트만 읽어요. 사진·서식은 버립니다.
 */
export async function readSpreadsheetRows(file: File): Promise<string[][]> {
  const buf = await file.arrayBuffer();
  const head = new TextDecoder('utf-8').decode(buf.slice(0, 2000));
  const looksText = !/^\s*</.test(head) && !/<(html|table|meta)/i.test(head) && /\t/.test(head) && !head.includes('\u0000');
  if (looksText) return textTableRows(new TextDecoder('utf-8').decode(buf));
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as unknown[][]).map(r => r.map(c => String(c ?? '')));
}

/** 엑셀의 모든 시트를 표로(수수료정산 파일처럼 사람마다 시트가 있는 파일). 송금 목록(계좌번호) 시트는 보내지 않아요. */
export async function readWorkbookSheets(file: File): Promise<Array<{ name: string; rows: string[][] }>> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  return wb.SheetNames.filter(name => !/송금/.test(name)).map(name => ({
    name,
    rows: (XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' }) as unknown[][]).map(r => r.map(c => String(c ?? ''))),
  }));
}

export const won = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;
export const num = (n: number | null | undefined) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
export const monthLabel = (m: string) => (m ? `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월` : '');
export function previousMonth(today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
