// 광고계정 장부 > 요청: 네이버웍스 정산 게시판 5개(광고계정 신규신청서, 내용변경신청, 수수료지급신청서, 광고비입출금, 세금계산서)를 옮긴 것.
// 세금계산서는 발행 요청 목록만 다뤄요(실제 발행은 하지 않음).
// 요청됨 → 처리 완료 또는 반려. 신규·내용 변경·수수료 요청은 처리 완료할 때 장부에 반영합니다.
import { normalizeMedia, normalizeBusinessNo, normalizeRate, normalizeEntryInput, LEDGER_TAX_MODES, LEDGER_COMMISSION_MODES, LEDGER_STATUSES } from './adLedger.mjs';
import { mediaKeyOf } from './settlement.mjs';

export const REQUEST_KINDS = ['new', 'change', 'commission', 'funds', 'tax'];
export const REQUEST_KIND_LABEL = { new: '신규·이관', change: '내용 변경', commission: '수수료지급', funds: '광고비 입출금', tax: '세금계산서' };
export const TAX_COMPANIES = ['howtom', 'greenbasket', 'etc'];
export const TAX_COMPANY_LABEL = { howtom: '하우투엠', greenbasket: '그린바스켓', etc: '기타' };
/** 세금계산서 종류: 광고비(광고주에게 발행), 수수료(재대행사·프리랜서 수수료), 기타 */
export const TAX_TARGETS = ['ad', 'fee', 'etc'];
export const TAX_TARGET_LABEL = { ad: '광고비', fee: '수수료', etc: '기타' };
export const REQUEST_STATUSES = ['pending', 'done', 'rejected'];
export const REQUEST_STATUS_LABEL = { pending: '요청됨', done: '처리 완료', rejected: '반려' };
export const FUNDS_TYPES = ['charge', 'refund', 'deposit', 'settle', 'other'];
export const FUNDS_TYPE_LABEL = { charge: '충전', refund: '환불', deposit: '입금', settle: '정산', other: '기타' };
export const REQUEST_IMPORT_MAX = 6000;
/** 내용 변경 요청에서 바꿀 수 있는 장부 칸 */
export const CHANGE_FIELDS = ['media', 'advertiserName', 'loginId', 'accountNo', 'businessNo', 'taxMode', 'partnerId', 'commissionMode', 'commissionRecipient', 'commissionRate', 'bonusRecipient', 'bonusRate', 'status', 'memo'];

