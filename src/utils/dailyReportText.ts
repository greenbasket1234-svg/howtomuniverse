import { channelLabel } from './channelColors';

/** 데일리 보고(카톡 문구) 만들기. 숫자 계산과 문구 조립만 하는 순수 함수 모음입니다. */
export type DailyReportMetric = 'spend' | 'impressions' | 'clicks' | 'ctr' | 'cpc' | 'dbCount' | 'cpa' | 'purchases' | 'revenue' | 'roas';
export type DailyReportSettings = {
  greeting: string;
  closing: string;
  metrics: DailyReportMetric[];
  channelMetrics: DailyReportMetric[];
  /** 보고에서 뺄 매체(합계에서도 뺍니다) */
  hiddenChannels: string[];
  showCompare: boolean;
  showChannels: boolean;
  showMonth: boolean;
  /** 켜면 위 모양 대신 아래 서식(template)을 그대로 씁니다. dailyReportTemplate.ts */
  useTemplate: boolean;
  template: string;
  /** 누적 시작일. 비우면 이번 달 1일 */
  cumulativeFrom: string;
  itemLevel: 'campaign' | 'adgroup' | 'ad';
  /** 차종처럼 나눠 보고할 항목. keywords(쉼표로 여러 개)가 이름에 들어 있으면 그 항목입니다. */
  items: DailyReportItem[];
};
export type DailyReportItem = { label: string; keywords: string };
export type DailyReportRow = { channel: string; date: string; impressions: number; clicks: number; spend: number; dbCount: number; purchases: number; revenue: number; unconfirmed: number };
export type DailyReportRange = { from: string; to: string; days: number; prevFrom: string; prevTo: string; monthFrom: string };
export type DailyReportStore = Record<string, { value: number; source: string }> | null;
export type DailyReportWarning = { channel: string; kind: 'error' | 'early' | 'missing' | 'unconfirmed'; at?: string | null; days?: number; count?: number };
export type DailyReportInput = { advertiserName: string; range: DailyReportRange; rows: DailyReportRow[]; store: DailyReportStore; settings: DailyReportSettings; comment: string };

export const METRIC_ORDER: DailyReportMetric[] = ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'dbCount', 'cpa', 'purchases', 'revenue', 'roas'];
export const METRIC_LABEL: Record<DailyReportMetric, string> = {
  spend: '광고비', impressions: '노출', clicks: '클릭', ctr: '클릭률', cpc: '클릭당 비용', dbCount: 'DB', cpa: 'DB당 비용', purchases: '구매', revenue: '매출', roas: 'ROAS',
};

export const DEFAULT_GREETING = '안녕하세요, 하우투엠입니다.\n{날짜} {광고주} 광고 성과 보고드립니다.';
export const DEFAULT_CLOSING = '감사합니다.';

/** 저장한 설정이 없을 때: 매출로 보는 광고주는 구매·매출·ROAS, DB로 보는 광고주는 DB·DB당 비용 */
export function defaultDailyReportSettings(mode: 'revenue' | 'db'): DailyReportSettings {
  return {
    greeting: DEFAULT_GREETING,
    closing: DEFAULT_CLOSING,
    metrics: mode === 'revenue' ? ['spend', 'clicks', 'purchases', 'revenue', 'roas'] : ['spend', 'clicks', 'dbCount', 'cpa'],
    channelMetrics: mode === 'revenue' ? ['spend', 'purchases', 'roas'] : ['spend', 'dbCount', 'cpa'],
    hiddenChannels: [],
    showCompare: true,
    showChannels: true,
    showMonth: true,
    useTemplate: false,
    template: '',
    cumulativeFrom: '',
    itemLevel: 'adgroup',
    items: [],
  };
}

export type DailyReportValues = Record<DailyReportMetric, number | null>;

const ratio = (a: number, b: number, scale = 1) => (b > 0 ? (a / b) * scale : null);

/** from~to 합계. store가 있으면(자사몰 매출 기준 광고주) 매출·ROAS는 자사몰 매출이 입력된 날만으로 계산합니다. */
export function sumDailyReport(rows: DailyReportRow[], from: string, to: string, store: DailyReportStore = null): DailyReportValues {
  const t = { impressions: 0, clicks: 0, spend: 0, dbCount: 0, purchases: 0, revenue: 0 };
  let storeSpend = 0;
  for (const r of rows) {
    if (r.date < from || r.date > to) continue;
    t.impressions += r.impressions; t.clicks += r.clicks; t.spend += r.spend;
    t.dbCount += r.dbCount; t.purchases += r.purchases; t.revenue += r.revenue;
    if (store?.[r.date]) storeSpend += r.spend;
  }
  const storeDays = store ? Object.entries(store).filter(([d]) => d >= from && d <= to) : [];
  const revenue = store ? (storeDays.length ? storeDays.reduce((n, [, v]) => n + v.value, 0) : null) : t.revenue;
  return {
    spend: t.spend, impressions: t.impressions, clicks: t.clicks, dbCount: t.dbCount, purchases: t.purchases, revenue,
    ctr: ratio(t.clicks, t.impressions, 100), cpc: ratio(t.spend, t.clicks), cpa: ratio(t.spend, t.dbCount),
    roas: revenue === null ? null : ratio(revenue, store ? storeSpend : t.spend, 100),
  };
}

export function formatDailyMetric(key: DailyReportMetric, value: number | null): string {
  if (value === null) return '-';
  if (key === 'ctr') return `${value.toFixed(2)}%`;
  if (key === 'roas') return `${Math.round(value).toLocaleString('ko-KR')}%`;
  const n = Math.round(value).toLocaleString('ko-KR');
  if (key === 'impressions' || key === 'clicks') return `${n}회`;
  if (key === 'dbCount' || key === 'purchases') return `${n}건`;
  return `${n}원`;
}

