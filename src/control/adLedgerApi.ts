import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

export type LedgerPartnerKind = 'agency' | 'internal' | 'freelancer' | 'unknown';
export type LedgerCommissionMode = 'none' | 'fee' | 'personal' | 'business';
export type LedgerTaxMode = 'yes' | 'no' | 'delegated';
export type LedgerStatus = 'active' | 'stopped';

export const PARTNER_KIND_LABEL: Record<LedgerPartnerKind, string> = { agency: '대대행사', internal: '내부 영업자', freelancer: '프리랜서', unknown: '미분류' };
export const COMMISSION_LABEL: Record<LedgerCommissionMode, string> = { none: '없음', fee: '수수료 지급', personal: '개인지급', business: '사업자지급' };
export const TAX_LABEL: Record<LedgerTaxMode, string> = { yes: '받음', no: '안 받음', delegated: '위임' };
export const STATUS_LABEL: Record<LedgerStatus, string> = { active: '운영 중', stopped: '중지' };

export type LedgerEntry = {
  id: string;
  media: string;
  advertiserName: string;
  loginId: string;
  accountNo: string;
  taxMode: LedgerTaxMode;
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
  /** 사업자등록번호 123-45-67890 */
  businessNo: string;
  /** 수수료율(%) 글자. 없으면 '' */
  commissionRate: string;
  /** 이 계정만 영업 경로 수수료율이 다를 때(%) */
  partnerRate: string;
  /** 추가 수당(함께 관리) 받는 내부 영업자와 율(%) */
  bonusRecipient: string;
  bonusRate: string;
  /** 정산 담당에게만: 이 계정에 실제로 쓰이는 영업 경로 율(%) */
  routeRate?: string;
  /** 영업 경로에 수수료가 나가면 지급 방식(정산 담당이 아니면 'hidden'), 아니면 '' */
  routePayMode?: '' | 'business' | 'personal' | 'hidden';
};

export type LedgerEntryInput = Pick<LedgerEntry,
  'media' | 'advertiserName' | 'loginId' | 'accountNo' | 'taxMode' | 'partnerId' | 'commissionMode' | 'commissionRecipient' | 'status' | 'memo' | 'registeredBy' | 'registeredOn' | 'advertiserId' | 'businessNo' | 'commissionRate' | 'partnerRate' | 'bonusRecipient' | 'bonusRate'>;

export type LedgerPartner = { id: string; name: string; kind: LedgerPartnerKind; note: string; entryCount: number; activeCount?: number; endedOn?: string };
export type LedgerData = { items: LedgerEntry[]; partners: LedgerPartner[]; advertisers: Array<{ id: string; name: string }>; canEdit: boolean; canSettle?: boolean };