function clean(value, max = 300) {
  return String(value ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
const UUID = /^[0-9a-f-]{36}$/i;

/** "847만원(VAT 포함)", "330,000원", "3,300만원", "1억 2,000만원" → 원 단위 정수. 읽지 못하면 null. */
export function parseAmount(text) {
  const s = String(text ?? '').replace(/\s+/g, '').replace(/,/g, '');
  if (!s) return null;
  let total = 0;
  let matched = false;
  const eok = s.match(/(\d+(?:\.\d+)?)억/);
  if (eok) { total += Number(eok[1]) * 100_000_000; matched = true; }
  const man = s.match(/(\d+(?:\.\d+)?)만/);
  if (man) { total += Number(man[1]) * 10_000; matched = true; }
  if (!matched) {
    const won = s.match(/(\d+(?:\.\d+)?)(?:원|$|\(|v|V)/) || s.match(/(\d+(?:\.\d+)?)/);
    if (!won) return null;
    total = Number(won[1]);
    if (total < 1000) return null; // "5%" 같은 숫자는 금액이 아님
  } else {
    const rest = s.replace(/\d+(?:\.\d+)?억/, '').replace(/\d+(?:\.\d+)?만/, '').match(/^(\d+)원/);
    if (rest) total += Number(rest[1]);
  }
  return Number.isFinite(total) ? Math.round(total) : null;
}

export function parseVat(text) {
  const s = String(text ?? '');
  if (/별도|미포함|제외/.test(s)) return 'excluded';
  if (/포함/.test(s)) return 'included';
  return '';
}

/** 비밀번호처럼 보이는 부분과 주민등록번호를 지웁니다. */
export function scrubSecrets(text) {
  return String(text ?? '')
    .replace(/(ID\s*\/\s*PW\s*[:：]?\s*)([^\n]*)/gi, (m, head, rest) => `${head}${idOnly(rest)}`)
    .replace(/(?<!ID\s*\/\s*)((?:pw|p\/w|password|비번|비밀번호|패스워드)\s*[:：=]?\s*)\S+/gi, '$1(지움)')
    .replace(/\b(\d{6})-?([1-4])\d{6}\b/g, '$1-$2******');
}

/** "ID / PW" 칸: 아이디만 남기고 / 뒤(비밀번호)는 버립니다. */
export function idOnly(text) {
  const s = clean(text, 200);
  if (!s) return '';
  const cut = s.split(/\s*\/\s*/)[0];
  return clean(cut.replace(/(pw|p\/w|password|비번|비밀번호).*$/i, ''), 120);
}

function fundsTypeFromTitle(title) {
  const t = String(title || '');
  if (/환불/.test(t)) return 'refund';
  if (/정산|정리/.test(t)) return 'settle';
  if (/충전/.test(t)) return 'charge';
  if (/입금/.test(t)) return 'deposit';
  return 'other';
}

/** 요청 입력값 확인(새 요청·고치기). 돌려주는 값: { value: { kind, entryId, payload, memo, title, amount } } 또는 { error } */
export function normalizeRequestInput(body) {
  const b = body || {};
  const kind = REQUEST_KINDS.includes(b.kind) ? b.kind : '';
  if (!kind) return { error: '요청 종류를 골라 주세요.' };
  const p = b.payload || {};
  const entryId = clean(b.entryId, 60);
  if (entryId && !UUID.test(entryId)) return { error: '장부 계정이 올바르지 않아요.' };
  const memo = clean(b.memo, 1000);
  let payload;
  let amount = null;
  if (kind === 'new') {
    const media = normalizeMedia(p.media);
    const advertiserName = clean(p.advertiserName, 120);
    if (!media) return { error: '매체를 입력해 주세요.' };
    if (!advertiserName) return { error: '광고주 이름을 입력해 주세요.' };
    const businessNo = normalizeBusinessNo(p.businessNo);
    if (businessNo === null) return { error: '사업자등록번호는 숫자 10자리로 입력해 주세요(예: 123-45-67890).' };
    const commissionRate = normalizeRate(p.commissionRate);
    if (commissionRate === null) return { error: '수수료율은 0~100 사이 숫자로 입력해 주세요.' };
    const bonusRate = normalizeRate(p.bonusRate);
    if (bonusRate === null) return { error: '추가 수당율은 0~100 사이 숫자로 입력해 주세요.' };
    payload = {
      media, advertiserName,
      transfer: p.transfer === 'transfer' ? 'transfer' : 'new',
      loginId: clean(p.loginId, 120), accountNo: clean(p.accountNo, 60), businessNo,
      taxMode: LEDGER_TAX_MODES.includes(p.taxMode) ? p.taxMode : 'yes',
      partnerName: clean(p.partnerName, 60),
      commissionMode: LEDGER_COMMISSION_MODES.includes(p.commissionMode) ? p.commissionMode : 'none',
      commissionRecipient: clean(p.commissionRecipient, 60),
      commissionRate,
      bonusRecipient: clean(p.bonusRecipient, 60),
      bonusRate: clean(p.bonusRecipient, 60) ? bonusRate : '',
    };
  } else if (kind === 'change') {
    if (!entryId) return { error: '바꿀 장부 계정을 골라 주세요.' };
    const changes = {};
    for (const f of CHANGE_FIELDS) if (p.changes && Object.prototype.hasOwnProperty.call(p.changes, f)) changes[f] = String(p.changes[f] ?? '').slice(0, 1000);
    if (!Object.keys(changes).length) return { error: '바꿀 칸을 하나 이상 입력해 주세요.' };
    payload = { changes, reason: clean(p.reason, 500) };
  } else if (kind === 'commission') {
    const recipient = clean(p.recipient, 60);
    if (!recipient) return { error: '수수료 받는 사람을 입력해 주세요.' };
    const rate = normalizeRate(p.rate);
    if (rate === null) return { error: '수수료율은 0~100 사이 숫자로 입력해 주세요.' };
    // target: 'payee'(광고주·프리랜서 수수료, 기본) 또는 'bonus'(함께 관리 추가 수당: 내부 영업자에게 매달 계정 매출 × 율)
    payload = {
      recipient, media: normalizeMedia(p.media), accountName: clean(p.accountName, 120), accountNo: idOnly(p.accountNo),
      startMonth: clean(p.startMonth, 40), rate, payMode: p.payMode === 'personal' ? 'personal' : 'business', email: clean(p.email, 200),
      target: p.target === 'bonus' ? 'bonus' : 'payee',
    };
  } else if (kind === 'tax') {
    const advertiserName = clean(p.advertiserName, 200);
    if (!advertiserName) return { error: '세금계산서를 받을 곳(사업자명)을 입력해 주세요.' };
    const businessNo = normalizeBusinessNo(p.businessNo);
    if (businessNo === null) return { error: '사업자등록번호는 숫자 10자리로 입력해 주세요(예: 123-45-67890).' };
    const amountText = clean(p.amountText ?? p.amount, 300);
    amount = typeof p.amount === 'number' ? Math.round(p.amount) : amountText ? taxAmountOf(amountText) : null;
    if (amountText && amount !== null && amount <= 0) return { error: '금액을 다시 확인해 주세요(예: 110만원, 330,000원).' };
    payload = {
      company: TAX_COMPANIES.includes(p.company) ? p.company : 'howtom',
      billFor: TAX_TARGETS.includes(p.billFor) ? p.billFor : 'ad',
      media: normalizeMedia(p.media), advertiserName, businessNo, month: clean(p.month, 20),
      issueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(p.issueDate || '')) ? String(p.issueDate) : '', item: clean(p.item, 300),
      amountText, vat: ['included', 'excluded'].includes(p.vat) ? p.vat : '', email: clean(p.email, 200),
    };
  } else {
    const type = FUNDS_TYPES.includes(p.type) ? p.type : 'charge';
    const media = normalizeMedia(p.media);
    const advertiserName = clean(p.advertiserName, 120);
    if (!advertiserName) return { error: '광고주 이름을 입력해 주세요.' };
    const amountText = clean(p.amountText ?? p.amount, 60);
    amount = typeof p.amount === 'number' ? Math.round(p.amount) : parseAmount(amountText);
    if (!amount || amount <= 0) return { error: '금액을 입력해 주세요(예: 110만원, 330,000원).' };
    payload = {
      type, media, advertiserName, accountNo: idOnly(p.accountNo), amountText: amountText || `${amount.toLocaleString('ko-KR')}원`,
      vat: ['included', 'excluded'].includes(p.vat) ? p.vat : '',
      bank: type === 'refund' || type === 'deposit' ? clean(p.bank, 200) : '',
    };
  }
  return { value: { kind, entryId: entryId || null, payload, memo: memo || null, title: requestTitle(kind, payload), amount } };
}

/** 목록에 보일 한 줄 제목 */
export function requestTitle(kind, p) {
  const q = p || {};
  if (kind === 'new') return `${q.transfer === 'transfer' ? '이관' : '신규'} · ${[q.media, q.advertiserName].filter(Boolean).join(' · ')}`;
  if (kind === 'change') return `내용 변경 · ${Object.keys(q.changes || {}).length}칸`;
  if (kind === 'commission') return `${q.target === 'bonus' ? '추가 수당' : '수수료지급'} · ${[q.recipient, q.media, q.accountName].filter(Boolean).join(' · ')}`;
  if (kind === 'tax') return `${q.billFor === 'fee' ? '수수료 세금계산서' : '세금계산서'} · ${[q.advertiserName, q.item || q.media, taxMonthLabel(q.month)].filter(Boolean).join(' · ')}`;
  return `${FUNDS_TYPE_LABEL[q.type] || '입출금'} · ${[q.media, q.advertiserName].filter(Boolean).join(' · ')}`;
}

/** "2026-11" → "11월분", 그 밖의 글은 그대로 */
export function taxMonthLabel(month) {
  const m = String(month || '').match(/^(\d{4})-(\d{2})$/);
  return m ? `${Number(m[2])}월분` : String(month || '');
}

/** DB 행 → 화면 값 */
export function requestFromRow(r, withText = false) {
  const day = v => {
    if (!v) return '';
    if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    return String(v).slice(0, 10);
  };
  const out = {
    id: String(r.id), kind: r.kind, status: r.status, entryId: r.entry_id ? String(r.entry_id) : '',
    payload: r.payload || {}, title: r.title || '', memo: r.memo || '', amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
    requestedBy: r.requested_by || '', requestedOn: day(r.requested_on), handledBy: r.handled_by || '', handledAt: r.handled_at ?? null,
    rejectReason: r.reject_reason || '', source: r.source || 'manual', entryLabel: r.entry_label || '',
  };
  if (withText) out.originalText = r.original_text || '';
  return out;
}

/**
 * 처리 완료할 때 장부에 할 일. 돌려주는 값:
 * - { create: 장부 입력값(normalizeEntryInput 모양), partnerName }  신규
 * - { update: 장부 입력값, partnerName? }                          내용 변경·수수료
 * - { none: true }                                                 입출금, 또는 장부 계정을 고르지 않은 수수료
 * - { error }
 * entry: 지금 장부 값(entryFromRow), partners: [{id,name}]
 */
export function planRequestApply(request, entry, partners = []) {
  const p = request.payload || {};
  if (request.kind === 'funds' || request.kind === 'tax') return { none: true };
  if (request.kind === 'new') {
    const input = {
      media: p.media, advertiserName: p.advertiserName, loginId: p.loginId, accountNo: p.accountNo, businessNo: p.businessNo, taxMode: p.taxMode,
      commissionMode: p.commissionMode, commissionRecipient: p.commissionRecipient, commissionRate: p.commissionRate, status: 'active',
      bonusRecipient: p.bonusRecipient || '', bonusRate: p.bonusRate ?? '',
      memo: [p.transfer === 'transfer' ? '이관 신청으로 등록' : '', request.memo].filter(Boolean).join(' · '),
      registeredBy: request.requestedBy, registeredOn: request.requestedOn,
    };
    const checked = normalizeEntryInput(input);
    if (checked.error) return { error: checked.error };
    return { create: checked.value, partnerName: p.partnerName || '' };
  }
  if (!entry) return request.kind === 'commission' ? { none: true } : { error: '바꿀 장부 계정을 찾을 수 없어요. 지워졌는지 확인해 주세요.' };
  const base = {
    media: entry.media, advertiserName: entry.advertiserName, loginId: entry.loginId, accountNo: entry.accountNo, businessNo: entry.businessNo,
    taxMode: entry.taxMode, partnerId: entry.partnerId, commissionMode: entry.commissionMode, commissionRecipient: entry.commissionRecipient,
    commissionRate: entry.commissionRate, status: entry.status, memo: entry.memo, registeredBy: entry.registeredBy, registeredOn: entry.registeredOn,
    advertiserId: entry.advertiserId, partnerRate: entry.partnerRate, bonusRecipient: entry.bonusRecipient, bonusRate: entry.bonusRate,
  };
  let next;
  if (request.kind === 'change') {
    next = { ...base, ...(p.changes || {}) };
    if (next.partnerId && !partners.some(x => String(x.id) === String(next.partnerId))) return { error: '바꿀 영업 경로를 찾을 수 없어요.' };
    if (next.status && !LEDGER_STATUSES.includes(next.status)) next.status = base.status;
  } else if (p.target === 'bonus') {
    next = { ...base, bonusRecipient: p.recipient, bonusRate: p.rate };
  } else {
    next = { ...base, commissionMode: p.payMode === 'personal' ? 'personal' : 'business', commissionRecipient: p.recipient, commissionRate: p.rate };
  }
  const checked = normalizeEntryInput(next);
  if (checked.error) return { error: checked.error };
  return { update: checked.value };
}

// ---- 처리 완료할 때 수수료율 카드(영업 경로 율)까지 ----
const nameSquash = v => String(v || '').replace(/\s+/g, '').toLowerCase();
const rateNum = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
export const PARTNER_RATE_KINDS = ['agency', 'freelancer'];

/**
 * 처리 완료 전에 보여 줄 수수료율 카드 계획.
 * card: 수수료지급 요청의 받는 사람이 재대행사·프리랜서 카드이면, 그 사람을 이 계정의 영업 경로로 두고
 *       카드의 그 매체 율이 비었으면 채우고, 다르면 이 계정만 예외 율로 둬요.
 * newPartner: 신규 요청의 영업 경로가 처음 보는 이름(또는 구분이 미분류)이면 구분·율을 넣게 해요.
 */
export function planRequestRates(request, entry, partners = []) {
  const p = request.payload || {};
  const out = { card: null, newPartner: null };
  const byName = name => partners.find(x => nameSquash(x.name) === nameSquash(name));
  if (request.kind === 'commission' && p.target !== 'bonus' && entry && p.recipient) {
    const partner = byName(p.recipient);
    const rate = rateNum(p.rate);
    if (partner && PARTNER_RATE_KINDS.includes(partner.kind) && rate !== null) {
      const otherRoute = entry.partnerId && String(entry.partnerId) !== String(partner.id);
      const mediaKey = mediaKeyOf(entry.media);
      const field = entry.commissionMode && entry.commissionMode !== 'none' ? 'feeRate' : 'rate';
      const current = rateNum(partner.rates?.[mediaKey]?.[field]);
      out.card = {
        partnerId: String(partner.id), partnerName: partner.name, kind: partner.kind, mediaKey, field, rate, current,
        fill: current === null, exception: current !== null && current !== rate, otherRoute: Boolean(otherRoute),
        payMode: !partner.payMode && (p.payMode === 'personal' || p.payMode === 'business') ? p.payMode : '',
      };
    }
  }
  if (request.kind === 'new' && p.partnerName) {
    const partner = byName(p.partnerName);
    if (!partner || !partner.kind || partner.kind === 'unknown') {
      out.newPartner = { name: partner?.name || String(p.partnerName).trim(), exists: Boolean(partner), mediaKey: mediaKeyOf(normalizeMedia(p.media) || p.media) };
    }
  }
  return out;
}

/** 새 영업 경로 설정 입력 확인: { kind, payMode, rate, feeRate } */
export function normalizePartnerSetup(body) {
  if (!body || typeof body !== 'object') return { value: null };
  const kind = ['agency', 'freelancer', 'internal', 'unknown'].includes(body.kind) ? body.kind : 'unknown';
  const payMode = body.payMode === 'personal' || body.payMode === 'business' ? body.payMode : '';
  const one = v => {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : undefined;
  };
  const rate = one(body.rate);
  const feeRate = one(body.feeRate);
  if (rate === undefined || feeRate === undefined) return { error: '수수료율은 0~100 사이 숫자로 적어 주세요.' };
  return { value: { kind, payMode, rate, feeRate } };
}

// ---- 네이버웍스 게시판 백업 → 요청 ----
// 브라우저가 백업 zip의 글 html을 읽어 { postId, boardId, title, date, author, fields: [{ label, text, options, selected }], extra } 로 보냅니다.

const GUIDE_PREFIXES = ['사업자명은 위임일 경우', '재대행사, 프리랜서', '서비스 지급 대상', '동시관리로 인한', '매체사 계좌 입금 시', '영업자명 or 프리랜서명', '지급방식에 따라', '담당자 기재중요', '* 제목은',
  '세금계산서 발행일 지정', '블로그 / 홈페이지제작', 'VAT포함 / 별도', '기타 요청 사항'];
const isGuide = t => String(t).startsWith('* ') || GUIDE_PREFIXES.some(g => String(t).startsWith(g));

function fieldOf(post, ...prefixes) {
  return (post.fields || []).find(f => prefixes.some(pre => clean(f.label).replace(/\s+/g, '').startsWith(pre.replace(/\s+/g, ''))));
}
function textOf(f) {
  return f ? (f.text || []).map(t => clean(t, 500)).filter(t => t && !isGuide(t)) : [];
}
function firstText(post, ...prefixes) {
  return textOf(fieldOf(post, ...prefixes))[0] || '';
}
function selectedOf(post, ...prefixes) {
  const f = fieldOf(post, ...prefixes);
  return f ? (f.selected || []).map(t => clean(t, 200)).filter(Boolean) : [];
}

/** 한 글이 어떤 요청인지(서식으로 판단). 서식이 없으면 '' */
export function postKind(post) {
  if (fieldOf(post, '품목') && fieldOf(post, '작성일자')) return 'tax';
  if (fieldOf(post, '금액')) return 'funds';
  if (fieldOf(post, '수수료지급 방식', '수수료율')) return 'commission';
  if (fieldOf(post, '광고계정ID', '상품명', '신규 or 이관')) return 'new';
  return '';
}

/** 게시판 하나의 종류: 서식이 있는 글 중 가장 많은 종류, 서식 글이 없으면 내용 변경 */
export function boardKind(posts) {
  const list = posts || [];
  // 세금계산서 게시판: 글 제목 절반 이상에 "세금계산서"
  if (list.length && list.filter(p => /세금\s*계산서/.test(String(p.title || ''))).length * 2 >= list.length) return 'tax';
  const count = {};
  for (const p of posts || []) { const k = postKind(p); if (k) count[k] = (count[k] || 0) + 1; }
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  // 서식 글이 절반도 안 되면 서식 없이 쓰는 게시판(내용 변경)으로 봐요.
  return best && best[1] * 2 >= (posts || []).length ? best[0] : 'change';
}

function dateOf(text) {
  const m = String(text || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

function splitAccount(text) {
  const s = clean(text, 200);
  const parts = s.split(/\s*\/\s*/).filter(Boolean);
  if (parts.length >= 2 && /\d{5,}/.test(parts[parts.length - 1])) return { loginId: parts[0], accountNo: parts[parts.length - 1] };
  return { loginId: '', accountNo: s };
}

/** 원문: 서식 칸은 "칸: 값", 그 밖의 글은 줄 그대로. 비밀번호·주민등록번호는 지움 */
function originalTextOf(post) {
  const lines = [];
  for (const f of post.fields || []) {
    const label = clean(f.label).replace(/\s*\(ex\..*?\)/, '').replace(/\s*[:：]\s*$/, '');
    const values = [...(f.selected || []), ...textOf(f)].map(v => (/ID\s*\/?\s*PW/i.test(label) ? idOnly(v) : v));
    lines.push(`${label}: ${values.join(', ') || '-'}`);
  }
  for (const l of post.extra || []) { const t = clean(l, 500); if (t && !isGuide(t)) lines.push(t); }
  return scrubSecrets(lines.join('\n')).slice(0, 6000);
}

/** 서식이 없는 옛 글: "매체사 : 구글" 같은 줄을 칸으로 읽습니다(값을 채울 때만 쓰고 종류 판단에는 쓰지 않음). */
function pseudoFields(post) {
  const fields = [];
  for (const l of post.extra || []) {
    const m = clean(l, 500).match(/^([^:：]{2,20}?)\s*[:：]\s*(.+)$/);
    if (m) fields.push({ label: m[1], text: [m[2]], options: [], selected: [] });
  }
  return fields;
}

/** 글 하나 → 요청(옛 글은 모두 처리 완료). kind: 글의 서식 종류, 없으면 게시판 종류 */
export function boardPostToRequest(rawPost, fallbackKind = 'change') {
  const kind = fallbackKind === 'tax' ? 'tax' : postKind(rawPost) || fallbackKind;
  const post = (rawPost.fields || []).length || kind === 'change' ? rawPost : { ...rawPost, fields: pseudoFields(rawPost) };
  const title = clean(post.title, 200);
  const requestedOn = dateOf(post.date);
  const requestedBy = clean(post.author, 60);
  let payload;
  let amount = null;
  if (kind === 'new') {
    const acct = splitAccount(firstText(post, '광고계정ID'));
    const sel = selectedOf(post, '신규 or 이관');
    const tax = selectedOf(post, '세금계산서 발급')[0] || '';
    const service = selectedOf(post, '광고주 서비스');
    const commissionMode = service.includes('개인지급') ? 'personal' : service.includes('사업자지급') ? 'business' : 'none';
    payload = {
      media: normalizeMedia(firstText(post, '상품명')),
      transfer: sel.includes('이관') ? 'transfer' : sel.includes('신규') ? 'new' : '',
      advertiserName: firstText(post, '광고주 계정명', '광고주 사업자명'),
      loginId: acct.loginId, accountNo: acct.accountNo, businessNo: '',
      taxMode: /^yes$/i.test(tax) ? 'yes' : /^no$/i.test(tax) ? 'no' : tax === '위임' ? 'delegated' : '',
      partnerName: firstText(post, '담당자(영업자)', '담당자'),
      commissionMode, commissionRecipient: selectedOf(post, '영업자 수수료지급')[0] || '', commissionRate: '',
      service: [...service, ...textOf(fieldOf(post, '광고주 서비스'))].slice(0, 6),
    };
  } else if (kind === 'commission') {
    const pay = selectedOf(post, '수수료지급 방식')[0] || '';
    const rate = normalizeRate(firstText(post, '수수료율'));
    payload = {
      recipient: firstText(post, '담당자명'), media: normalizeMedia(firstText(post, '매체사')), accountName: firstText(post, '계정명'),
      accountNo: idOnly(firstText(post, '계정ID')), startMonth: firstText(post, '수수료지급 시작월'),
      rate: rate === null ? '' : rate, payMode: /개인|프리랜서/.test(pay) ? 'personal' : /사업자/.test(pay) ? 'business' : '',
      email: firstText(post, '수수료정산'),
    };
  } else if (kind === 'tax') {
    payload = taxPayloadFromPost(post, title);
    amount = payload.amountText ? taxAmountOf(payload.amountText) : null;
  } else if (kind === 'funds') {
    const amountText = firstText(post, '금액');
    amount = parseAmount(amountText);
    payload = {
      type: fundsTypeFromTitle(title), media: normalizeMedia(firstText(post, '매체사').replace(/애드\s*이피션시|adefficiency/gi, '').replace(/_/g, ' ').trim()), advertiserName: firstText(post, '광고주명'),
      accountNo: idOnly(firstText(post, 'ID / PW', 'ID/PW', '계정')), amountText, vat: parseVat(amountText), bank: scrubSecrets(firstText(post, '은행')),
    };
  } else {
    const lines = (post.extra || []).map(l => clean(l, 500)).filter(Boolean);
    const arrow = lines.findIndex(l => /^(->|→|=>|아래로)/.test(l) || /->|→/.test(l));
    let before = '';
    let after = '';
    if (arrow >= 0) {
      const [l, r] = lines[arrow].split(/\s*(?:->|→)\s*/);
      before = l && l.includes('/') ? l : (lines.slice(0, arrow).reverse().find(x => x.includes(' / ')) || '');
      after = r && r.includes('/') ? r : (lines.slice(arrow + 1).find(x => x.includes(' / ')) || '');
    }
    payload = { changes: {}, beforeText: scrubSecrets(before), afterText: scrubSecrets(after) };
  }
  const t = title || requestTitle(kind, payload);
  return { kind, payload, title: t, amount, requestedBy, requestedOn, postId: clean(post.postId, 40), originalText: originalTextOf(rawPost) };
}

const TAX_MEDIA = /(?<![가-힣A-Za-z])(메타|페이스북|인스타그램|구글|유튜브|네이버|카카오모먼트|카카오|모비온|틱톡|당근|토스|크리테오|애드이피션시|데이블|타불라|GFA|검색광고)(?![가-힣A-Za-z])/i;
/** 세금계산서 게시판 글: 제목 "[하우투엠] 아토모스 10월 모비온 수수료 세금계산서 발행요청" + 본문의 "칸: 값" 줄 */
export function taxPayloadFromPost(post, title) {
  const t = clean(title, 200);
  const head = (t.match(/^\[([^\]]+)\]/) || [])[1] || '';
  const company = /그린|안나/.test(head) ? 'greenbasket' : 'howtom';
  const item = textOf(fieldOf(post, '품목')).join(', ').slice(0, 300);
  const billFor = /수수료/.test(t) && !/대행\s*수수료/.test(t) ? 'fee' : 'ad';
  const mediaWord = (t.match(TAX_MEDIA) || item.match(TAX_MEDIA) || [])[1] || '';
  const monthNum = (t.match(/(\d{1,2})\s*월/) || [])[1] || '';
  let name = t.replace(/^\[[^\]]*\]\s*/, '')
    .replace(/\d{1,2}\s*월분?/g, ' ').replace(TAX_MEDIA, ' ')
    .replace(/수수료|세금\s*계산서|발행\s*요청|발급\s*요청|발행|발급|요청|사업자|건/g, ' ')
    .replace(/[_]+/g, ' ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const nameField = textOf(fieldOf(post, '사업자명', '상호', '광고주명', '업체명', '공급받는자')).join(', ');
  if (nameField) name = nameField;
  const note = textOf(fieldOf(post, '추가내용')).join('\n').slice(0, 2000);
  const bizText = firstText(post, '사업자등록번호', '사업자번호', '등록번호') || (note.match(/\d{3}-\d{2}-\d{5}/) || [])[0] || '';
  const businessNo = normalizeBusinessNo(bizText) || '';
  const amountLines = textOf(fieldOf(post, '금액', '공급가액', '합계', '발행금액', '청구금액'));
  const amountText = amountLines.join(' / ').slice(0, 300);
  const issueDate = dateOf(textOf(fieldOf(post, '작성일자'))[0] || '');
  const yearOf = String(post.date || '').match(/(\d{4})/);
  let month = '';
  if (monthNum) {
    const d = dateOf(post.date);
    let year = yearOf ? Number(yearOf[1]) : 0;
    // 1월에 "12월" 요청이면 지난해
    if (year && d && Number(d.slice(5, 7)) < Number(monthNum)) year -= 1;
    month = year ? `${year}-${String(monthNum).padStart(2, '0')}` : `${monthNum}월`;
  }
  return {
    company, billFor, media: normalizeMedia(mediaWord), advertiserName: clean(name, 200) || '(이름 없음)', businessNo, month, issueDate, item,
    amountText, vat: parseVat(amountText), email: (note.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/) || [])[0] || firstText(post, '이메일', '메일'),
    note: scrubSecrets(note),
  };
}

/** 세금계산서 금액 칸: 한 줄이면 그 금액, 여러 사업자 줄이면 줄마다 읽은 금액의 합(하나라도 못 읽으면 null) */
export function taxAmountOf(amountText) {
  amountText = String(amountText || '').normalize('NFKC');
  const lines = String(amountText || '').split(/\s*\/\s*(?=[^\s/]*\s*[:：]|\d)|\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length <= 1) return parseAmount(amountText);
  let sum = 0;
  for (const l of lines) { const v = parseAmount(l.replace(/^[^:：]*[:：]/, '')); if (!v) return null; sum += v; }
  return sum;
}

/** 게시판들 → 요청 목록. posts: 브라우저가 보낸 글(boardId 포함). 같은 글 번호는 한 번만. */
export function boardPostsToRequests(posts) {
  const byBoard = new Map();
  for (const p of posts || []) {
    const b = String(p.boardId || '');
    if (!byBoard.has(b)) byBoard.set(b, []);
    byBoard.get(b).push(p);
  }
  const seen = new Set();
  const out = [];
  for (const list of byBoard.values()) {
    const kind = boardKind(list);
    for (const p of list) {
      const id = clean(p.postId, 40);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(boardPostToRequest(p, kind));
      if (out.length >= REQUEST_IMPORT_MAX) return out;
    }
  }
  return out;
}

/** 요청 엑셀 표 */
export function requestExportTable(items) {
  const head = ['종류', '세부', '상태', '제목', '매체', '광고주', '계정 아이디', '금액(원)', 'VAT', '요청한 사람', '요청일', '처리한 사람', '처리일', '메모'];
  const safe = v => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
  const day = v => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');
  const rows = (items || []).map(r => {
    const p = r.payload || {};
    return [
      REQUEST_KIND_LABEL[r.kind] || r.kind,
      r.kind === 'funds' ? (FUNDS_TYPE_LABEL[p.type] || '') : r.kind === 'tax' ? [TAX_COMPANY_LABEL[p.company] || '', TAX_TARGET_LABEL[p.billFor] || '', taxMonthLabel(p.month)].filter(Boolean).join(' · ') : r.kind === 'new' ? (p.transfer === 'transfer' ? '이관' : p.transfer === 'new' ? '신규' : '') : '',
      REQUEST_STATUS_LABEL[r.status] || r.status, r.title, p.media || '', p.advertiserName || p.accountName || '', p.accountNo || '',
      r.amount ?? '', p.vat === 'included' ? '포함' : p.vat === 'excluded' ? '별도' : '', r.requestedBy, r.requestedOn, r.handledBy, day(r.handledAt), r.memo,
    ].map(safe);
  });
  return [head, ...rows];
}
