/**
 * lib/hub/dashboard/adapters.mjs – 2-2 단계: 유니버스가 이미 쓰는 표에서 읽는 칸(읽기만)
 *
 * - AD 광고 운영: daily_metrics(쇼핑몰 채널 cafe24·naver_store 제외, 기존 성과 화면과 같은 기준), report_checks
 * - CAR 상담: rentcar_leads(지금 상담 DB 화면과 같은 표)
 * - 고객: advertisers, rentcar_leads(중복 표시 제외), homepage_inquiries
 * - 직원별 업무: ad_ledger_requests·report_checks·rentcar_leads·expense_requests 의 처리자 이름, advertiser_managers
 *   (처리자는 이름 글자로 남아 있어, 같은 이름의 직원이 둘 이상이면 '확인 필요'로 표시)
 * 표가 없으면(그 기능을 안 쓰는 환경) 그 칸은 '연동 전'으로 둡니다. 숫자를 지어내지 않아요.
 */

const MISSING = new Set(['42P01', '42703']); // 표·열 없음
const STORE_EXCLUDE = `AND channel NOT IN ('cafe24','naver_store')`;
const KST_DAY = col => `(${col} AT TIME ZONE 'Asia/Seoul')::date`;

async function q(pool, sql, params) {
  try { return (await pool.query(sql, params)).rows; } catch (e) { if (MISSING.has(e?.code)) return null; throw e; }
}
const n = v => Number(v) || 0;
const asOfText = d => (d ? new Date(d).toISOString() : null);
/** 'YYYY-MM-DD' 두 날짜가 걸친 달 목록 'YYYY-MM' */
export function monthsOf(from, to) {
  const out = []; let [y, m] = from.slice(0, 7).split('-').map(Number); const [ty, tm] = to.slice(0, 7).split('-').map(Number);
  for (let i = 0; i < 24 && (y < ty || (y === ty && m <= tm)); i += 1) { out.push(`${y}-${String(m).padStart(2, '0')}`); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}

/** 처리자 이름 → 직원. 같은 이름이 둘 이상이면 ambiguous. staff: [{ key, name }] */
export function peopleRows(counts, staff, columns, sales = null) {
  const byName = new Map();
  for (const s of staff) {
    const k = String(s.name || '').trim();
    if (!k) continue;
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(s);
  }
  const rows = new Map();
  const rowFor = name => {
    const nm = String(name || '').trim();
    const match = byName.get(nm) || [];
    const key = match.length === 1 ? match[0].key : `name:${nm}`;
    if (!rows.has(key)) rows.set(key, { key, name: nm, ambiguous: match.length > 1, unknown: match.length === 0, counts: Object.fromEntries(columns.map(c => [c.key, 0])), sales: null });
    return rows.get(key);
  };
  for (const s of staff) rowFor(s.name); // 직원은 0건이어도 줄을 보여요
  for (const [col, list] of Object.entries(counts)) {
    for (const { name, count } of list || []) if (String(name || '').trim()) rowFor(name).counts[col] += n(count);
  }
  // 영업 실적(정산 마감한 달의 일반+수수료 매출). 직원 목록에 없는 이름은 실적만 있는 줄(salesOnly)로 남겨, 돈을 볼 수 있는 사람에게만 보여요.
  for (const { name, amount } of sales || []) {
    if (!String(name || '').trim()) continue;
    const r = rowFor(name);
    r.sales = (r.sales || 0) + n(amount);
  }
  for (const r of rows.values()) r.salesOnly = r.unknown && !Object.values(r.counts).some(v => v > 0) && r.sales !== null;
  return [...rows.values()]
    .filter(r => !r.unknown || Object.values(r.counts).some(v => v > 0) || r.salesOnly)
    .sort((a, b) => Object.values(b.counts).reduce((s, v) => s + v, 0) - Object.values(a.counts).reduce((s, v) => s + v, 0) || a.name.localeCompare(b.name, 'ko'));
}

export const PEOPLE_COLUMNS = [
  { key: 'requests', label: '업무요청 처리' },
  { key: 'reportChecks', label: '보고 체크' },
  { key: 'carLeads', label: '하우투카 상담 처리' },
  { key: 'expenses', label: '지출요청 처리' },
  { key: 'advertisers', label: '담당 광고주(지금)' },
];

export function createUniverseAdapters({ ownerName = () => '대표' } = {}) {
  const ad = {
    key: 'ad_metrics', name: 'HOWTOM AD 성과(매체 동기화)', unit: 'ad',
    async run({ range, pool, tenantId }) {
      const sum = async (from, to) => (await q(pool,
        `SELECT COALESCE(SUM(spend),0)::float8 AS spend, COALESCE(SUM(db_count),0)::float8 AS db, COALESCE(SUM(purchases),0)::float8 AS buys,
                COUNT(DISTINCT advertiser_id) FILTER (WHERE spend > 0)::int AS active, MAX(updated_at) AS last
           FROM daily_metrics WHERE tenant_id=$1 AND date BETWEEN $2::date AND $3::date ${STORE_EXCLUDE}`, [tenantId, from, to]))?.[0];
      const cur = await sum(range.from, range.to);
      if (!cur) return { state: 'not_connected', values: {} };
      const prev = await sum(range.prev.from, range.prev.to);
      const src = '매체 동기화(daily_metrics)';
      const values = {
        'ad.spend': { state: 'ok', value: Math.round(n(cur.spend)), compare: prev ? Math.round(n(prev.spend)) : null, source: src, asOf: asOfText(cur.last) },
        'ad.results': { state: 'ok', value: Math.round(n(cur.db) + n(cur.buys)), compare: prev ? Math.round(n(prev.db) + n(prev.buys)) : null, source: src, asOf: asOfText(cur.last), note: `DB ${Math.round(n(cur.db)).toLocaleString('ko-KR')} · 구매 ${Math.round(n(cur.buys)).toLocaleString('ko-KR')}` },
        'ad.activeAdvertisers': { state: 'ok', value: n(cur.active), compare: prev ? n(prev.active) : null, source: src, asOf: asOfText(cur.last) },
      };
      // 오늘 보고 체크 남은 광고주(기간과 상관없이 오늘 기준)
      const rc = await q(pool,
        `SELECT count(*)::int AS left FROM advertisers a WHERE a.tenant_id=$1 AND a.daily_report_check
           AND NOT EXISTS (SELECT 1 FROM report_checks c WHERE c.advertiser_id=a.id AND c.report_date=$2::date)`, [tenantId, range.today]);
      if (rc) values['ad.reportChecks'] = { state: 'ok', value: n(rc[0].left), source: '회사 업무 > 보고 체크', note: '오늘 기준' };
      return { values, note: cur.last ? `마지막 동기화 ${new Date(cur.last).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}` : '' };
    },
  };

  const car = {
    key: 'car_leads', name: '하우투카 상담 DB', unit: 'car',
    async run({ range, pool }) {
      const cnt = async (from, to) => (await q(pool,
        `SELECT count(*)::int AS leads, count(*) FILTER (WHERE status='valid')::int AS valid
           FROM rentcar_leads WHERE ${KST_DAY('created_at')} BETWEEN $1::date AND $2::date`, [from, to]))?.[0];
      const cur = await cnt(range.from, range.to);
      if (!cur) return { state: 'not_connected', values: {} };
      const prev = await cnt(range.prev.from, range.prev.to);
      const wait = await q(pool, `SELECT count(*)::int AS n FROM rentcar_leads WHERE status IN ('new','valid') AND partner_id IS NULL AND erased_at IS NULL`, []);
      const src = '하우투카 상담 DB';
      return { values: {
        'car.leads': { state: 'ok', value: cur.leads, compare: prev?.leads ?? null, source: src },
        'car.valid': { state: 'ok', value: cur.valid, compare: prev?.valid ?? null, source: src, note: "상태가 '유효'인 상담" },
        'car.unassigned': { state: 'ok', value: n(wait?.[0]?.n), source: src, note: '지금 기준(새·유효 중 업체 미배정)' },
      } };
    },
  };

  const customers = {
    key: 'customers', name: '고객 수(광고주·상담·문의)',
    async run({ range, pool, tenantId }) {
      const values = {};
      const adv = await q(pool, `SELECT count(*)::int AS total, count(*) FILTER (WHERE ${KST_DAY('created_at')} BETWEEN $2::date AND $3::date)::int AS fresh FROM advertisers WHERE tenant_id=$1`, [tenantId, range.from, range.to]);
      if (adv) values['customers.ad'] = { state: 'ok', value: adv[0].total, secondary: { label: '이 기간 신규', value: adv[0].fresh }, source: '광고주 목록' };
      const car = await q(pool, `SELECT count(*) FILTER (WHERE NOT duplicate)::int AS total, count(*) FILTER (WHERE NOT duplicate AND ${KST_DAY('created_at')} BETWEEN $1::date AND $2::date)::int AS fresh FROM rentcar_leads`, [range.from, range.to]);
      if (car) values['customers.car'] = { state: 'ok', value: car[0].total, secondary: { label: '이 기간 신규', value: car[0].fresh }, source: '하우투카 상담 DB', note: '중복 신청 표시 제외' };
      const hp = await q(pool, `SELECT count(*)::int AS total, count(*) FILTER (WHERE ${KST_DAY('created_at')} BETWEEN $1::date AND $2::date)::int AS fresh FROM homepage_inquiries`, [range.from, range.to]);
      if (hp) values['customers.homepage'] = { state: 'ok', value: hp[0].total, secondary: { label: '이 기간 신규', value: hp[0].fresh }, source: '홈페이지 문의' };
      return { values };
    },
  };

  const people = {
    key: 'people', name: '직원별 업무(처리 기록)',
    async run({ range, pool, tenantId }) {
      const staffRows = await q(pool, `SELECT id::text AS key, name FROM app_users WHERE tenant_id=$1 AND NOT is_advertiser_account AND rentcar_partner_id IS NULL AND status='active'`, [tenantId]) || [];
      const staff = [{ key: 'owner', name: String(ownerName() || '대표') }, ...staffRows];
      const by = async (sql, params) => (await q(pool, sql, params)) || [];
      const p = [tenantId, range.from, range.to];
      const counts = {
        requests: await by(`SELECT handled_by AS name, count(*)::int AS count FROM ad_ledger_requests WHERE tenant_id=$1 AND status='done' AND handled_by IS NOT NULL AND ${KST_DAY('handled_at')} BETWEEN $2::date AND $3::date GROUP BY 1`, p),
        reportChecks: await by(`SELECT checked_by AS name, count(*)::int AS count FROM report_checks WHERE tenant_id=$1 AND checked_by IS NOT NULL AND ${KST_DAY('checked_at')} BETWEEN $2::date AND $3::date GROUP BY 1`, p),
        carLeads: await by(`SELECT handled_by AS name, count(*)::int AS count FROM rentcar_leads WHERE handled_by IS NOT NULL AND ${KST_DAY('handled_at')} BETWEEN $1::date AND $2::date GROUP BY 1`, [range.from, range.to]),
        expenses: await by(`SELECT handled_by AS name, count(*)::int AS count FROM expense_requests WHERE tenant_id=$1 AND status IN ('done','rejected') AND handled_by IS NOT NULL AND ${KST_DAY('handled_at')} BETWEEN $2::date AND $3::date GROUP BY 1`, p),
      };
      const managed = await by(`SELECT u.name, count(*)::int AS count FROM advertiser_managers m JOIN app_users u ON u.id=m.user_id WHERE m.tenant_id=$1 GROUP BY u.name`, [tenantId]);
      counts.advertisers = managed;
      // 영업 실적: 이 기간에 걸친 달 중 업무 > 정산에서 마감한 달의 영업수당 표(일반 매출 + 수수료 매출)
      const months = monthsOf(range.from, range.to);
      const closed = (await q(pool, `SELECT month, result FROM settlement_months WHERE tenant_id=$1 AND status='closed' AND result IS NOT NULL AND month = ANY($2::text[]) ORDER BY month`, [tenantId, months])) || [];
      const sales = closed.flatMap(m => (m.result?.allowances || []).map(a => ({ name: a.name, amount: n(a.general) + n(a.fee) })));
      const rows = peopleRows(counts, staff, PEOPLE_COLUMNS, sales);
      const salesNote = closed.length ? `영업 실적은 정산 마감한 달(${closed.map(m => m.month).join(', ')}) 전체의 일반+수수료 매출이에요.` : '이 기간에는 정산 마감한 달이 없어 영업 실적이 비어 있어요.';
      return { people: { state: 'ok', columns: PEOPLE_COLUMNS, rows, note: `처리 기록에 남은 이름으로 셉니다. ${salesNote}` } };
    },
  };

  return [ad, car, customers, people];
}
