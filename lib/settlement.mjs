// 업무 > 정산: 상위 대행사(프로텔컴)에서 받은 월 정산 파일 → 매출보고 · 수수료정산(영업 경로·광고주 지급) · 영업수당 · 세금계산서 발행 목록.
// 금액은 모두 원 단위 공급가(부가세 제외)로 계산하고, 보여줄 때 반올림합니다.
import { normalizeMedia } from './adLedger.mjs';

/** 수수료율 표의 매체 묶음. 프로텔컴 상품 이름이나 장부 매체 이름을 이 중 하나로 맞춥니다. */
export const SETTLEMENT_MEDIA = ['네이버', 'GFA', 'advoost', '카카오키워드', '카카오모먼트', '구글', '크리테오', 'Meta', '모비온', '당근', '틱톡', 'ADN', '기타'];
export const DEFAULT_ALLOWANCE_RULES = {
  /** 이 매출 미만이면 영업수당 없음 */ minSales: 20_000_000,
  /** 이 매출 이상이면 높은 율 */ upperSales: 50_000_000,
  /** 일반 매출 율(%) */ baseRate: 3,
  /** 높은 구간 율(%): upperSales 이상일 때 minSales를 넘는 일반 매출에 */ upperRate: 4,
  /** 수수료 계정 매출 율(%) */ feeRate: 1,
  /** 광고주 수수료율이 이 값(%)을 넘는 계정은 영업수당 매출에서 뺌 */ excludeAbove: 10,
};
export const WITHHOLDING = { incomeTax: 0.03, localTaxOfIncome: 0.1 };

