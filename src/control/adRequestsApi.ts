import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';
import type { LedgerCommissionMode, LedgerTaxMode } from './adLedgerApi';

/** 장부 > 요청: 네이버웍스 정산 게시판 5개를 옮긴 것(세금계산서는 발행 요청 목록만, 실제 발행은 안 해요) */
export type RequestKind = 'new' | 'change' | 'commission' | 'funds' | 'tax';
export type RequestStatus = 'pending' | 'done' | 'rejected';
export type FundsType = 'charge' | 'refund' | 'deposit' | 'settle' | 'other';
export const REQUEST_KIND_LABEL: Record<RequestKind, string> = { new: '신규·이관', change: '내용 변경', commission: '수수료지급', funds: '광고비 입출금', tax: '세금계산서' };
export type TaxCompany = 'howtom' | 'greenbasket' | 'etc';
export type TaxTarget = 'ad' | 'fee' | 'etc';
export const TAX_COMPANY_LABEL: Record<TaxCompany, string> = { howtom: '하우투엠', greenbasket: '그린바스켓', etc: '기타' };
export const TAX_TARGET_LABEL: Record<TaxTarget, string> = { ad: '광고비', fee: '수수료', etc: '기타' };
/** "2026-11" → "11월분" */
export function taxMonthLabel(month?: string) {
  const m = String(month || '').match(/^(\d{4})-(\d{2})$/);
  return m ? `${Number(m[2])}월분` : String(month || '');
}
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { pending: '요청됨', done: '처리 완료', rejected: '반려' };
export const FUNDS_TYPE_LABEL: Record<FundsType, string> = { charge: '충전', refund: '환불', deposit: '입금', settle: '정산', other: '기타' };

export type NewPayload = {
  media: string; advertiserName: string; transfer: 'new' | 'transfer' | ''; loginId: string; accountNo: string; businessNo: string;
  taxMode: LedgerTaxMode | ''; partnerName: string; commissionMode: LedgerCommissionMode; commissionRecipient: string; commissionRate: string | number; service?: string[]; bonusRecipient?: string; bonusRate?: string | number;
};
export type ChangePayload = { changes: Record<string, string>; reason?: string; beforeText?: string; afterText?: string };
export type CommissionPayload = { recipient: string; media: string; accountName: string; accountNo: string; startMonth: string; rate: string | number; payMode: 'personal' | 'business' | ''; email: string; target?: 'payee' | 'bonus' };
export type FundsPayload = { type: FundsType; media: string; advertiserName: string; accountNo: string; amountText: string; vat: 'included' | 'excluded' | ''; bank: string };
export type TaxPayload = { company: TaxCompany; billFor: TaxTarget; media: string; advertiserName: string; businessNo: string; month: string; issueDate: string; item: string; amountText: string; vat: 'included' | 'excluded' | ''; email: string; note: string };
export type AnyPayload = Partial<NewPayload & ChangePayload & CommissionPayload & FundsPayload & TaxPayload>;

export type LedgerRequest = {
  id: string; kind: RequestKind; status: RequestStatus; entryId: string; payload: AnyPayload; title: string; memo: string; amount: number | null;
  requestedBy: string; requestedOn: string; handledBy: string; handledAt: string | null; rejectReason: string; source: 'manual' | 'import';
  entryLabel: string; originalText?: string;
};
export type RequestInput = { kind: RequestKind; entryId?: string; payload: AnyPayload; memo?: string };

export type BoardField = { label: string; text: string[]; options: string[]; selected: string[] };
export type PartnerSetup = { kind: 'agency' | 'freelancer' | 'internal' | 'unknown'; payMode: '' | 'personal' | 'business'; rate: string; feeRate: string };
export type CompleteOptions = { cardFill?: boolean; partnerSetup?: PartnerSetup };
export type CompletePlan = {
  canSettle: boolean;
  card: null | { partnerId: string; partnerName: string; kind: string; mediaKey: string; field: 'rate' | 'feeRate'; rate: number; current: number | null; fill: boolean; exception: boolean; otherRoute: boolean; payMode: string };
  newPartner: null | { name: string; exists: boolean; mediaKey: string };
};
export type BoardPost = { boardId: string; postId: string; title: string; date: string; author: string; fields: BoardField[]; extra: string[] };
export type RequestImportPreview = { total: number; already: number; byKind: Record<RequestKind, number>; samples: Array<{ kind: RequestKind; title: string; requestedOn: string; summary: string }> };

const json = (body: unknown) => ({ body: JSON.stringify(body) });

