// 성과 보기 > 보고서 > 데일리 보고: 광고주마다 정해 둔 모양으로 카톡에 붙여넣을 보고 문구를 만듭니다.
// 숫자는 대시보드와 같은 daily_metrics를 읽고, 문구 조립은 화면(src/utils/dailyReportText.ts)에서 합니다.
// '보고 완료'를 누르면 보낸 문구를 남기고 업무 > 보고 체크의 오늘 칸을 체크합니다.
import { isDate } from './reportChecks.mjs';

export const DAILY_REPORT_METRICS = ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'dbCount', 'cpa', 'purchases', 'revenue', 'roas'];
export const DAILY_REPORT_MAX_DAYS = 31;
export const DAILY_REPORT_TEXT_MAX = 5000;
const LINE_MAX = 500;
export const DAILY_REPORT_TEMPLATE_MAX = 3000;
/** 직접 쓰는 서식의 누적 기간 최대 길이 */
export const DAILY_REPORT_CUMULATIVE_MAX_DAYS = 400;
/** 항목(차종 등)을 어떤 이름으로 나눌지 */
export const DAILY_REPORT_LEVELS = ['campaign', 'adgroup', 'ad'];

/** 테이블. db/schema.sql에도 같은 내용이 있고, 서버가 처음 쓸 때 한 번 더 확인합니다(전부 IF NOT EXISTS). */
export const DAILY_REPORT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS daily_report_settings (
  advertiser_id UUID PRIMARY KEY REFERENCES advertisers(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS daily_report_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  data_from DATE NOT NULL,
  data_to DATE NOT NULL,
  message TEXT NOT NULL,
  completed_by TEXT,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, report_date)
);
`;

export function shiftDate(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

/** 보고 기간 확인. 문제가 있으면 { error }, 아니면 비교 기간·읽을 범위까지 돌려줍니다. */
export function dailyReportRange(from, to, today) {
  if (!isDate(from) || !isDate(to)) return { error: '보고할 날짜를 확인해 주세요.' };
  if (from > to) return { error: '시작일이 종료일보다 늦어요.' };
  if (to > today) return { error: '아직 오지 않은 날짜는 보고할 수 없어요.' };
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
  if (days > DAILY_REPORT_MAX_DAYS) return { error: `한 번에 ${DAILY_REPORT_MAX_DAYS}일까지 보고할 수 있어요.` };
  const prevFrom = shiftDate(from, -days);
  const prevTo = shiftDate(from, -1);
  const monthFrom = `${to.slice(0, 7)}-01`;
  return { from, to, days, prevFrom, prevTo, monthFrom, readFrom: prevFrom < monthFrom ? prevFrom : monthFrom };
}

const cleanLines = (value) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '');
const metricList = (value) => [...new Set((Array.isArray(value) ? value : []).filter(k => DAILY_REPORT_METRICS.includes(k)))];

/** 저장할 설정 정리. 모르는 항목은 버리고, 지표 순서는 고른 순서를 지킵니다. */
export function normalizeDailyReportSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    greeting: cleanLines(s.greeting).slice(0, LINE_MAX),
    closing: cleanLines(s.closing).slice(0, LINE_MAX),
    metrics: metricList(s.metrics),
    channelMetrics: metricList(s.channelMetrics),
    hiddenChannels: [...new Set((Array.isArray(s.hiddenChannels) ? s.hiddenChannels : []).map(c => String(c)).filter(c => /^[a-z_]{1,30}$/.test(c)))].slice(0, 20),
    showCompare: s.showCompare !== false,
    showChannels: s.showChannels !== false,
    showMonth: s.showMonth !== false,
    useTemplate: s.useTemplate === true,
    template: cleanLines(s.template).slice(0, DAILY_REPORT_TEMPLATE_MAX),
    cumulativeFrom: isDate(s.cumulativeFrom) ? s.cumulativeFrom : '',
    itemLevel: DAILY_REPORT_LEVELS.includes(s.itemLevel) ? s.itemLevel : 'adgroup',
    items: (Array.isArray(s.items) ? s.items : [])
      .map(i => ({ label: cleanLines(i?.label).replace(/\n/g, ' ').trim().slice(0, 40), keywords: cleanLines(i?.keywords).replace(/\n/g, ' ').trim().slice(0, 200) }))
      .filter(i => i.label).slice(0, 30),
  };
}

/** 누적 시작일. 비었거나 보고일보다 늦으면 이번 달 1일, 너무 오래됐으면 최대 길이로 맞춥니다. */
export function dailyReportCumulativeFrom(value, range) {
  if (!isDate(value) || value > range.from) return range.monthFrom;
  const oldest = shiftDate(range.to, 1 - DAILY_REPORT_CUMULATIVE_MAX_DAYS);
  return value < oldest ? oldest : value;
}

export function normalizeDailyReportText(value) {
  return cleanLines(value).trim().slice(0, DAILY_REPORT_TEXT_MAX);
}

/** 한국 날짜 date가 끝나는 시각(다음 날 0시)의 밀리초 */
const kstDayEnd = (date) => Date.parse(`${shiftDate(date, 1)}T00:00:00+09:00`);

/**
 * 보내기 전에 알려 줄 매체 데이터 문제.
 * accounts: [{ channel, lastSyncedAt, error }] 연결된 광고 매체, rows: 날짜·매체별 성과
 */
export function dailyReportWarnings({ accounts, rows, from, to }) {
  const out = [];
  for (const a of accounts) {
    const synced = a.lastSyncedAt ? new Date(a.lastSyncedAt).getTime() : 0;
    if (a.error) { out.push({ channel: a.channel, kind: 'error' }); continue; }
    if (!synced || synced < kstDayEnd(to)) { out.push({ channel: a.channel, kind: 'early', at: synced ? new Date(synced).toISOString() : null }); continue; }
    const have = new Set(rows.filter(r => r.channel === a.channel).map(r => r.date));
    let missing = 0;
    for (let d = from; d <= to; d = shiftDate(d, 1)) if (!have.has(d)) missing++;
    if (missing) out.push({ channel: a.channel, kind: 'missing', days: missing });
  }
  const unconfirmed = rows.filter(r => r.date >= from && r.date <= to).reduce((n, r) => n + (Number(r.unconfirmed) || 0), 0);
  if (unconfirmed > 0) out.push({ channel: '', kind: 'unconfirmed', count: unconfirmed });
  return out;
}