const clean = (v, max = 200) => String(v ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const digits = v => String(v ?? '').replace(/\D/g, '');

/** "9,018,738", "-15,580", "1,234원", 숫자 → 정수(원). 비어 있거나 숫자가 아니면 null */
export function parseWon(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  let s = String(v ?? '').replace(/[,\s원₩]/g, '');
  if (!s || s === '-') return null;
  // 회계 서식 음수: (664) → -664
  const paren = s.match(/^\((.+)\)$/);
  if (paren) s = `-${paren[1]}`;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** "2026년 11월", "2026년11월", "2026-11" → "2026-11" */
export function parseMonth(v) {
  const m = String(v ?? '').match(/(20\d{2})\s*(?:년|[-./])\s*(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}` : '';
}
export function validMonth(v) {
  return /^20\d{2}-(0[1-9]|1[0-2])$/.test(String(v || '')) ? String(v) : '';
}

/** 매체·상품 → 수수료율 표의 매체 묶음 */
export function mediaKeyOf(media, product = '') {
  const m = clean(media).toLowerCase();
  const p = clean(product).toLowerCase();
  const both = `${m} ${p}`;
  if (/gfa|glad|성과형/.test(both)) return 'GFA';
  if (/advoost|adboost|애드부스트/.test(both)) return 'advoost';
  if (/카카오|kakao/.test(both)) return /모먼트|moment/.test(both) ? '카카오모먼트' : /키워드|keyword|브랜드/.test(both) ? '카카오키워드' : '카카오모먼트';
  if (/네이버|naver|클릭초이스/.test(both)) return '네이버';
  if (/구글|google/.test(both)) return '구글';
  if (/크리테오|criteo/.test(both)) return '크리테오';
  if (/메타|meta|페이스북|facebook|인스타/.test(both)) return 'Meta';
  if (/모비온|mobon/.test(both)) return '모비온';
  if (/당근|모비데이즈|daangn/.test(both)) return '당근';
  if (/틱톡|tiktok/.test(both)) return '틱톡';
  if (/adn|아크로스/.test(both)) return 'ADN';
  return '기타';
}

// ---- 파일 읽기: 브라우저가 엑셀(xls/xlsx/html/csv)을 표(행 배열)로 바꿔 보냅니다 ----

function findHeader(rows, need) {
  for (let i = 0; i < Math.min(rows.length, 40); i += 1) {
    const cells = (rows[i] || []).map(c => clean(c));
    if (need.every(n => cells.some(c => c === n || c.replace(/\s/g, '') === n.replace(/\s/g, '')))) {
      const idx = name => cells.findIndex(c => c === name || c.replace(/\s/g, '') === name.replace(/\s/g, ''));
      return { at: i, idx };
    }
  }
  return null;
}

/**
 * 프로텔컴 파일 하나 → { kind: 'spend'|'rates'|'tax'|'', month, items|rates }
 * - spend(정산): 매체 · 상품 · 광고주 · 계정 · 광고금액 · 부가세
 * - rates(수수료정산): 상품 · 매출 · 공급가액 → 하우투엠이 받는 상품별 수수료율(%)
 * - tax(세금계산서 위임): 매체명 · 광고명 · ID · 계정명 · 공급가 · 부가세 · 합계
 */
export function parseProtelcomTable(rows) {
  // 탭으로 나뉜 글을 한 칸으로 읽은 경우(텍스트 파일)는 탭으로 다시 나눕니다.
  const table = (rows || []).map(r => (Array.isArray(r) ? (r.length === 1 && /\t/.test(String(r[0])) ? String(r[0]).split('\t') : r) : []));
  const monthOf = cells => cells.map(parseMonth).find(Boolean) || '';
  let h = findHeader(table, ['매체', '상품', '광고주', '계정', '광고금액']);
  if (h) {
    const c = { media: h.idx('매체'), product: h.idx('상품'), adv: h.idx('광고주'), acct: h.idx('계정'), amount: h.idx('광고금액'), vat: h.idx('부가세'), day: h.idx('매출일') };
    const items = [];
    let month = '';
    for (const r of table.slice(h.at + 1)) {
      const amount = parseWon(r[c.amount]);
      if (amount === null || !clean(r[c.acct]) && !clean(r[c.adv])) continue;
      month = month || parseMonth(r[c.day]) || monthOf(r);
      items.push({
        media: clean(r[c.media], 40), product: clean(r[c.product], 60), advertiserName: clean(r[c.adv], 120), accountNo: clean(r[c.acct], 60),
        amount, vat: c.vat >= 0 ? (parseWon(r[c.vat]) ?? 0) : Math.round(amount / 10),
      });
    }
    return { kind: 'spend', month, items };
  }
  h = findHeader(table, ['상품', '매출', '공급가액']);
  if (h) {
    const c = { media: h.idx('매체'), product: h.idx('상품'), sales: h.idx('매출'), supply: h.idx('공급가액'), month: h.idx('매출월') };
    const rates = {};
    const lines = [];
    let month = '';
    for (const r of table.slice(h.at + 1)) {
      const sales = parseWon(r[c.sales]);
      if (!sales || !clean(r[c.product])) continue;
      // 프로텔컴 파일은 머리줄에 "수수료율" 칸이 있지만 값 칸이 빠져 있어 칸이 한 칸씩 당겨집니다.
      // 매출 뒤의 숫자 중 바로 다음 숫자가 그 10%(부가세)인 값을 공급가액으로 봅니다.
      const after = r.slice(c.sales + 1).map(parseWon).filter(n => n !== null);
      let supply = null;
      for (let i = 0; i + 1 < after.length; i += 1) {
        if (after[i] !== 0 && Math.abs(after[i + 1] - after[i] * 0.1) <= Math.max(2, Math.abs(after[i]) * 0.002)) { supply = after[i]; break; }
      }
      if (supply === null) supply = parseWon(r[c.supply]);
      if (supply === null) continue;
      month = month || parseMonth(r[c.month]) || monthOf(r);
      const rate = Math.round((supply / sales) * 100 * 100) / 100;
      rates[clean(r[c.product], 60)] = rate;
      lines.push({ media: clean(r[c.media], 40), product: clean(r[c.product], 60), sales, supply, rate });
    }
    return { kind: 'rates', month, rates, lines };
  }
  h = findHeader(table, ['ID', '계정명', '공급가', '부가세']);
  if (h) {
    const c = { media: h.idx('매체명'), product: h.idx('광고명'), acct: h.idx('ID'), name: h.idx('계정명'), supply: h.idx('공급가'), vat: h.idx('부가세'), total: h.idx('합계'), day: h.idx('날짜'), note: h.idx('비고') };
    const items = [];
    let month = '';
    for (const r of table.slice(h.at + 1)) {
      const supply = parseWon(r[c.supply]);
      if (supply === null || !clean(r[c.acct])) continue;
      month = month || parseMonth(r[c.day]) || monthOf(r);
      const vat = parseWon(r[c.vat]) ?? 0;
      items.push({
        media: clean(r[c.media], 40), product: clean(r[c.product], 60), accountNo: clean(r[c.acct], 60), accountName: clean(r[c.name], 120),
        supply, vat, total: parseWon(r[c.total]) ?? supply + vat, memo: c.note >= 0 ? clean(r[c.note], 200) : '',
      });
    }
    return { kind: 'tax', month, items };
  }
  return { kind: '', month: '', items: [] };
}

/**
 * 애드이피션시 통합 정산내역서(엑셀의 모든 시트) → { kind: 'adeff', month, items }
 * - "계정상세" 시트: 매체 · ID · 광고주명 · 광고비 · 구글(KIP인정금액) · 수수료율 · 수수료
 * - 하우투엠이 받는 수수료는 파일의 "수수료" 금액을 그대로 씁니다(구글은 KIP 인정금액 기준이라 광고비 × 율과 다름).
 * - 달은 "정산서" 시트의 "2026년 11월"·집행 기간에서 읽어요.
 */
export function parseAdEfficiencyWorkbook(sheets) {
  const list = (sheets || []).map(sh => ({ name: clean(sh?.name, 60), rows: Array.isArray(sh?.rows) ? sh.rows.map(r => (Array.isArray(r) ? r : [])) : [] }));
  let month = '';
  for (const sh of list) {
    for (const r of sh.rows.slice(0, 30)) { month = r.map(parseMonth).find(Boolean) || ''; if (month) break; }
    if (month) break;
  }
  for (const sh of list) {
    const h = findHeader(sh.rows, ['매체', 'ID', '광고주명', '광고비', '수수료']);
    if (!h) continue;
    const kipAt = sh.rows[h.at].findIndex(c => /KIP|인정/.test(clean(c)));
    const c = { media: h.idx('매체'), acct: h.idx('ID'), adv: h.idx('광고주명'), amount: h.idx('광고비'), rate: h.idx('수수료율'), fee: h.idx('수수료'), note: h.idx('비고'), kip: kipAt };
    const items = [];
    for (const r of sh.rows.slice(h.at + 1)) {
      const media = clean(r[c.media], 40);
      if (!media || /^(total|합\s*계|소\s*계)$/i.test(media)) continue;
      const amount = parseWon(r[c.amount]);
      if (amount === null) continue;
      // 수수료 칸의 "-"는 0원(KIP 인정금액이 0인 계정)
      const fee = parseWon(r[c.fee]) ?? 0;
      const kip = c.kip >= 0 ? parseWon(r[c.kip]) : null;
      const rateText = clean(r[c.rate], 20);
      const rateNum = Number(rateText.replace(/[%\s]/g, ''));
      const listedRate = !rateText || !Number.isFinite(rateNum) ? null : /%/.test(rateText) || rateNum > 1 ? rateNum : rateNum * 100;
      const memo = ['애드이피션시', kip !== null ? `KIP 인정 ${kip.toLocaleString('ko-KR')}원` : '', listedRate !== null ? `파일 율 ${Math.round(listedRate * 100) / 100}%` : '', c.note >= 0 ? clean(r[c.note], 100) : '']
        .filter(Boolean).join(' · ');
      items.push({
        media, product: media, advertiserName: clean(r[c.adv], 120), accountNo: clean(r[c.acct], 60),
        amount, vat: Math.round(amount / 10), houseFee: fee,
        houseRate: amount ? Math.round((fee / amount) * 100 * 100) / 100 : (listedRate ?? 0), memo,
      });
    }
    return { kind: 'adeff', month, items, sheet: sh.name };
  }
  return { kind: '', month, items: [] };
}

// ---- 계산 ----

/** 정산 줄 → 장부 계정. 계정 아이디(숫자만 견줌)가 같은 줄 중 매체 묶음이 맞는 줄을 먼저 고릅니다. */
export function matchEntry(item, entries) {
  const want = digits(item.accountNo) || clean(item.accountNo).toLowerCase();
  if (!want) return null;
  const same = entries.filter(e => {
    const id = digits(e.accountNo) || clean(e.accountNo).toLowerCase();
    return id && id === want;
  });
  if (!same.length) return null;
  const key = mediaKeyOf(item.media, item.product);
  const byMedia = same.filter(e => sameMediaGroup(mediaKeyOf(e.media), key));
  const pool = byMedia.length ? byMedia : same;
  return pool.find(e => e.status !== 'stopped') || pool[0];
}
function sameMediaGroup(a, b) {
  if (a === b) return true;
  const kakao = k => k === '카카오키워드' || k === '카카오모먼트';
  return kakao(a) && kakao(b);
}

const TEAM_OF = { agency: '재대행사', freelancer: '프리랜서', internal: '지원팀', unknown: '미지정' };
const rateOr = (v, d = null) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? d : Number(v));
const pct = (amount, rate) => (amount * (Number(rate) || 0)) / 100;

/** 하우투엠이 받는 율(%): 직접 입력한 줄의 율 → 프로텔컴 수수료정산의 상품 율 → 같은 매체 묶음의 율 */
export function houseRateFor(item, houseRates = {}) {
  const own = rateOr(item.houseRate);
  if (own !== null) return own;
  if (houseRates[item.product] !== undefined) return Number(houseRates[item.product]);
  const key = mediaKeyOf(item.media, item.product);
  const same = Object.entries(houseRates).find(([product]) => mediaKeyOf('', product) === key || mediaKeyOf(product, product) === key);
  return same ? Number(same[1]) : 0;
}

/**
 * 한 달 정산 계산(저장하지 않음).
 * month: { month, houseRates, rules, items: [정산 줄], taxItems }
 * entries: 장부 계정(entryFromRow 모양, partnerRate 포함), partners: [{ id, name, kind, rates: { 매체: { rate, feeRate } }, payMode }]
 */
export function computeSettlement(month, entries = [], partners = []) {
  const rules = { ...DEFAULT_ALLOWANCE_RULES, ...(month.rules || {}) };
  const partnerById = new Map(partners.map(p => [String(p.id), p]));
  const partnerByName = new Map(partners.map(p => [p.name.toLowerCase(), p]));
  const entryById = new Map(entries.map(e => [String(e.id), e]));
  const rows = [];
  const unmatched = [];
  for (const item of month.items || []) {
    const entry = (item.entryId && entryById.get(String(item.entryId))) || matchEntry(item, entries);
    const key = mediaKeyOf(item.media, item.product);
    const houseRate = houseRateFor(item, month.houseRates);
    // 애드이피션시처럼 받는 수수료 금액이 파일에 있으면 그 금액을 그대로 씁니다.
    const hasFee = item.houseFee !== null && item.houseFee !== undefined && Number.isFinite(Number(item.houseFee));
    const net = hasFee ? Number(item.houseFee) : pct(item.amount, houseRate);
    const partner = entry?.partnerId ? partnerById.get(String(entry.partnerId)) : (item.ownerName ? partnerByName.get(item.ownerName.toLowerCase()) : null);
    const kind = partner?.kind || (entry ? 'unknown' : 'unknown');
    // 추가 수당이 있는 계정도 수수료 계정이에요(예: 아토모스/수 + 이선훈 1%).
    const isFee = Boolean(entry && ((entry.commissionMode && entry.commissionMode !== 'none') || entry.bonusRecipient)) || Boolean(item.isFee);
    const owner = partner?.name || item.ownerName || '';
    const team = owner ? TEAM_OF[kind] || '미지정' : '미지정';
    // 영업 경로(재대행사·프리랜서)에 주는 수수료
    let partnerRate = null;
    let partnerPay = 0;
    if (partner && (kind === 'agency' || kind === 'freelancer')) {
      const table = (partner.rates || {})[key] || {};
      partnerRate = rateOr(entry?.partnerRate, isFee ? rateOr(table.feeRate, rateOr(table.rate)) : rateOr(table.rate));
      partnerPay = partnerRate === null ? 0 : pct(item.amount, partnerRate);
    }
    // 광고주(또는 지정한 사람)에게 개인·사업자로 주는 수수료
    let payee = null;
    // "X 수수료지급"(fee): X가 내부 영업자면 영업수당, 아니고 장부에 지급 율이 있으면 X에게 주는 수수료(예: 프리랜서 김민영 8%)
    const feeRecipient = entry?.commissionMode === 'fee' && entry.commissionRecipient ? partnerByName.get(entry.commissionRecipient.toLowerCase()) : null;
    const feeAsPayee = entry?.commissionMode === 'fee' && entry.commissionRecipient && feeRecipient?.kind !== 'internal' && rateOr(entry.commissionRate) !== null;
    if (entry && entry.commissionRecipient && (entry.commissionMode === 'personal' || entry.commissionMode === 'business' || feeAsPayee)) {
      const rate = rateOr(entry.commissionRate);
      const mode = feeAsPayee ? (feeRecipient?.payMode === 'business' ? 'business' : 'personal') : entry.commissionMode;
      payee = { name: entry.commissionRecipient, mode, rate, pay: rate === null ? 0 : pct(item.amount, rate) };
    }
    // 영업수당: 내부 영업자 담당 계정은 그 사람, "X 수수료지급" 계정은 X(수수료 매출)
    let salesPerson = '';
    let salesType = '';
    const advertiserRate = payee?.rate ?? null;
    if (kind === 'internal' && owner) { salesPerson = owner; salesType = isFee ? 'fee' : 'general'; }
    else if (entry?.commissionMode === 'fee' && entry.commissionRecipient && !feeAsPayee) { salesPerson = entry.commissionRecipient; salesType = 'fee'; }
    else if (item.salesPerson) { salesPerson = item.salesPerson; salesType = item.isFee ? 'fee' : 'general'; }
    // 추가 수당(함께 관리): 기준 없이 매달 그 계정 매출 × 율
    const bonusRate = entry?.bonusRecipient ? rateOr(entry.bonusRate, 1) : null;
    const bonus = entry?.bonusRecipient ? { name: entry.bonusRecipient, rate: bonusRate, pay: pct(item.amount, bonusRate) } : null;
    // 같은 사람이 이 계정 수수료 매출로 영업수당에 또 잡히지 않게
    if (bonus && salesType === 'fee' && salesPerson && salesPerson.replace(/\s+/g, '') === bonus.name.replace(/\s+/g, '')) { salesPerson = ''; salesType = ''; }
    const excluded = advertiserRate !== null && advertiserRate > rules.excludeAbove;
    const row = {
      id: item.id || '', source: item.source || 'protelcom', media: item.media, product: item.product, mediaKey: key,
      advertiserName: item.advertiserName, accountNo: item.accountNo, amount: item.amount, vat: item.vat ?? 0,
      entryId: entry?.id || '', entryLabel: entry ? [entry.media, entry.advertiserName].filter(Boolean).join(' · ') : '',
      owner, team, isFee, houseRate, net, partnerRate, partnerPay, payee, bonus, salesPerson, salesType: excluded ? '' : salesType, salesExcluded: excluded && Boolean(salesType),
      memo: item.memo || '', hasFee,
    };
    rows.push(row);
    if (!entry && row.source !== 'manual') unmatched.push(row);
  }
  // 확인할 점: 율이 없어서 0원으로 계산된 줄, 구분을 정하지 않은 영업 경로
  const warnings = [];
  const seen = new Set();
  const warn = (key, text) => { if (!seen.has(key)) { seen.add(key); warnings.push(text); } };
  for (const r of rows) {
    const partner = r.owner ? partnerByName.get(r.owner.toLowerCase()) : null;
    if (partner && (partner.kind === 'unknown' || !partner.kind)) warn(`kind|${partner.name}`, `영업 경로 "${partner.name}"의 구분(대대행사·내부 영업자·프리랜서)을 정해 주세요.`);
    if (partner && (partner.kind === 'agency' || partner.kind === 'freelancer') && r.partnerRate === null) warn(`rate|${partner.name}|${r.mediaKey}|${r.isFee}`, `${partner.name}의 ${r.mediaKey}${r.isFee ? ' 수수료 계정' : ''} 수수료율이 없어요.`);
    if (r.payee && r.payee.rate === null) warn(`payee|${r.payee.name}|${r.entryId}`, `${r.advertiserName} 계정의 ${r.payee.name} 지급 수수료율이 장부에 없어요.`);
    if (!r.houseRate && !r.hasFee) warn(`house|${r.product}`, `${r.product}의 하우투엠 수수료율을 모르겠어요(프로텔컴 수수료정산 파일을 올려 주세요).`);
  }
  // 같은 계정이 애드이피션시 파일과 직접 입력에 모두 있으면 매출이 두 번 잡혀요.
  const fromAdeff = new Set(rows.filter(r => r.source === 'adefficiency').map(r => `${r.mediaKey}|${digits(r.accountNo) || clean(r.accountNo).toLowerCase()}`));
  for (const r of rows) {
    if (r.source !== 'manual') continue;
    const k = `${r.mediaKey}|${digits(r.accountNo) || clean(r.accountNo).toLowerCase()}`;
    if (fromAdeff.has(k)) warn(`dup|${k}`, `${r.advertiserName || r.accountNo}(${r.mediaKey})이(가) 애드이피션시 파일과 직접 입력에 모두 있어요. 직접 입력 줄을 지워 주세요.`);
  }
  return {
    rows,
    unmatched,
    warnings,
    report: salesReport(rows),
    payouts: payoutList(rows, partners),
    allowances: allowanceList(rows, rules),
    tax: taxList(month.taxItems || [], entries),
    rules,
  };
}

function add(map, key, init) {
  if (!map.has(key)) map.set(key, init());
  return map.get(key);
}

/** 매출보고: 매체별(공급가·수수료·부가세·합계), 담당별(총매출·순매출·수수료지급·실순익) */
export function salesReport(rows) {
  const media = new Map();
  const owners = new Map();
  const total = { amount: 0, net: 0, paid: 0 };
  for (const r of rows) {
    const m = add(media, r.mediaKey, () => ({ media: r.mediaKey, amount: 0, net: 0 }));
    m.amount += r.amount; m.net += r.net;
    // 담당별: 내부 영업자는 사람마다, 재대행사·프리랜서는 묶어서(사람별은 수수료정산에)
    const who = r.team === '지원팀' ? r.owner : r.team;
    const o = add(owners, who, () => ({ owner: who, amount: 0, net: 0, paid: 0, byMedia: {} }));
    const paid = r.partnerPay + (r.payee?.pay || 0) + (r.bonus?.pay || 0);
    o.amount += r.amount; o.net += r.net; o.paid += paid;
    o.byMedia[r.mediaKey] = (o.byMedia[r.mediaKey] || 0) + r.amount;
    total.amount += r.amount; total.net += r.net; total.paid += paid;
  }
  const order = k => { const i = SETTLEMENT_MEDIA.indexOf(k); return i < 0 ? 99 : i; };
  return {
    byMedia: [...media.values()].sort((a, b) => order(a.media) - order(b.media)).map(m => ({ ...m, vat: m.net * 0.1, total: m.net * 1.1 })),
    byOwner: [...owners.values()].map(o => ({ ...o, profit: o.net - o.paid })).sort((a, b) => b.amount - a.amount),
    total: { ...total, profit: total.net - total.paid },
  };
}

const floor10 = n => Math.floor(n / 10) * 10;
/** 개인 지급: 소득세 3%·주민세(소득세의 10%), 각각 10원 아래 버림 */
export function withholding(gross) {
  const incomeTax = gross > 0 ? floor10(gross * WITHHOLDING.incomeTax) : 0;
  const localTax = floor10(incomeTax * WITHHOLDING.localTaxOfIncome);
  return { incomeTax, localTax, net: gross - incomeTax - localTax };
}

/** 수수료정산: 받는 사람마다 매체별 기준매출·율·지급액, 사업자는 부가세 10% 더하고 개인은 3.3% 뗌 */
export function payoutList(rows, partners = []) {
  const byName = new Map(partners.map(p => [p.name.toLowerCase(), p]));
  const payees = new Map();
  const line = (name, mode, kindLabel, label, rate, amount, pay) => {
    const p = add(payees, `${mode}|${name}`, () => ({ name, mode, kindLabel, lines: new Map(), pay: 0 }));
    const l = add(p.lines, `${label}|${rate ?? ''}`, () => ({ label, rate, base: 0, pay: 0 }));
    l.base += amount; l.pay += pay; p.pay += pay;
  };
  for (const r of rows) {
    if (r.partnerRate !== null && r.owner) {
      const partner = byName.get(r.owner.toLowerCase());
      const mode = partner?.payMode === 'personal' || (!partner?.payMode && r.team === '프리랜서') ? 'personal' : 'business';
      line(r.owner, mode, r.team, `${r.mediaKey}${r.isFee ? '_수' : ''}`, r.partnerRate, r.amount, r.partnerPay);
    }
    if (r.payee) line(r.payee.name, r.payee.mode, '광고주 지급', r.mediaKey, r.payee.rate, r.amount, r.payee.pay);
  }
  return [...payees.values()].map(p => {
    const pay = Math.round(p.pay * 100) / 100;
    const money = p.mode === 'business'
      ? { supply: pay, vat: Math.round(pay * 0.1 * 1000) / 1000, transfer: Math.round(pay * 1.1 * 1000) / 1000 }
      : (() => { const w = withholding(pay); return { gross: pay, incomeTax: w.incomeTax, localTax: w.localTax, transfer: Math.round(w.net * 100) / 100 }; })();
    return { name: p.name, mode: p.mode, kindLabel: p.kindLabel, lines: [...p.lines.values()], ...money };
  }).sort((a, b) => (a.mode === b.mode ? a.name.localeCompare(b.name, 'ko') : a.mode === 'business' ? -1 : 1));
}

/**
 * 영업수당(사람마다).
 * - 일반 매출이 upperSales 미만: 일반 × baseRate + 수수료 매출 × feeRate. 단 일반+수수료(수수료는 upperSales까지만 셈)가 minSales 미만이면 0
 * - 일반 매출이 upperSales 이상: minSales까지 baseRate, 넘는 부분 upperRate, 수수료 매출 × feeRate
 */
export function allowanceFor(general, fee, rules = DEFAULT_ALLOWANCE_RULES) {
  const r = { ...DEFAULT_ALLOWANCE_RULES, ...rules };
  const counted = general + Math.min(fee, Math.max(0, r.upperSales - general));
  if (counted < r.minSales) return { general, fee, lines: [], total: 0, note: `구간 매출 ${Math.round(counted).toLocaleString('ko-KR')}원이 ${(r.minSales / 10_000).toLocaleString('ko-KR')}만원 미만이라 없음` };
  const lines = [];
  if (general >= r.upperSales) {
    lines.push({ label: '일반 매출', base: r.minSales, rate: r.baseRate, pay: pct(r.minSales, r.baseRate) });
    lines.push({ label: `일반 매출(${(r.minSales / 10_000).toLocaleString('ko-KR')}만원 초과)`, base: general - r.minSales, rate: r.upperRate, pay: pct(general - r.minSales, r.upperRate) });
  } else {
    lines.push({ label: '일반 매출', base: general, rate: r.baseRate, pay: pct(general, r.baseRate) });
  }
  lines.push({ label: '수수료 매출', base: fee, rate: r.feeRate, pay: pct(fee, r.feeRate) });
  return { general, fee, lines, total: lines.reduce((s, l) => s + l.pay, 0), note: '' };
}

export function allowanceList(rows, rules) {
  const people = new Map();
  for (const r of rows) {
    if (!r.salesPerson) continue;
    const p = add(people, r.salesPerson, () => ({ name: r.salesPerson, general: 0, fee: 0, excluded: 0, rows: 0 }));
    p.rows += 1;
    if (r.salesType === 'fee') p.fee += r.amount; else if (r.salesType === 'general') p.general += r.amount;
  }
  for (const r of rows) if (r.salesExcluded && r.salesPerson) add(people, r.salesPerson, () => ({ name: r.salesPerson, general: 0, fee: 0, excluded: 0, rows: 0 })).excluded += r.amount;
  // 추가 수당(함께 관리): 영업수당 기준과 상관없이 율마다 한 줄씩 더해요.
  const bonus = new Map();
  for (const r of rows) {
    if (!r.bonus) continue;
    add(people, r.bonus.name, () => ({ name: r.bonus.name, general: 0, fee: 0, excluded: 0, rows: 0 }));
    const b = add(bonus, r.bonus.name, () => new Map());
    const l = add(b, String(r.bonus.rate), () => ({ label: '함께 관리 수당', base: 0, rate: r.bonus.rate, pay: 0 }));
    l.base += r.amount; l.pay += r.bonus.pay;
  }
  return [...people.values()].map(p => {
    const a = allowanceFor(p.general, p.fee, rules);
    const extra = [...(bonus.get(p.name)?.values() || [])];
    if (!extra.length) return { ...p, ...a };
    return { ...p, ...a, lines: [...a.lines, ...extra], total: a.total + extra.reduce((t, l) => t + l.pay, 0), bonus: extra.reduce((t, l) => t + l.pay, 0) };
  }).sort((a, b) => b.total - a.total);
}

/** 세금계산서 발행 목록: 위임 계정마다 공급가·세액, 장부의 사업자등록번호·광고주 */
export function taxList(items, entries) {
  return items.map(t => {
    const entry = matchEntry({ accountNo: t.accountNo, media: t.media, product: t.product }, entries);
    return {
      ...t, entryId: entry?.id || '', advertiserName: entry?.advertiserName || t.accountName, businessNo: entry?.businessNo || '',
      missing: !entry ? '장부에 없는 계정' : !entry.businessNo ? '사업자등록번호 없음' : '',
    };
  });
}

/** 엑셀 시트들: [이름, 표] */
export function settlementSheets(month, computed) {
  const safe = v => { const s = typeof v === 'number' ? v : String(v ?? ''); return typeof s === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
  const won = n => Math.round(Number(n) || 0);
  const sheets = [];
  const rep = computed.report;
  sheets.push(['매출보고', [
    [`${month.month.replace('-', '년 ')}월분 매출보고서`], [],
    ['매체', '공급가액(매출)', '수수료', '부가세', '합계'],
    ...rep.byMedia.map(m => [m.media, won(m.amount), won(m.net), won(m.vat), won(m.total)]),
    ['합계', won(rep.total.amount), won(rep.total.net), won(rep.total.net * 0.1), won(rep.total.net * 1.1)], [],
    ['담당', '총매출', '순매출', '수수료지급', '실순익'],
    ...rep.byOwner.map(o => [o.owner, won(o.amount), won(o.net), won(o.paid), won(o.profit)]),
    ['합계', won(rep.total.amount), won(rep.total.net), won(rep.total.paid), won(rep.total.profit)],
  ]]);
  const pay = computed.payouts;
  sheets.push(['수수료정산', [
    ['사업자 지급'], ['받는 곳', '구분', '공급가액', '부가세', '송금액'],
    ...pay.filter(p => p.mode === 'business').map(p => [p.name, p.kindLabel, won(p.supply), won(p.vat), won(p.transfer)]), [],
    ['개인 지급'], ['받는 사람', '구분', '지급총액', '소득세', '주민세', '송금액'],
    ...pay.filter(p => p.mode === 'personal').map(p => [p.name, p.kindLabel, won(p.gross), p.incomeTax, p.localTax, won(p.transfer)]), [],
    ['상세'], ['받는 곳', '지급구분', '기준매출', '지급기준(%)', '지급액'],
    ...pay.flatMap(p => p.lines.map(l => [p.name, l.label, won(l.base), l.rate ?? '', won(l.pay)])),
  ]]);
  sheets.push(['영업수당', [
    ['이름', '일반 매출', '수수료 매출', '제외한 매출', '구분', '정산매출', '율(%)', '수당'],
    ...computed.allowances.flatMap(a => (a.lines.length ? a.lines : [{ label: a.note, base: '', rate: '', pay: 0 }]).map((l, i) => [i ? '' : a.name, i ? '' : won(a.general), i ? '' : won(a.fee), i ? '' : won(a.excluded), l.label, l.base === '' ? '' : won(l.base), l.rate, won(l.pay)])
      .concat([['', '', '', '', '합계', '', '', won(a.total)]])),
  ]]);
  sheets.push(['세금계산서 발행', [
    ['매체', '광고명', '계정 ID', '계정명', '광고주(장부)', '사업자등록번호', '공급가', '세액', '합계', '상태', '메모'],
    ...computed.tax.map(t => [t.media, t.product, t.accountNo, t.accountName, t.advertiserName, t.businessNo, t.supply, t.vat, t.total, TAX_STATUS_LABEL[t.status] || '발행 전', t.memo || t.missing]),
  ]]);
  sheets.push(['정산 상세', [
    ['출처', '매체', '상품', '광고주', '계정', '담당', '구분', '수수료 계정', '광고금액', '하우투엠 율(%)', '순매출', '영업 경로 율(%)', '영업 경로 지급', '광고주 지급', '추가 수당', '영업수당 대상'],
    ...computed.rows.map(r => [SOURCE_LABEL[r.source] || '프로텔컴', r.media, r.product, r.advertiserName, r.accountNo, r.owner || '미지정', r.team, r.isFee ? '수' : '', r.amount, r.houseRate, won(r.net), r.partnerRate ?? '', won(r.partnerPay), r.payee ? `${r.payee.name} ${won(r.payee.pay)}` : '', r.bonus ? `${r.bonus.name} ${r.bonus.rate}% ${won(r.bonus.pay)}` : '', r.salesPerson ? `${r.salesPerson}(${r.salesType === 'fee' ? '수수료' : r.salesExcluded ? '제외' : '일반'})` : '']),
  ]]);
  return sheets.map(([name, rows]) => [name, rows.map(r => r.map(safe))]);
}

export const SOURCE_LABEL = { protelcom: '프로텔컴', adefficiency: '애드이피션시', manual: '직접 입력' };
export const TAX_STATUSES = ['pending', 'pre_issued', 'issued', 'skip'];
export const TAX_STATUS_LABEL = { pending: '발행 전', pre_issued: '선발급', issued: '발행함', skip: '발행 안 함' };

/** 영업 경로 수수료율 표 입력 확인: { 매체: { rate, feeRate } }, payMode */
export function normalizePartnerRates(body) {
  const out = {};
  const src = (body && body.rates) || {};
  for (const key of SETTLEMENT_MEDIA) {
    const v = src[key] || {};
    const rate = rateOr(v.rate);
    const feeRate = rateOr(v.feeRate);
    for (const n of [rate, feeRate]) if (n !== null && (n < 0 || n > 100)) return { error: `${key} 수수료율은 0~100 사이로 입력해 주세요.` };
    if (rate !== null || feeRate !== null) out[key] = { ...(rate !== null ? { rate } : {}), ...(feeRate !== null ? { feeRate } : {}) };
  }
  const payMode = body?.payMode === 'personal' ? 'personal' : body?.payMode === 'business' ? 'business' : '';
  return { value: { rates: out, payMode } };
}

/** 직접 입력 줄 확인(프로텔컴 파일에 없는 구글·크리테오·메타 등) */
export function normalizeManualItem(body) {
  const b = body || {};
  const media = normalizeMedia(b.media);
  if (!media) return { error: '매체를 입력해 주세요.' };
  const amount = parseWon(b.amount);
  if (amount === null) return { error: '광고금액(공급가)을 숫자로 입력해 주세요.' };
  const houseRate = rateOr(b.houseRate);
  if (houseRate === null || houseRate < 0 || houseRate > 100) return { error: '하우투엠 수수료율(%)을 0~100 사이로 입력해 주세요.' };
  return {
    value: {
      media, product: clean(b.product, 60) || media, advertiserName: clean(b.advertiserName, 120), accountNo: clean(b.accountNo, 60),
      amount, vat: parseWon(b.vat) ?? Math.round(amount / 10), houseRate, entryId: /^[0-9a-f-]{36}$/i.test(String(b.entryId || '')) ? String(b.entryId) : null,
      memo: clean(b.memo, 300),
    },
  };
}
