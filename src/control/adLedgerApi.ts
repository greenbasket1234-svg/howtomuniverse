import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

export type LedgerPartnerKind = 'agency' | 'internal' | 'freelancer' | 'unknown';
export type LedgerCommissionMode = 'none' | 'fee' | 'personal';
export type LedgerStatus = 'active' | 'stopped';

export const PARTNER_KIND_LABEL: Record<LedgerPartnerKind, string> = { agency: '대대행사', internal: '내부 영업자', freelancer: '프리랜서', unknown: '미분류' };
export const COMMISSION_LABEL: Record<LedgerCommissionMode, string> = { none: '없음', fee: '수수료 지급', personal: '개인지급' };
export const STATUS_LABEL: Record<LedgerStatus, string> = { active: '운영 중', stopped: '중지' };

export type LedgerEntry = {
  id: string;
  media: string;
  advertiserName: string;
  loginId: string;
  accountNo: string;
  taxInvoice: boolean;
  partnerId: string;
  partnerName: string;
  partnerKind: LedgerPartnerKind | '';
  commissionMode: LedgerCommissionMode;
  commissionRecipient: string;
  status: LedgerStatus;
  memo: string;
  registeredBy: string;
  registeredOn: string;
  advertiserId: string;
  advertiserLinkedName: string;
  source: 'manual' | 'import';
};

export type LedgerEntryInput = Pick<LedgerEntry,
  'media' | 'advertiserName' | 'loginId' | 'accountNo' | 'taxInvoice' | 'partnerId' | 'commissionMode' | 'commissionRecipient' | 'status' | 'memo' | 'registeredBy' | 'registeredOn' | 'advertiserId'>;

export type LedgerPartner = { id: string; name: string; kind: LedgerPartnerKind; note: string; entryCount: number };
export type LedgerData = { items: LedgerEntry[]; partners: LedgerPartner[]; advertisers: Array<{ id: string; name: string }>; canEdit: boolean };

export type LedgerPreviewRow = {
  media: string;
  advertiserName: string;
  loginId: string;
  accountNo: string;
  taxInvoice: boolean;
  partnerName: string;
  commissionMode: LedgerCommissionMode;
  commissionRecipient: string;
  registeredBy: string;
  registeredOn: string;
  sourceText: string;
  warnings: string[];
  duplicate: boolean;
  invalid: boolean;
  partnerIsNew: boolean;
};
export type LedgerImportResult = { saved: number; duplicates: number; invalid: number; unreadLines: number };
export type LedgerHistoryItem = { id: string; createdAt: string | null; action: string; title: string; detail: string; actor: string };

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const adLedgerApi = {
  list: () => apiFetch<LedgerData>('/ad-ledger'),
  create: (input: LedgerEntryInput) => apiFetch<LedgerEntry>('/ad-ledger', { method: 'POST', ...json(input) }),
  update: (id: string, input: LedgerEntryInput) => apiFetch<LedgerEntry>(`/ad-ledger/${encodeURIComponent(id)}`, { method: 'PATCH', ...json(input) }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/ad-ledger/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  preview: (text: string) => apiFetch<{ rows: LedgerPreviewRow[]; skipped: string[] }>('/ad-ledger/import/preview', { method: 'POST', ...json({ text }) }),
  importText: (text: string) => apiFetch<LedgerImportResult>('/ad-ledger/import', { method: 'POST', ...json({ text }) }),
  savePartner: (input: { name: string; kind: LedgerPartnerKind; note?: string }, id?: string) =>
    apiFetch<{ partners: LedgerPartner[] }>(id ? `/ad-ledger/partners/${encodeURIComponent(id)}` : '/ad-ledger/partners', { method: id ? 'PATCH' : 'POST', ...json(input) }),
  removePartner: (id: string) => apiFetch<{ partners: LedgerPartner[] }>(`/ad-ledger/partners/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  history: (before?: string) => apiFetch<{ items: LedgerHistoryItem[]; nextBefore: string | null }>(`/ad-ledger/history${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  /** 지금 화면에 보이는 줄만 엑셀로 내려받습니다. */
  async exportXlsx(ids: string[]) {
    let token: string | null = null;
    try { token = localStorage.getItem('acc_token'); } catch { token = null; }
    const res = await fetch(`${API_BASE}/ad-ledger/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      throw new Error(data.error || '내려받지 못했어요.');
    }
    const blob = await res.blob();
    const match = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = match ? decodeURIComponent(match[1]) : 'ad-ledger.xlsx'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export const emptyLedgerInput = (): LedgerEntryInput => ({
  media: '', advertiserName: '', loginId: '', accountNo: '', taxInvoice: false, partnerId: '', commissionMode: 'none',
  commissionRecipient: '', status: 'active', memo: '', registeredBy: '', registeredOn: '', advertiserId: '',
});

/** 같은 계정 아이디(없으면 광고주 이름)끼리 묶습니다. 매체가 달라도 같은 광고주로 봅니다. */
export function groupLedgerEntries(entries: LedgerEntry[]) {
  const groups = new Map<string, { key: string; title: string; accountNo: string; entries: LedgerEntry[] }>();
  for (const e of entries) {
    const key = e.accountNo ? `no:${e.accountNo}` : `name:${e.advertiserName.trim().toLowerCase()}`;
    const g = groups.get(key);
    if (g) g.entries.push(e);
    else groups.set(key, { key, title: e.advertiserName, accountNo: e.accountNo, entries: [e] });
  }
  return [...groups.values()];
}

export type LedgerFilters = { query: string; media: string; partnerId: string; tax: '' | 'yes' | 'no'; commission: '' | LedgerCommissionMode; recipient: string; status: '' | LedgerStatus };
export const emptyLedgerFilters: LedgerFilters = { query: '', media: '', partnerId: '', tax: '', commission: '', recipient: '', status: '' };

export function filterLedgerEntries(entries: LedgerEntry[], f: LedgerFilters) {
  const needle = f.query.trim().toLowerCase();
  return entries.filter(e => {
    if (f.media && e.media !== f.media) return false;
    if (f.partnerId === '__none' ? Boolean(e.partnerId) : (f.partnerId && e.partnerId !== f.partnerId)) return false;
    if (f.tax === 'yes' && !e.taxInvoice) return false;
    if (f.tax === 'no' && e.taxInvoice) return false;
    if (f.commission && e.commissionMode !== f.commission) return false;
    if (f.recipient && e.commissionRecipient !== f.recipient) return false;
    if (f.status && e.status !== f.status) return false;
    if (!needle) return true;
    return [e.media, e.advertiserName, e.loginId, e.accountNo, e.partnerName, e.commissionRecipient, e.memo, e.registeredBy, e.advertiserLinkedName]
      .some(v => v.toLowerCase().includes(needle));
  });
}