/** 이전 기간과의 차이. 비교할 값이 없으면 빈 글자. 비율 지표(클릭률·ROAS)는 %p 차이입니다. */
export function formatDailyChange(key: DailyReportMetric, now: number | null, before: number | null): string {
  if (now === null || before === null) return '';
  const points = key === 'ctr' || key === 'roas';
  if (!points && before === 0) return '';
  const diff = points ? now - before : ((now - before) / before) * 100;
  const text = Math.abs(diff).toFixed(key === 'ctr' ? 2 : key === 'roas' ? 0 : 1);
  if (Number(text) === 0) return '변동 없음';
  return `${diff > 0 ? '▲' : '▼'}${Number(text).toLocaleString('ko-KR', { minimumFractionDigits: key === 'roas' ? 0 : key === 'ctr' ? 2 : 1 })}${points ? '%p' : '%'}`;
}

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
function dayText(date: string) {
  const [, m, d] = date.split('-').map(Number);
  return `${m}월 ${d}일(${WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]})`;
}
export function rangeText(from: string, to: string) {
  return from === to ? dayText(from) : `${dayText(from)} ~ ${dayText(to)}`;
}

function fill(template: string, input: DailyReportInput) {
  return template.replace(/\{광고주\}/g, input.advertiserName).replace(/\{날짜\}/g, rangeText(input.range.from, input.range.to)).trim();
}

/** 카톡에 그대로 붙여넣을 보고 문구 */
export function buildDailyReportText(input: DailyReportInput): string {
  const { range, settings, store } = input;
  const rows = input.rows.filter(r => !settings.hiddenChannels.includes(r.channel));
  const now = sumDailyReport(rows, range.from, range.to, store);
  const before = sumDailyReport(rows, range.prevFrom, range.prevTo, store);
  const hasBefore = rows.some(r => r.date >= range.prevFrom && r.date <= range.prevTo);
  const compare = settings.showCompare && hasBefore;
  const metrics = METRIC_ORDER.filter(k => settings.metrics.includes(k));
  const parts: string[] = [];

  const greeting = fill(settings.greeting, input);
  if (greeting) parts.push(greeting);

  const compareLabel = range.days === 1 ? '전일 대비' : `직전 ${range.days}일 대비`;
  parts.push([`■ 전체 성과${compare ? ` (${compareLabel})` : ''}`, ...metrics.map(k => {
    const change = compare ? formatDailyChange(k, now[k], before[k]) : '';
    return `- ${METRIC_LABEL[k]}: ${formatDailyMetric(k, now[k])}${change ? ` (${change})` : ''}`;
  })].join('\n'));

  const channelMetrics = METRIC_ORDER.filter(k => settings.channelMetrics.includes(k));
  if (settings.showChannels && channelMetrics.length) {
    const inRange = rows.filter(r => r.date >= range.from && r.date <= range.to);
    const channels = [...new Set(inRange.map(r => r.channel))]
      // 매체별 매출·ROAS는 자사몰 기준 광고주도 매체가 알려 준 값입니다.
      .map(channel => ({ channel, v: sumDailyReport(inRange.filter(r => r.channel === channel), range.from, range.to) }))
      .filter(c => (c.v.spend ?? 0) > 0 || (c.v.clicks ?? 0) > 0)
      .sort((a, b) => (b.v.spend ?? 0) - (a.v.spend ?? 0));
    if (channels.length) parts.push(['■ 매체별', ...channels.map(c =>
      `- ${channelLabel(c.channel) === 'Meta' ? '메타' : channelLabel(c.channel)}: ${channelMetrics.map(k => `${METRIC_LABEL[k]} ${formatDailyMetric(k, c.v[k])}`).join(' / ')}`)].join('\n'));
  }

  // 1일만 보고할 때 그날이 1일이면 누적이 같은 값이라 뺍니다.
  if (settings.showMonth && range.monthFrom < range.to && range.from !== range.monthFrom) {
    const month = sumDailyReport(rows, range.monthFrom, range.to, store);
    const m = Number(range.to.slice(5, 7));
    const keys = metrics.filter(k => k !== 'impressions' && k !== 'clicks' && k !== 'ctr' && k !== 'cpc');
    const list = keys.length ? keys : metrics;
    parts.push([`■ ${m}월 누적 (${m}/1~${m}/${Number(range.to.slice(8))})`, ...list.map(k => `- ${METRIC_LABEL[k]}: ${formatDailyMetric(k, month[k])}`)].join('\n'));
  }

  const comment = input.comment.trim();
  if (comment) parts.push(`■ 코멘트\n${comment}`);
  const closing = fill(settings.closing, input);
  if (closing) parts.push(closing);
  return parts.join('\n\n');
}

/** 보내기 전에 화면에 보여 줄 안내 */
export function dailyReportWarningText(w: DailyReportWarning): string {
  const name = w.channel ? channelLabel(w.channel) : '';
  if (w.kind === 'error') return `${name} 수집에 문제가 있어요. 숫자가 빠졌을 수 있으니 매체 화면과 맞춰 보세요.`;
  if (w.kind === 'early') {
    if (!w.at) return `${name} 데이터를 아직 수집하지 않았어요.`;
    const at = new Date(w.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return `${name} 마지막 수집이 ${at}이라 하루치가 다 들어오지 않았어요.`;
  }
  if (w.kind === 'missing') return `${name} 데이터가 없는 날이 ${w.days}일 있어요. 광고를 쉰 날이 아니라면 다시 수집해 주세요.`;
  return `아직 구매·DB로 나뉘지 않은 네이버 전환이 ${Math.round(w.count ?? 0)}건 있어요. 구매·DB 수에는 들어 있지 않아요.`;
}
