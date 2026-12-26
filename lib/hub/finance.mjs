/**
 * lib/hub/finance.mjs – 2단계 통합 원장·사업별 손익의 계산(순수 함수)
 *
 * - 원본은 바꾸지 않고 읽기만 합니다: 업무 > 정산(마감한 달의 계산 결과), 업무 > 지출요청(완료한 건), 수동 입력.
 * - 원본 한 건 → 원장 줄(source_system + source_ref 가 같으면 한 줄). 원본이 바뀌면 초안은 고치고, 확정한 줄은 조정 줄을 더합니다.
 * - 손익은 확정한 줄만 셉니다. 초안은 '확정 전'으로 따로 보여 줍니다.
 * - 공통비 배분은 하지 않습니다(대표님 결정 2026-12-26): 사업별 공헌이익 + 법인 공통비만 보여 줘요.
 */
import crypto from 'node:crypto';

export const FINANCE_SOURCES = ['ad_settlement', 'expense_request', 'sales_sheet', 'manual'];
export const FINANCE_STATUSES = ['draft', 'confirmed', 'void'];

/** 계정과목(관리 회계용). direction 이 정해져 있어요. */
export const FINANCE_ACCOUNTS = {
  ad_agency_fee: { label: '광고대행 수수료', direction: 'revenue' },
  car_commission: { label: '하우투카 상담 수수료', direction: 'revenue' },
  product_sales: { label: '상품 매출', direction: 'revenue' },
  other_revenue: { label: '기타 매출', direction: 'revenue' },
  partner_commission: { label: '영업 경로 지급 수수료', direction: 'cost' },
  advertiser_commission: { label: '광고주 지급 수수료', direction: 'cost' },
  sales_allowance: { label: '영업수당', direction: 'cost' },
  expense: { label: '경비(지출요청)', direction: 'cost' },
  cost_of_goods: { label: '상품 원가', direction: 'cost' },
  sales_fee: { label: '판매·결제 수수료', direction: 'cost' },
  other_cost: { label: '기타 비용', direction: 'cost' },
};
export const FINANCE_SOURCE_LABEL = { ad_settlement: '회사 업무 > 정산', expense_request: '회사 업무 > 지출요청', sales_sheet: '스마트스토어 매출 시트', manual: '직접 입력' };
export const REVIEW_LABEL = {
  source_changed: '원본이 바뀌어 조정 줄을 만들었어요',
  source_removed: '원본이 취소되어 되돌리는 조정 줄을 만들었어요',
  settlement_reopened: '정산 마감이 풀렸어요(다시 마감하면 맞춰요)',
  entity_missing: '법인을 정해 주세요(기타 지출)',
  moved_from_closed: '마감한 달 대신 다음 달에 넣었어요',
};
/** 지출요청 회사 → 법인·사업. 기타는 법인을 정하지 않습니다(확정 전에 사람이 고름). */
export const EXPENSE_COMPANY_MAP = {
  howtom: { entity: 'howtom', unit: null },
  greenbasket: { entity: 'anna', unit: 'gb' },
  etc: { entity: null, unit: null },
};

const won = n => Math.round(Number(n) || 0);
const clip = (v, max) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
export const validPeriod = v => (/^20\d{2}-(0[1-9]|1[0-2])$/.test(String(v || '')) ? String(v) : '');