export type LedgerPreviewRow = {
  media: string;
  advertiserName: string;
  loginId: string;
  accountNo: string;
  taxMode: LedgerTaxMode;
  partnerName: string;
  commissionMode: LedgerCommissionMode;
  commissionRecipient: string;
  memo: string;
  registeredBy: string;
  registeredOn: string;
  sourceText: string;
  warnings: string[];
  duplicate: boolean;
  /** new: 새로 넣음 · link: 예전 줄에 글 번호만 붙임 · already: 이미 있음 */
  status?: 'new' | 'link' | 'already';
  /** 같은 매체·계정 아이디가 장부에 이미 있음(넣기는 하고 중복 의심으로 표시) */
  sameAccount?: boolean;
  invalid: boolean;
  partnerIsNew: boolean;
};
export type LedgerImportResult = { saved: number; linked?: number; sameAccount?: number; duplicates: number; invalid: number; unreadLines: number };
export type LedgerCleanupSummary = {
  total: number;
  updated: number;
  merged: number;
  editedSkipped: number;
  newPartners: string[];
  samples: Array<{ label: string; changes: Array<{ field: string; before: string; after: string }> }>;
  mergedSamples: string[];
  applied?: boolean;
  partnersRemoved?: number;
};
export type LedgerHistoryItem = { id: string; createdAt: string | null; action: string; title: string; detail: string; actor: string };

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const adLedgerApi = {
  bonusMigrate: (apply: boolean) => apiFetch<{ count: number; items: Array<{ id: string; label: string; partnerName: string; recipient: string; rate: number }>; moved: number }>('/ad-ledger/bonus-migrate', { method: 'POST', ...json({ apply }) }),
  list: () => apiFetch<LedgerData>('/ad-ledger'),
  create: (input: LedgerEntryInput) => apiFetch<LedgerEntry>('/ad-ledger', { method: 'POST', ...json(input) }),
  update: (id: string, input: LedgerEntryInput) => apiFetch<LedgerEntry>(`/ad-ledger/${encodeURIComponent(id)}`, { method: 'PATCH', ...json(input) }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/ad-ledger/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  preview: (text: string) => apiFetch<{ rows: LedgerPreviewRow[]; skipped: string[] }>('/ad-ledger/import/preview', { method: 'POST', ...json({ text }) }),
  importText: (text: string) => apiFetch<LedgerImportResult>('/ad-ledger/import', { method: 'POST', ...json({ text }) }),
  savePartner: (input: { name: string; kind: LedgerPartnerKind; note?: string }, id?: string) =>
    apiFetch<{ partners: LedgerPartner[] }>(id ? `/ad-ledger/partners/${encodeURIComponent(id)}` : '/ad-ledger/partners', { method: id ? 'PATCH' : 'POST', ...json(input) }),
  endPartner: (id: string, ended: boolean) => apiFetch<{ partners: LedgerPartner[] }>(`/ad-ledger/partners/${encodeURIComponent(id)}/end`, { method: 'POST', ...json({ ended }) }),
  removePartner: (id: string) => apiFetch<{ partners: LedgerPartner[] }>(`/ad-ledger/partners/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  cleanup: (apply: boolean) => apiFetch<LedgerCleanupSummary>('/ad-ledger/cleanup', { method: 'POST', ...json({ apply }) }),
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
  media: '', advertiserName: '', loginId: '', accountNo: '', taxMode: 'no', partnerId: '', commissionMode: 'none',
  commissionRecipient: '', status: 'active', memo: '', registeredBy: '', registeredOn: '', advertiserId: '', businessNo: '', commissionRate: '', partnerRate: '', bonusRecipient: '', bonusRate: '',
});

/** 광고주 이름을 견줄 때 쓰는 값: 대소문자·띄어쓰기·(주)/주식회사 차이 무시 */
export function advertiserKey(name: string) {
  return name.toLowerCase().replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '').replace(/[\s\u200b-\u200d\ufeff\u00a0]+/g, '');
}

/** 광고주별 묶음: 같은 광고주 이름이면 매체·계정 아이디가 달라도 한 묶음. 이름이 없으면 계정 아이디로 묶어요. */
export function groupLedgerEntries(entries: LedgerEntry[]) {
  const groups = new Map<string, { key: string; title: string; accountNo: string; entries: LedgerEntry[] }>();
  for (const e of entries) {
    const name = advertiserKey(e.advertiserName);
    const key = name ? `name:${name}` : `no:${e.accountNo}`;
    const g = groups.get(key);
    if (g) g.entries.push(e);
    else groups.set(key, { key, title: e.advertiserName, accountNo: e.accountNo, entries: [e] });
  }
  return [...groups.values()];
}

/** 중복 의심: 같은 매체·같은 계정 아이디인 줄들의 id. 지우지 않고 표시만 해요(지우기는 사람이). */
export function ledgerDuplicateIds(entries: LedgerEntry[]) {
  const byKey = new Map<string, string[]>();
  for (const e of entries) {
    if (!e.accountNo) continue;
    const k = `${e.media.toLowerCase()}|${e.accountNo}`;
    const list = byKey.get(k);
    if (list) list.push(e.id); else byKey.set(k, [e.id]);
  }
  const out = new Set<string>();
  for (const ids of byKey.values()) if (ids.length > 1) ids.forEach(id => out.add(id));
  return out;
}

export type LedgerFilters = { query: string; media: string; partnerId: string; tax: '' | LedgerTaxMode; commission: '' | LedgerCommissionMode | 'route'; recipient: string; status: '' | LedgerStatus; duplicate: '' | 'only'; bonus?: '' | 'only' };
export const emptyLedgerFilters: LedgerFilters = { query: '', media: '', partnerId: '', tax: '', commission: '', recipient: '', status: '', duplicate: '' };

export function filterLedgerEntries(entries: LedgerEntry[], f: LedgerFilters, duplicateIds: Set<string> = ledgerDuplicateIds(entries)) {
  const needle = f.query.trim().toLowerCase();
  return entries.filter(e => {
    if (f.duplicate === 'only' && !duplicateIds.has(e.id)) return false;
    if (f.bonus === 'only' && !e.bonusRecipient) return false;
    if (f.media && e.media !== f.media) return false;
    if (f.partnerId === '__none' ? Boolean(e.partnerId) : (f.partnerId && e.partnerId !== f.partnerId)) return false;
    if (f.tax && e.taxMode !== f.tax) return false;
    if (f.commission === 'route') { if (!e.routePayMode) return false; }
    else if (f.commission === 'none') { if (e.commissionMode !== 'none' || e.routePayMode) return false; }
    else if (f.commission && e.commissionMode !== f.commission) return false;
    if (f.recipient && e.commissionRecipient !== f.recipient && e.bonusRecipient !== f.recipient) return false;
    if (f.status && e.status !== f.status) return false;
    if (!needle) return true;
    return [e.media, e.advertiserName, e.loginId, e.accountNo, e.partnerName, e.commissionRecipient, e.bonusRecipient || '', e.memo, e.registeredBy, e.advertiserLinkedName, e.businessNo || '']
      .some(v => v.toLowerCase().includes(needle));
  });
}

/**
 * 네이버웍스 게시판 백업(zip)의 글 목록(data/articles/게시판/index.html)을 붙여넣기 글로 바꿉니다.
 * 한 글마다 "제목" 줄과 "올린 사람 · 2026. 12. 18" 줄이 나와 서버의 붙여넣기 읽기와 같은 형식이에요.
 */
export function boardBackupListToText(html: string, parse: (h: string) => Document = h => new DOMParser().parseFromString(h, 'text/html')) {
  const doc = parse(html);
  const lines: string[] = [];
  doc.querySelectorAll('li').forEach(li => {
    const subject = li.querySelector('.subject')?.textContent?.replace(/\s+/g, ' ').trim();
    if (!subject) return;
    lines.push(subject);
    const date = li.querySelector('.date')?.textContent?.trim() || '';
    const author = li.querySelector('.register span')?.textContent?.trim() || '';
    // 글 번호(4070000000216499145.html): 같은 백업을 다시 올릴 때 이미 넣은 글을 알아보는 데 써요.
    const postId = (li.querySelector('.subject a')?.getAttribute('href') || '').match(/(\d{6,30})\.html/)?.[1] || '';
    const d = date.match(/^(\d{4})\.(\d{1,2})\.(\d{1,2})/);
    if (d) lines.push(`${author || '-'} · ${d[1]}. ${d[2]}. ${d[3]}${postId ? ` · 글 ${postId}` : ''}`);
  });
  return lines.join('\n');
}

/** 백업 zip에서 게시판 글 목록을 모두 읽어 붙여넣기 글로 돌려줍니다. 목록이 없으면 빈 글. */
export async function readBoardBackupZip(file: Blob) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(file);
  const lists = Object.keys(zip.files).filter(name => /(^|\/)\d{6,}\/index\.html$/.test(name));
  const texts: string[] = [];
  for (const name of lists) texts.push(boardBackupListToText(await zip.files[name].async('string')));
  return { text: texts.filter(Boolean).join('\n'), boards: lists.length };
}

export const LEDGER_PAGE_SIZE = 20;
/**
 * 화면 쪽 나누기. 묶어 보기일 때는 한 광고주 묶음이 두 쪽에 걸치지 않게, 쪽마다 약 pageSize줄씩 묶음 단위로 담습니다.
 * 돌려주는 값: 쪽마다 [묶음 목록]. 묶지 않을 때는 줄마다 묶음 하나.
 */
export function paginateLedgerGroups<T extends { entries: unknown[] }>(groups: T[], pageSize = LEDGER_PAGE_SIZE): T[][] {
  const pages: T[][] = [];
  let current: T[] = [];
  let count = 0;
  for (const g of groups) {
    if (current.length && count + g.entries.length > pageSize) { pages.push(current); current = []; count = 0; }
    current.push(g);
    count += g.entries.length;
  }
  if (current.length) pages.push(current);
  return pages;
}
