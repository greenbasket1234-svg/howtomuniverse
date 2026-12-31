/**
 * confirmedReports.mjs – 직원이 확정한 일간 광고 데이터 보고서
 *
 * 보고서 작성 화면(/reports)의 내용은 그 브라우저에만 저장돼서 광고주 로그인에서는 보이지 않았습니다.
 * 직원이 '광고주에게 확정'을 누르면 그 순간의 표를 서버에 남기고, 광고주 계정은 이 확정본을 보기만 합니다.
 * 같은 광고주·월·유형·기간을 다시 확정하면 예전 확정본을 새 내용으로 바꿉니다.
 */
export const CONFIRMED_REPORT_TYPES = ['lead', 'revenue', 'click', 'reach', 'integrated', 'custom'];
export const CONFIRMED_REPORT_PERIODS = ['daily', 'weekly', 'monthly'];
export const CONFIRMED_REPORT_MAX_ROWS = 400;
const FORMATS = ['number', 'currency', 'percent', 'decimal'];

/** 테이블. db/schema.sql에도 같은 내용이 있고, 서버가 처음 쓸 때 한 번 더 확인합니다(전부 IF NOT EXISTS). */
export const CONFIRMED_REPORT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS confirmed_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  report_type TEXT NOT NULL,
  period_type TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  currency TEXT NOT NULL DEFAULT 'KRW',
  rows JSONB NOT NULL,
  confirmed_by TEXT,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, month, report_type, period_type, period_start)
);
CREATE INDEX IF NOT EXISTS idx_confirmed_reports_adv ON confirmed_reports(tenant_id, advertiser_id, period_end DESC, confirmed_at DESC);
`;

const text = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const pad = (n) => String(n).padStart(2, '0');

/** 확정: 광고주 계정이 아닌 직원 중 보고서 생성 권한이 있는 사람 */
export function canConfirmReports(user) {
  return Boolean(user && !user.isAdvertiserAccount && (user.isOwner || user.permissionKeys?.includes('reports.generate')));
}

/** 보기: 광고주 계정(자기 광고주만, 범위는 서버가 따로 확인) 또는 보고서 권한이 있는 직원 */
export function canReadConfirmedReports(user) {
  if (!user) return false;
  return Boolean(user.isAdvertiserAccount || user.isOwner || user.permissionKeys?.includes('reports.view') || user.permissionKeys?.includes('reports.generate'));
}

/**
 * 화면에서 보낸 표를 저장할 모양으로 정리합니다. 모르는 항목(수식 등)은 버리고, 기간 밖 날짜의 값은 비웁니다.
 * 값이 하나도 없으면 확정하지 않습니다.
 */
export function normalizeConfirmedReport(body) {
  const month = String(body?.month ?? '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { error: '보고 월을 확인해 주세요.' };
  if (!CONFIRMED_REPORT_TYPES.includes(body?.reportType)) return { error: '보고서 유형을 확인해 주세요.' };
  if (!CONFIRMED_REPORT_PERIODS.includes(body?.periodType)) return { error: '보고 기간을 확인해 주세요.' };
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = Number(body?.fromDay), to = Number(body?.toDay);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > days || from > to) return { error: '보고 기간을 확인해 주세요.' };
  if (!Array.isArray(body?.rows) || body.rows.length > CONFIRMED_REPORT_MAX_ROWS) return { error: '보고서 내용을 확인해 주세요.' };

  const rows = body.rows.flatMap(raw => {
    const label = text(raw?.label, 120);
    if (!label || !Array.isArray(raw?.values)) return [];
    return [{
      id: text(raw.id, 160), label,
      platform: text(raw.platform, 60) || null,
      metric: text(raw.metric, 40),
      format: FORMATS.includes(raw.format) ? raw.format : 'number',
      values: Array.from({ length: days }, (_, i) => (i + 1 >= from && i + 1 <= to ? num(raw.values[i]) : null)),
      total: num(raw.total),
      emphasis: raw.emphasis === true,
      extra: raw.extra === true,
    }];
  });
  if (!rows.some(row => row.total || row.values.some(Boolean))) return { error: '입력된 값이 없어요. 데이터를 넣은 뒤 확정해 주세요.' };
  return {
    value: {
      month, reportType: body.reportType, periodType: body.periodType,
      periodStart: `${month}-${pad(from)}`, periodEnd: `${month}-${pad(to)}`,
      currency: body.currency === 'USD' ? 'USD' : 'KRW', rows,
    },
  };
}