export function nextPeriod(period) {
  const [y, m] = period.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
export function lastDayOf(period) {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
/** 기간 목록(포함). 최대 36개월 */
export function periodsBetween(from, to) {
  const out = [];
  let p = from;
  while (p <= to && out.length < 36) { out.push(p); p = nextPeriod(p); }
  return out;
}
/** 한국 시간 'YYYY-MM' */
export function kstPeriodOf(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 7);
}
function kstDateOf(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 원본 값의 지문. 같으면 다시 가져와도 아무것도 바꾸지 않아요. */
export function hashOf(e) {
  const key = [e.legalEntityCode ?? '', e.unitCode ?? '', e.period, e.direction, e.account, e.supply, e.vat, e.counterparty ?? '', e.memo ?? '', e.occurredOn ?? ''].join('|');
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
}
function desired(fields) {
  const e = { vat: 0, ...fields };
  e.supply = won(e.supply); e.vat = won(e.vat); e.total = e.supply + e.vat;
  e.hash = hashOf(e);
  return e;
}

/**
 * 마감한 정산 한 달(업무 > 정산의 계산 결과) → 원장 줄(하우투엠 · HOWTOM AD).
 * - 매출: 매체별 하우투엠 수수료(순매출). 매출보고 엑셀의 매체별 '수수료' 칸과 같은 반올림.
 * - 비용: 받는 곳별 수수료 지급(사업자 공급가 / 개인 지급총액), 사람별 영업수당(추가 수당 포함).
 */
export function entriesFromSettlement(month, computed) {
  const period = validPeriod(month);
  if (!period || !computed?.report) return [];
  const base = { legalEntityCode: 'howtom', unitCode: 'ad', period, occurredOn: lastDayOf(period), sourceSystem: 'ad_settlement' };
  const out = [];
  for (const m of computed.report.byMedia || []) {
    const supply = won(m.net);
    if (!supply) continue;
    out.push(desired({ ...base, sourceRef: `${period}:fee:${m.media}`, direction: 'revenue', account: 'ad_agency_fee', supply, vat: won(m.vat),
      counterparty: '상위 대행사', memo: `${m.media} 광고비 ${won(m.amount).toLocaleString('ko-KR')}원의 하우투엠 수수료` }));
  }
  for (const p of computed.payouts || []) {
    const business = p.mode === 'business';
    const supply = won(business ? p.supply : p.gross);
    if (!supply) continue;
    out.push(desired({ ...base, sourceRef: `${period}:payout:${p.mode}:${p.name}`, direction: 'cost', account: p.kindLabel === '광고주 지급' ? 'advertiser_commission' : 'partner_commission',
      supply, vat: business ? won(p.vat) : 0, counterparty: clip(p.name, 120),
      memo: `${p.kindLabel || ''} · ${business ? '사업자' : '개인(3.3% 원천징수 전 금액)'}`.replace(/^ · /, '') }));
  }
  for (const a of computed.allowances || []) {
    const supply = won(a.total);
    if (!supply) continue;
    out.push(desired({ ...base, sourceRef: `${period}:allowance:${a.name}`, direction: 'cost', account: 'sales_allowance', supply, vat: 0,
      counterparty: clip(a.name, 120), memo: a.bonus ? `영업수당(함께 관리 수당 ${won(a.bonus).toLocaleString('ko-KR')}원 포함)` : '영업수당' }));
  }
  return out;
}

/** 정산 계산 결과의 합계(대조용): 원장 줄 합계가 매출보고·수수료정산·영업수당 엑셀과 같은지 봅니다. */
export function settlementTotals(computed) {
  const byMedia = computed?.report?.byMedia || [];
  return {
    revenue: byMedia.reduce((s, m) => s + won(m.net), 0),
    payouts: (computed?.payouts || []).reduce((s, p) => s + won(p.mode === 'business' ? p.supply : p.gross), 0),
    allowances: (computed?.allowances || []).reduce((s, a) => s + won(a.total), 0),
  };
}

/** 시트 칸 값 → 원 단위 숫자. '-'·빈칸은 0, 글자는 null. */
export function sheetWon(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  const t = String(v ?? '').replace(/[\s₩원,]/g, '');
  if (t === '' || t === '-') return 0;
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Math.round(Number(t));
}

/**
 * 스마트스토어 매출 시트(그린바스켓_매출 YYYYMM, 탭 '월매출내역')를 이름표로 읽습니다. 칸 위치가 바뀌어도 이름표만 같으면 됩니다.
 * - 매출: A열 '월간 총 매출' 줄의 값
 * - 상품 원가: '▼ 지출①' 아래 첫 '합계' 줄의 값
 * - 판매·결제 수수료: '▼ 지출②' 아래 첫 '합계' 줄의 값
 * - 확인용: '순매출' = 매출 − 원가 − 수수료 인지 봅니다(다르면 가져오지 않음).
 * 값은 이름표가 있는 줄에서 이름표 오른쪽(A~D열)의 첫 숫자입니다. 시트에 적힌 대로 부가세 포함 금액입니다.
 */
export function parseSalesSheet(rows) {
  const norm = v => String(v ?? '').replace(/\s+/g, '');
  const valueOf = row => {
    for (let c = 1; c < Math.min(row.length, 4); c += 1) {
      if (row[c] === '' || row[c] === null || row[c] === undefined) continue;
      const n = sheetWon(row[c]);
      if (n !== null) return n;
    }
    return null;
  };
  const out = { revenue: null, cogs: null, fees: null, net: null, problems: [] };
  let section = '';
  for (const row of rows || []) {
    if (!Array.isArray(row) || !row.length) continue;
    const a = norm(row[0]);
    if (a.startsWith('▼지출①')) { section = 'cogs'; continue; }
    if (a.startsWith('▼지출②')) { section = 'fees'; continue; }
    if (a.startsWith('▼')) { section = ''; continue; }
    if (a === '월간총매출' && out.revenue === null) out.revenue = valueOf(row);
    else if (a === '합계' && section === 'cogs' && out.cogs === null) { out.cogs = valueOf(row); section = ''; }
    else if (a === '합계' && section === 'fees' && out.fees === null) { out.fees = valueOf(row); section = ''; }
    else if (a === '순매출' && out.net === null) out.net = valueOf(row);
  }
  if (out.revenue === null) out.problems.push("'월간 총 매출' 줄을 찾지 못했어요.");
  if (out.cogs === null) out.problems.push("'지출①' 아래 '합계' 줄을 찾지 못했어요.");
  if (out.fees === null) out.problems.push("'지출②' 아래 '합계' 줄을 찾지 못했어요.");
  if (!out.problems.length && out.net !== null && out.revenue - out.cogs - out.fees !== out.net) {
    out.problems.push(`순매출(${out.net.toLocaleString('ko-KR')}원)이 매출 − 원가 − 수수료(${(out.revenue - out.cogs - out.fees).toLocaleString('ko-KR')}원)와 달라요.`);
  }
  out.ok = out.problems.length === 0;
  return out;
}

/** 읽은 시트 한 달 → 원장 줄(안나앤컴퍼니 · 그린바스켓). 부가세를 나누지 않고 시트 금액(부가세 포함) 그대로 둡니다. */
export function entriesFromSalesSheet(period, parsed, { sheetName = '' } = {}) {
  const p = validPeriod(period);
  if (!p || !parsed?.ok) return [];
  const base = { legalEntityCode: 'anna', unitCode: 'gb', period: p, occurredOn: lastDayOf(p), sourceSystem: 'sales_sheet', counterparty: '스마트스토어' };
  const memo = what => clip(`${what} · 매출 시트${sheetName ? `(${sheetName})` : ''} 금액, 부가세 포함`, 300);
  const out = [];
  if (parsed.revenue) out.push(desired({ ...base, sourceRef: `${p}:gb:revenue`, direction: 'revenue', account: 'product_sales', supply: parsed.revenue, memo: memo('월간 총 매출') }));
  if (parsed.cogs) out.push(desired({ ...base, sourceRef: `${p}:gb:cogs`, direction: 'cost', account: 'cost_of_goods', supply: parsed.cogs, memo: memo('거래처 원가(지출①)') }));
  if (parsed.fees) out.push(desired({ ...base, sourceRef: `${p}:gb:fees`, direction: 'cost', account: 'sales_fee', supply: parsed.fees, memo: memo('수수료(지출②)') }));
  return out;
}

/**
 * 지출요청 한 건 → 원장 줄(비용). 완료하지 않았거나 금액이 없으면 null(+ 이유).
 * 금액은 요청에 적힌 금액을 그대로 쓰고 부가세를 따로 나누지 않아요(요청서에 부가세 구분 칸이 없음).
 */
export function entryFromExpense(e) {
  if (!e || e.deleted) return { entry: null, reason: 'deleted' };
  if (e.status !== 'done') return { entry: null, reason: 'not_done' };
  const amount = e.amount === null || e.amount === undefined ? null : Number(e.amount);
  if (!amount) return { entry: null, reason: 'no_amount' };
  const map = EXPENSE_COMPANY_MAP[e.company] || EXPENSE_COMPANY_MAP.etc;
  const when = e.handledAt || e.dueOn || e.requestedOn || e.createdAt;
  const period = kstPeriodOf(String(when).length === 10 ? `${when}T00:00:00+09:00` : when);
  if (!period) return { entry: null, reason: 'no_date' };
  const entry = desired({
    legalEntityCode: map.entity, unitCode: map.unit, period, occurredOn: kstDateOf(String(when).length === 10 ? `${when}T00:00:00+09:00` : when),
    sourceSystem: 'expense_request', sourceRef: String(e.id), direction: 'cost', account: 'expense', supply: amount, vat: 0,
    counterparty: clip(String(e.payee || '').split('\n')[0], 120), memo: clip(e.title, 200),
  });
  if (!map.entity) entry.needsReview = 'entity_missing';
  return { entry, reason: '' };
}

/** 직접 입력 줄 확인 */
export function normalizeManualEntry(body, { units = [] } = {}) {
  const b = body || {};
  const account = String(b.account || '');
  const def = FINANCE_ACCOUNTS[account];
  if (!def) return { error: '계정과목을 골라 주세요.' };
  const period = validPeriod(b.period);
  if (!period) return { error: '어느 달의 줄인지 골라 주세요(예: 2026-12).' };
  const entity = String(b.legalEntityCode || '');
  if (!['howtom', 'anna'].includes(entity)) return { error: '법인을 골라 주세요(하우투엠 또는 안나앤컴퍼니).' };
  const unitCode = b.unitCode ? String(b.unitCode) : null;
  if (unitCode) {
    const u = units.find(x => x.code === unitCode);
    if (!u) return { error: '없는 사업이에요.' };
    if (u.entity !== entity) return { error: `${u.name}은(는) ${entity === 'howtom' ? '안나앤컴퍼니' : '하우투엠'} 사업이에요. 법인을 확인해 주세요.` };
  }
  const toInt = v => { const s = String(v ?? '').replace(/[,\s원₩]/g, ''); if (s === '') return 0; const n = Number(s); return Number.isInteger(n) && Math.abs(n) < 1e13 ? n : NaN; };
  const supply = toInt(b.supply); const vat = toInt(b.vat);
  if (Number.isNaN(supply) || Number.isNaN(vat)) return { error: '금액은 원 단위 정수로 적어 주세요.' };
  if (!supply && !vat) return { error: '공급가를 적어 주세요.' };
  const occurredOn = /^\d{4}-\d{2}-\d{2}$/.test(String(b.occurredOn || '')) ? String(b.occurredOn) : null;
  if (occurredOn && occurredOn.slice(0, 7) !== period) return { error: '날짜가 고른 달과 달라요.' };
  const adjusts = b.adjustsEntryId && /^[0-9a-f-]{36}$/i.test(String(b.adjustsEntryId)) ? String(b.adjustsEntryId) : null;
  return { value: { legalEntityCode: entity, unitCode, period, occurredOn, direction: def.direction, account, supply, vat, total: supply + vat,
    counterparty: clip(b.counterparty, 120), memo: clip(b.memo, 300), adjustsEntryId: adjusts } };
}

const isUserVoided = row => row.status === 'void' && Boolean(row.voidedBy);
const baseRefOf = ref => String(ref).split('~adj~')[0];

/**
 * 원본에서 원하는 줄(want)과 지금 원장 줄(rows)을 견줘 할 일을 정합니다.
 * - scopeRefs: 이번에 맞출 원본 범위의 기본 ref 목록(원하는 줄이 없으면 '원본 취소'로 봄)
 * - isClosed(entity, period): 마감한 달인지
 * - mode 'reopen': 정산 마감이 풀린 경우 — 초안만 무효로, 확정 줄은 '확인 필요' 표시만(조정 줄은 다시 마감할 때)
 * 반환: [{ op: 'insert'|'update'|'void'|'flag'|'unflag', ... }]
 */
export function planSync({ want = [], rows = [], scopeRefs = [], isClosed = () => false, mode = 'sync', now = '' } = {}) {
  const ops = [];
  const wantByRef = new Map(want.map(w => [w.sourceRef, w]));
  const refs = new Set([...scopeRefs, ...want.map(w => w.sourceRef)]);
  const rowsByBase = new Map();
  for (const r of rows) {
    const b = baseRefOf(r.sourceRef);
    if (!rowsByBase.has(b)) rowsByBase.set(b, []);
    rowsByBase.get(b).push(r);
  }
  const openPeriodFrom = (entity, period) => {
    let p = period;
    for (let i = 0; i < 60 && entity && isClosed(entity, p); i += 1) p = nextPeriod(p);
    return p;
  };
  for (const ref of refs) {
    const w = wantByRef.get(ref) || null;
    const group = rowsByBase.get(ref) || [];
    const base = group.find(r => r.sourceRef === ref) || null;
    const adjs = group.filter(r => r.sourceRef !== ref);
    if (base && isUserVoided(base)) continue; // 사람이 뺀 줄은 다시 넣지 않아요.
    const baseClosed = base ? isClosed(base.legalEntityCode, base.period) : false;

    if (mode === 'reopen') {
      if (base?.status === 'draft' && !baseClosed) ops.push({ op: 'void', id: base.id, reason: 'settlement_reopened' });
      for (const a of adjs) if (a.status === 'draft' && !isClosed(a.legalEntityCode, a.period)) ops.push({ op: 'void', id: a.id, reason: 'settlement_reopened' });
      if (base?.status === 'confirmed') ops.push({ op: 'flag', id: base.id, review: 'settlement_reopened' });
      continue;
    }

    if (!base) {
      if (!w) continue;
      const period = openPeriodFrom(w.legalEntityCode, w.period);
      const moved = period !== w.period;
      ops.push({ op: 'insert', entry: { ...w, period, originalPeriod: moved ? w.period : null, occurredOn: moved ? null : w.occurredOn,
        needsReview: w.needsReview || (moved ? 'moved_from_closed' : null) } });
      continue;
    }
    // 초안(또는 원본이 돌아와서 되살릴 무효 줄)은 그대로 고칩니다. 마감한 달이 아니면.
    if ((base.status === 'draft' || base.status === 'void') && !baseClosed) {
      if (!w) {
        if (base.status === 'draft') ops.push({ op: 'void', id: base.id, reason: 'source_removed' });
        continue;
      }
      // 사람이 법인·사업을 고른 줄은 그 분류를 지켜요.
      const keep = base.classifiedBy ? { legalEntityCode: base.legalEntityCode, unitCode: base.unitCode } : {};
      const next = { ...w, ...keep };
      next.hash = w.hash;
      if (next.legalEntityCode && isClosed(next.legalEntityCode, next.period)) {
        // 원본 달이 마감됐으면 이 줄은 무효로 두고 다음 열린 달에 조정 줄로 넣어요.
        if (base.status === 'draft') ops.push({ op: 'void', id: base.id, reason: 'moved_from_closed' });
        ops.push(adjustmentOp(ref, next, [], openPeriodFrom(next.legalEntityCode, next.period), now));
        continue;
      }
      const review = keep.legalEntityCode ? null : (w.needsReview || null);
      if (base.status === 'void' || base.sourceHash !== w.hash || (base.needsReview || null) !== review) {
        ops.push({ op: 'update', id: base.id, entry: { ...next, needsReview: review }, revive: base.status === 'void' });
      }
      for (const a of adjs) if (a.status === 'draft' && !isClosed(a.legalEntityCode, a.period)) ops.push({ op: 'void', id: a.id, reason: 'source_changed' });
      continue;
    }
    // 확정한 줄(또는 마감한 달의 줄): 차이만큼 조정 줄
    const live = [base, ...adjs].filter(r => r.status === 'confirmed');
    const draftAdj = adjs.find(r => r.status === 'draft' && !isClosed(r.legalEntityCode, r.period)) || null;
    const have = { supply: live.reduce((s, r) => s + r.supply, 0), vat: live.reduce((s, r) => s + r.vat, 0) };
    const target = w ? { supply: w.supply, vat: w.vat } : { supply: 0, vat: 0 };
    const delta = { supply: target.supply - have.supply, vat: target.vat - have.vat };
    const tmpl = w || { ...base, hash: null };
    if (!delta.supply && !delta.vat) {
      if (draftAdj) ops.push({ op: 'void', id: draftAdj.id, reason: 'source_changed' });
      if (base.status === 'confirmed' && base.needsReview) ops.push({ op: 'unflag', id: base.id });
      continue;
    }
    const review = w ? 'source_changed' : 'source_removed';
    const legal = base.legalEntityCode || tmpl.legalEntityCode;
    const period = openPeriodFrom(legal, w ? (baseClosed ? base.period : w.period) : base.period);
    const adj = adjustmentOp(ref, { ...tmpl, legalEntityCode: legal, unitCode: base.classifiedBy ? base.unitCode : tmpl.unitCode, account: base.account, direction: base.direction,
      supply: delta.supply, vat: delta.vat, needsReview: review }, [], period, now, base);
    if (draftAdj) {
      if (draftAdj.supply !== delta.supply || draftAdj.vat !== delta.vat || draftAdj.period !== adj.entry.period) ops.push({ op: 'update', id: draftAdj.id, entry: adj.entry });
    } else ops.push(adj);
    if (base.status === 'confirmed' && base.needsReview !== review) ops.push({ op: 'flag', id: base.id, review });
  }
  return ops;
}

function adjustmentOp(ref, src, _unused, period, now, base = null) {
  const e = { ...src };
  e.supply = won(e.supply); e.vat = won(e.vat); e.total = e.supply + e.vat;
  const originalPeriod = src.period !== period ? src.period : (base && base.period !== period ? base.period : null);
  const entry = {
    ...e, sourceRef: `${ref}~adj~${period}`, period, occurredOn: null, originalPeriod,
    adjustsEntryId: base?.id || null, memo: clip(`조정: ${src.memo || ''}`, 300), needsReview: src.needsReview || 'moved_from_closed',
  };
  entry.hash = hashOf(entry);
  void now;
  return { op: 'insert', entry };
}

/**
 * 손익표. rows: 원장 줄(무효 제외). units: [{ code, name, entity }], entities: [{ code, name }]
 * 반환: 법인마다 { units: [{ code, name, revenue, cost, contribution, draft: {...}, accounts }], common, net, ... }, unclassified
 */
export function buildPnl(rows, { units = [], entities = [] } = {}) {
  const blank = () => ({ revenue: 0, cost: 0, contribution: 0, draftRevenue: 0, draftCost: 0, accounts: {} });
  const out = entities.map(en => ({
    code: en.code, name: en.name,
    units: units.filter(u => u.entity === en.code).map(u => ({ code: u.code, name: u.name, status: u.status || 'active', ...blank() })),
    common: { code: null, name: '공통비(배분 안 함)', ...blank() },
    total: blank(),
  }));
  const byEntity = new Map(out.map(e => [e.code, e]));
  const unclassified = { count: 0, revenue: 0, cost: 0 };
  const add = (bucket, r) => {
    const confirmed = r.status === 'confirmed';
    const amt = Number(r.supply) || 0;
    if (r.direction === 'revenue') { if (confirmed) bucket.revenue += amt; else bucket.draftRevenue += amt; }
    else if (confirmed) bucket.cost += amt; else bucket.draftCost += amt;
    if (confirmed) {
      const a = bucket.accounts[r.account] || (bucket.accounts[r.account] = { account: r.account, label: FINANCE_ACCOUNTS[r.account]?.label || r.account, direction: r.direction, amount: 0 });
      a.amount += amt;
    }
  };
  for (const r of rows) {
    if (r.status === 'void') continue;
    const en = byEntity.get(r.legalEntityCode);
    if (!en) { unclassified.count += 1; if (r.direction === 'revenue') unclassified.revenue += Number(r.supply) || 0; else unclassified.cost += Number(r.supply) || 0; continue; }
    let bucket = r.unitCode ? en.units.find(u => u.code === r.unitCode) : en.common;
    if (!bucket) { bucket = { code: r.unitCode, name: r.unitCode, ...blank() }; en.units.push(bucket); }
    add(bucket, r);
    add(en.total, r);
  }
  for (const en of out) {
    for (const b of [...en.units, en.common, en.total]) {
      b.contribution = b.revenue - b.cost;
      b.accounts = Object.values(b.accounts).sort((a, z) => (a.direction === z.direction ? z.amount - a.amount : a.direction === 'revenue' ? -1 : 1));
    }
    en.contributionSum = en.units.reduce((s, u) => s + u.contribution, 0);
    en.net = en.total.contribution; // = 사업 공헌이익 합 − 공통비
  }
  return { entities: out, unclassified };
}

/** 세무사용 엑셀: [시트 이름, 표] */
export function financeSheets({ from, to, entityName, rows, pnl }) {
  const safe = v => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
  const acct = a => FINANCE_ACCOUNTS[a]?.label || a;
  const confirmed = rows.filter(r => r.status === 'confirmed');
  const byKey = new Map();
  for (const r of confirmed) {
    const k = `${r.period}|${r.unitName || '공통'}|${r.direction}|${r.account}`;
    const x = byKey.get(k) || { period: r.period, unit: r.unitName || '공통(배분 안 함)', direction: r.direction, account: r.account, supply: 0, vat: 0, total: 0, count: 0 };
    x.supply += r.supply; x.vat += r.vat; x.total += r.total; x.count += 1;
    byKey.set(k, x);
  }
  const summary = [...byKey.values()].sort((a, b) => a.period.localeCompare(b.period) || a.unit.localeCompare(b.unit, 'ko') || (a.direction === b.direction ? 0 : a.direction === 'revenue' ? -1 : 1));
  const sheets = [];
  sheets.push(['계정과목별', [
    [`${entityName} 관리 손익 ${from === to ? from : `${from} ~ ${to}`} (확정한 줄만, 원 단위, 부가세 별도)`], [],
    ['달', '사업', '구분', '계정과목', '공급가', '부가세', '합계', '줄 수'],
    ...summary.map(x => [x.period, x.unit, x.direction === 'revenue' ? '매출' : '비용', acct(x.account), x.supply, x.vat, x.total, x.count]),
  ]]);
  const en = pnl?.entities?.[0];
  if (en) {
    sheets.push(['사업별 손익', [
      ['사업', '매출', '비용', '공헌이익', '확정 전 매출', '확정 전 비용'],
      ...en.units.map(u => [u.name, u.revenue, u.cost, u.contribution, u.draftRevenue, u.draftCost]),
      [en.common.name, 0, en.common.cost, -en.common.cost, 0, en.common.draftCost],
      ['법인 합계', en.total.revenue, en.total.cost, en.total.contribution, en.total.draftRevenue, en.total.draftCost],
    ]]);
  }
  sheets.push(['원장', [
    ['달', '날짜', '사업', '구분', '계정과목', '거래처', '내용', '공급가', '부가세', '합계', '상태', '출처', '원래 달'],
    ...rows.map(r => [r.period, r.occurredOn || '', r.unitName || '공통', r.direction === 'revenue' ? '매출' : '비용', acct(r.account), safe(r.counterparty || ''), safe(r.memo || ''),
      r.supply, r.vat, r.total, r.status === 'confirmed' ? '확정' : '확정 전', FINANCE_SOURCE_LABEL[r.sourceSystem] || r.sourceSystem, r.originalPeriod || '']),
  ]]);
  return sheets;
}

/** DB 줄 → 화면용 */
export function financeEntryFromRow(r) {
  return {
    id: String(r.id), legalEntityCode: r.legal_entity_code || null, unitCode: r.unit_code || null, period: r.period,
    occurredOn: r.occurred_on ? (r.occurred_on instanceof Date ? r.occurred_on.toISOString().slice(0, 10) : String(r.occurred_on).slice(0, 10)) : null,
    direction: r.direction, account: r.account, supply: Number(r.supply), vat: Number(r.vat), total: Number(r.total),
    counterparty: r.counterparty || '', memo: r.memo || '', sourceSystem: r.source_system, sourceRef: r.source_ref || null, sourceHash: r.source_hash || null,
    status: r.status, needsReview: r.needs_review || null, originalPeriod: r.original_period || null, adjustsEntryId: r.adjusts_entry_id ? String(r.adjusts_entry_id) : null,
    classifiedBy: r.classified_by || null, createdBy: r.created_by || '', createdAt: r.created_at, confirmedBy: r.confirmed_by || '', confirmedAt: r.confirmed_at,
    voidedBy: r.voided_by || null, voidReason: r.void_reason || null,
  };
}
