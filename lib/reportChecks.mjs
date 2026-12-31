// 업무 > 보고 체크: 날짜 × 광고주 일일 보고 체크표.
// 2026-12-21: 노션 "Daily 보고서 체크리스트"(2023년 3월 이후 안 씀) 대신 유니버스에 두기로 했습니다.
// 데일리 보고에서 '보고 완료'를 누르거나 시트 데일리 보고에서 시트로 보내거나 일간 광고 데이터에서 보고서를 확정하면 그날(한국 날짜) 칸이 자동으로 체크되고, 나머지는 손으로 체크합니다.

export const REPORT_CHECK_SOURCES = ['manual', 'sheet', 'kakao', 'report'];
export const REPORT_CHECK_SOURCE_LABEL = { manual: '직접 체크', sheet: '시트 보고', kakao: '카톡 보고', report: '보고서 확정' };
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const MEMO_MAX = 300;

/** 테이블·컬럼. db/schema.sql에도 같은 내용이 있고, 서버가 처음 쓸 때 한 번 더 확인합니다(전부 IF NOT EXISTS). */
export const REPORT_CHECK_SCHEMA_SQL = `
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS daily_report_check BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS report_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  checked_by TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, report_date)
);
CREATE INDEX IF NOT EXISTS idx_report_checks_tenant_date ON report_checks (tenant_id, report_date);
CREATE TABLE IF NOT EXISTS report_check_days (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  memo TEXT NOT NULL DEFAULT '',
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, report_date)
);
`;

/** 보고 체크를 쓰는 사람: 광고주 계정이 아닌 회사 직원(대표 포함). 담당 광고주가 정해진 팀원은 그 광고주 칸만 봅니다. */
export function canUseReportChecks(user) {
  return Boolean(user && !user.isAdvertiserAccount);
}
/** 체크표에 넣을 광고주(열)를 고르는 사람: 대표, 또는 전체 광고주를 맡은 직원 */
export function canChooseReportCheckAdvertisers(user) {
  if (!canUseReportChecks(user)) return false;
  return Boolean(user.isOwner || user.advertiserIds === null || user.advertiserIds === undefined);
}

export function kstDate(now = Date.now()) {
  return new Date(now + 9 * 3600000).toISOString().slice(0, 10);
}
export function isMonth(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value ?? ''));
}
export function isDate(value) {
  const s = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** 그 달의 날짜와 요일 */
export function monthDates(month) {
  if (!isMonth(month)) return [];
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    out.push({ date, weekday, weekdayLabel: WEEKDAYS[weekday], weekend: weekday === 0 || weekday === 6 });
  }
  return out;
}

export function normalizeSource(value) {
  return REPORT_CHECK_SOURCES.includes(value) ? value : 'manual';
}
export function normalizeMemo(value) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, MEMO_MAX);
}

/**
 * 화면에 보낼 체크표.
 * advertisers: [{ id, name, daily_report_check }] (요청자가 볼 수 있는 광고주만)
 * rows: report_checks 행, memos: report_check_days 행
 * 체크표 열 = 고른 광고주 + 이 달에 체크가 하나라도 있는 광고주(고르기를 풀어도 기록은 보이게)
 */
export function buildReportCheckView({ month, today, advertisers, rows, memos }) {
  const checkedIds = new Set(rows.map(r => String(r.advertiser_id)));
  const columns = advertisers
    .filter(a => a.daily_report_check || checkedIds.has(String(a.id)))
    .map(a => ({ id: String(a.id), name: a.name, included: Boolean(a.daily_report_check) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const visible = new Set(columns.map(c => c.id));
  const checks = rows
    .filter(r => visible.has(String(r.advertiser_id)))
    .map(r => ({
      advertiserId: String(r.advertiser_id),
      date: typeof r.report_date === 'string' ? r.report_date.slice(0, 10) : dateText(r.report_date),
      source: normalizeSource(r.source),
      checkedBy: r.checked_by || '',
      checkedAt: r.checked_at ? new Date(r.checked_at).toISOString() : null,
    }));
  const memoMap = {};
  for (const m of memos) {
    const d = typeof m.report_date === 'string' ? m.report_date.slice(0, 10) : dateText(m.report_date);
    if (m.memo) memoMap[d] = m.memo;
  }
  const included = columns.filter(c => c.included);
  const todayDone = included.filter(c => checks.some(k => k.advertiserId === c.id && k.date === today)).length;
  return {
    month,
    today,
    dates: monthDates(month),
    columns,
    allAdvertisers: advertisers.map(a => ({ id: String(a.id), name: a.name, included: Boolean(a.daily_report_check) })).sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    checks,
    memos: memoMap,
    todaySummary: { done: todayDone, total: included.length },
  };
}

// pg가 DATE를 JS Date(로컬 자정)로 돌려줄 때를 대비합니다.
function dateText(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return '';
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 보고 체크 한 칸 체크(이미 체크돼 있으면 그대로 둡니다).
 * includeAdvertiser: 시트 보고처럼 자동 체크면 그 광고주를 체크표 열에도 넣습니다.
 * 돌려주는 값: true = 새로 체크함, false = 이미 체크돼 있었음
 */
export async function markReportChecked(pool, { tenantId, advertiserId, date, source = 'manual', checkedBy = '', includeAdvertiser = false }) {
  if (!isDate(date)) throw new Error('날짜가 올바르지 않아요.');
  const r = await pool.query(
    `INSERT INTO report_checks (tenant_id, advertiser_id, report_date, source, checked_by)
     SELECT $1, a.id, $3::date, $4, $5 FROM advertisers a WHERE a.id = $2 AND a.tenant_id = $1
     ON CONFLICT (advertiser_id, report_date) DO NOTHING RETURNING id`,
    [tenantId, advertiserId, date, normalizeSource(source), String(checkedBy || '').slice(0, 100) || null]
  );
  if (includeAdvertiser) {
    await pool.query('UPDATE advertisers SET daily_report_check = true WHERE id = $1 AND tenant_id = $2 AND daily_report_check = false', [advertiserId, tenantId]);
  }
  return r.rows.length > 0;
}

export async function unmarkReportChecked(pool, { tenantId, advertiserId, date }) {
  if (!isDate(date)) throw new Error('날짜가 올바르지 않아요.');
  await pool.query('DELETE FROM report_checks WHERE tenant_id = $1 AND advertiser_id = $2 AND report_date = $3::date', [tenantId, advertiserId, date]);
}