/** 요청을 쓰거나 처리하면 알려서 업무 > 업무요청 메뉴의 처리할 건수를 다시 읽게 합니다. */
export const LEDGER_REQUESTS_CHANGED = 'howtom:ledger-requests-changed';
export function notifyLedgerRequestsChanged() {
  try { window.dispatchEvent(new Event(LEDGER_REQUESTS_CHANGED)); } catch { /* 서버 렌더·테스트 */ }
}

export const adRequestsApi = {
  pendingCount: () => apiFetch<{ pending: number }>('/ad-ledger/requests/pending-count'),
  list: () => apiFetch<{ items: LedgerRequest[]; canEdit: boolean }>('/ad-ledger/requests'),
  get: (id: string) => apiFetch<LedgerRequest>(`/ad-ledger/requests/${encodeURIComponent(id)}`),
  create: (input: RequestInput) => apiFetch<LedgerRequest>('/ad-ledger/requests', { method: 'POST', ...json(input) }),
  update: (id: string, input: RequestInput) => apiFetch<LedgerRequest>(`/ad-ledger/requests/${encodeURIComponent(id)}`, { method: 'PATCH', ...json(input) }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/ad-ledger/requests/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  complete: (id: string, body: CompleteOptions = {}) => apiFetch<LedgerRequest & { applied: string }>(`/ad-ledger/requests/${encodeURIComponent(id)}/complete`, { method: 'POST', ...json(body) }),
  naverWorks: () => apiFetch<{ ready: boolean; missing: string[] }>('/ad-ledger/requests/naverworks'),
  naverWorksTest: () => apiFetch<{ ok: boolean; missing?: string[] }>('/ad-ledger/requests/naverworks', { method: 'POST', ...json({}) }),
  completePlan: (id: string) => apiFetch<CompletePlan>(`/ad-ledger/requests/${encodeURIComponent(id)}/complete-plan`),
  reject: (id: string, reason: string) => apiFetch<LedgerRequest>(`/ad-ledger/requests/${encodeURIComponent(id)}/reject`, { method: 'POST', ...json({ reason }) }),
  importPreview: (posts: BoardPost[]) => apiFetch<RequestImportPreview>('/ad-ledger/requests/import/preview', { method: 'POST', ...json({ posts }) }),
  importPosts: (posts: BoardPost[]) => apiFetch<{ saved: number; already: number }>('/ad-ledger/requests/import', { method: 'POST', ...json({ posts }) }),
  async exportXlsx(ids: string[]) {
    let token: string | null = null;
    try { token = localStorage.getItem('acc_token'); } catch { token = null; }
    const res = await fetch(`${API_BASE}/ad-ledger/requests/export`, {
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
    a.href = url; a.download = match ? decodeURIComponent(match[1]) : 'ad-ledger-requests.xlsx'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

// ---- 네이버웍스 게시판 백업 읽기(브라우저) ----

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decode(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
/** html 조각 → 보이는 글 줄 목록 */
export function htmlLines(fragment: string) {
  const text = fragment
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decode(text).split('\n').map(l => l.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const SELECTED_ICON = /(formradio_selected|radio_on|checkbox_selected|check_on|checkbox_on)/;
const BOILERPLATE = /^(템플릿|템플릿수정|작성자|최근 수정자|Original author)/;

/** 글 html → 서식 칸과 그 밖의 글 줄. 서식 칸은 <h4> 제목 기준이에요. */
export function parseBoardArticle(html: string): { fields: BoardField[]; extra: string[] } {
  const start = html.search(/<div class=['"]msg['"]>/i);
  let body = start >= 0 ? html.slice(start) : html;
  body = body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<h[23][^>]*>[\s\S]*?<\/h[23]>/gi, '').replace(/<a [^>]*template[^>]*>[\s\S]*?<\/a>/gi, '');
  const parts = body.split(/<h4[^>]*>/i);
  const used = new Set<string>();
  const fields: BoardField[] = parts.slice(1).map(part => {
    const close = part.search(/<\/h4>/i);
    const head = close >= 0 ? part.slice(0, close) : '';
    const region = close >= 0 ? part.slice(close + 5) : part;
    const label = htmlLines(head).join(' ');
    const lis = [...region.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(m => m[1]);
    const options = lis.map(li => htmlLines(li).join(' ')).filter(Boolean);
    const selected = lis.filter(li => SELECTED_ICON.test(li)).map(li => htmlLines(li).join(' ')).filter(Boolean);
    const text = htmlLines(region.replace(/<li[^>]*>[\s\S]*?<\/li>/gi, '')).slice(0, 4);
    [label, ...options, ...text].forEach(t => used.add(t));
    return { label, text, options, selected };
  });
  const extra = htmlLines(body).filter(l => !used.has(l) && !BOILERPLATE.test(l)).slice(0, 80);
  return { fields, extra };
}

/** 게시판 글 목록(index.html) → [{ postId, title, date, author }] */
export function parseBoardIndex(html: string) {
  const out: Array<{ postId: string; title: string; date: string; author: string }> = [];
  for (const li of html.split(/<li[\s>]/i).slice(1)) {
    const a = li.match(/<p class=['"]subject['"]>\s*<a href=["'](\d+)\.html["']>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    const date = li.match(/<span class=['"]date['"]>([^<]*)/i)?.[1]?.trim() || '';
    const author = li.match(/<p class=['"]register['"]>\s*<span>([^<]*)/i)?.[1]?.trim() || '';
    out.push({ postId: a[1], title: htmlLines(a[2]).join(' '), date, author });
  }
  return out;
}

/**
 * 백업 zip들(전체 백업이든 articles 폴더만 압축한 것이든)에서 게시판 글을 모두 읽습니다.
 * 게시판 = 숫자 폴더 안의 index.html. 사진·첨부파일은 읽지 않아요.
 */
export async function readBoardBackupPosts(files: Blob[], onProgress?: (done: number, total: number) => void) {
  const { default: JSZip } = await import('jszip');
  const posts: BoardPost[] = [];
  let boards = 0;
  for (const file of files) {
    const zip = await JSZip.loadAsync(file);
    const indexes = Object.keys(zip.files).filter(n => /(^|\/)\d{6,}\/index\.html$/.test(n));
    for (const indexName of indexes) {
      const dir = indexName.slice(0, -'index.html'.length);
      const boardId = dir.split('/').filter(Boolean).pop() || '';
      const list = parseBoardIndex(await zip.files[indexName].async('string'));
      if (!list.length) continue;
      boards += 1;
      for (let i = 0; i < list.length; i += 1) {
        const meta = list[i];
        const f = zip.files[`${dir}${meta.postId}.html`];
        const parsed = f ? parseBoardArticle(await f.async('string')) : { fields: [], extra: [] };
        posts.push({ boardId, ...meta, ...parsed });
        if (onProgress && i % 100 === 0) onProgress(posts.length, 0);
      }
    }
  }
  return { posts, boards };
}

export type RequestFilters = { kind: '' | RequestKind; status: '' | RequestStatus; query: string; month: string };
export const emptyRequestFilters: RequestFilters = { kind: '', status: '', query: '', month: '' };

export function filterRequests(items: LedgerRequest[], f: RequestFilters) {
  const needle = f.query.trim().toLowerCase();
  return items.filter(r => {
    if (f.kind && r.kind !== f.kind) return false;
    if (f.status && r.status !== f.status) return false;
    if (f.month && !r.requestedOn.startsWith(f.month)) return false;
    if (!needle) return true;
    const p = r.payload || {};
    return [r.title, r.memo, r.requestedBy, r.handledBy, r.entryLabel, p.media, p.advertiserName, p.accountNo, p.accountName, p.recipient, p.partnerName, p.loginId, p.businessNo, p.item]
      .some(v => String(v ?? '').toLowerCase().includes(needle));
  });
}

/** 입출금 합계: 종류별 금액 합(원) */
export function fundsTotals(items: LedgerRequest[]) {
  const out: Partial<Record<FundsType, number>> = {};
  for (const r of items) {
    if (r.kind !== 'funds' || r.status === 'rejected' || !r.amount) continue;
    const t = (r.payload.type || 'other') as FundsType;
    out[t] = (out[t] || 0) + r.amount;
  }
  return out;
}

/** 한 줄 요약(목록의 내용 칸) */
export function requestSummary(r: LedgerRequest) {
  const p = r.payload || {};
  if (r.kind === 'new') return [p.media, p.advertiserName, p.accountNo, p.partnerName].filter(Boolean).join(' · ');
  if (r.kind === 'change') {
    const keys = Object.keys(p.changes || {});
    if (keys.length) return `${r.entryLabel || '장부 계정'}: ${keys.length}칸 변경`;
    return p.afterText ? `→ ${p.afterText}` : '';
  }
  if (r.kind === 'commission') return [p.recipient, p.media, p.accountName || p.accountNo, p.rate !== '' && p.rate !== undefined ? `${p.rate}%` : ''].filter(Boolean).join(' · ');
  if (r.kind === 'tax') return [p.company ? TAX_COMPANY_LABEL[p.company] : '', p.advertiserName, p.item, p.issueDate ? `작성일 ${p.issueDate}` : ''].filter(Boolean).join(' · ');
  return [FUNDS_TYPE_LABEL[(p.type || 'other') as FundsType], p.media, p.advertiserName, p.accountNo].filter(Boolean).join(' · ');
}
