import {
  formatDailyMetric, METRIC_LABEL, METRIC_ORDER, rangeText, sumDailyReport,
  type DailyReportItem, type DailyReportMetric, type DailyReportRange, type DailyReportRow, type DailyReportSettings, type DailyReportStore, type DailyReportValues,
} from './dailyReportText';

/**
 * 데일리 보고 > 직접 쓰는 서식. 광고주가 따로 요청한 모양(차종별 성과, 광고 시작일부터 누적 등)을 글로 적어 두면
 * {광고비} 같은 칸에 숫자를 채웁니다. {항목…}이 든 줄은 항목(차종 등) 수만큼 반복됩니다.
 */
type Sums = Omit<DailyReportRow, 'channel' | 'date' | 'unconfirmed'>;
export type DailyReportName = { channel: string; name: string; current: Sums; cumulative: Sums };
export type DailyReportBreakdown = { cumulativeFrom: string; level: string; rows: DailyReportRow[]; names: DailyReportName[]; store: DailyReportStore };
export type DailyTemplateInput = { advertiserName: string; range: DailyReportRange; breakdown: DailyReportBreakdown; settings: DailyReportSettings; comment: string };

const LABEL_METRIC = new Map(METRIC_ORDER.map(k => [METRIC_LABEL[k], k]));
const TOKEN = /\{([^{}\n]+)\}/g;

/** 서식에 넣을 수 있는 칸(화면의 넣기 단추) */
export const TEMPLATE_TOKENS = [
  { title: '기본', tokens: ['광고주', '날짜', '짧은 날짜', '누적 기간', '코멘트'] },
  { title: '보고 기간 전체', tokens: METRIC_ORDER.map(k => METRIC_LABEL[k]) },
  { title: '누적 전체', tokens: METRIC_ORDER.map(k => `누적 ${METRIC_LABEL[k]}`) },
  { title: '항목별 (이 칸이 든 줄은 항목마다 반복돼요)', tokens: ['항목', ...METRIC_ORDER.map(k => `항목 ${METRIC_LABEL[k]}`)] },
  { title: '항목별 누적', tokens: METRIC_ORDER.map(k => `항목 누적 ${METRIC_LABEL[k]}`) },
  { title: '항목을 한 줄로', tokens: ['항목 한 줄', '항목 누적 한 줄'] },
];

/** 서식을 처음 켤 때 넣어 두는 예시 */
export function defaultDailyTemplate(mode: 'revenue' | 'db'): string {
  const [total, item, sum] = mode === 'db'
    ? ['광고비 {광고비} / DB {DB} / DB당 {DB당 비용}', '{항목}: {항목 DB} / DB당 {항목 DB당 비용}', '광고비 {누적 광고비} / DB {누적 DB} / DB당 {누적 DB당 비용}']
    : ['광고비 {광고비} / 구매 {구매} / ROAS {ROAS}', '{항목}: {항목 구매} / ROAS {항목 ROAS}', '광고비 {누적 광고비} / 구매 {누적 구매} / ROAS {누적 ROAS}'];
  return `안녕하세요! {광고주} 광고 일일 성과 공유드립니다!\n\n■ 전일 성과 ({짧은 날짜})\n\n${total}\n\n[항목별]\n\n${item}\n\n■ 누적 성과 ({누적 기간})\n\n${sum}\n{항목 누적 한 줄}\n\n{코멘트}`;
}

/** '20261203_리얼메타_벤츠'처럼 _로 이은 이름에서 마지막 글자 조각을 항목 후보로 뽑습니다. */
export function suggestDailyItems(names: DailyReportName[]): DailyReportItem[] {
  const labels = new Set<string>();
  for (const n of names) {
    const part = n.name.split('_').map(s => s.trim()).filter(s => s && !/^\d+$/.test(s)).pop();
    if (part) labels.add(part.slice(0, 40));
  }
  return [...labels].slice(0, 30).map(label => ({ label, keywords: '' }));
}

const keywordsOf = (item: DailyReportItem) => (item.keywords || item.label).split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
const EMPTY: Sums = { impressions: 0, clicks: 0, spend: 0, dbCount: 0, purchases: 0, revenue: 0 };
const add = (a: Sums, b: Sums): Sums => ({ impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks, spend: a.spend + b.spend, dbCount: a.dbCount + b.dbCount, purchases: a.purchases + b.purchases, revenue: a.revenue + b.revenue });

/** 이름마다 위에서부터 처음 맞는 항목 하나에만 넣습니다(두 번 세지 않게). */
export function groupDailyItems(names: DailyReportName[], items: DailyReportItem[]) {
  const groups = items.filter(i => i.label.trim()).map(i => ({ label: i.label.trim(), keys: keywordsOf(i), current: EMPTY, cumulative: EMPTY, names: [] as string[] }));
  const unmatched: DailyReportName[] = [];
  for (const n of names) {
    const lower = n.name.toLowerCase();
    const g = groups.find(x => x.keys.some(k => lower.includes(k)));
    if (!g) { unmatched.push(n); continue; }
    g.current = add(g.current, n.current); g.cumulative = add(g.cumulative, n.cumulative); g.names.push(n.name);
  }
  return { groups, unmatched };
}

const valuesOf = (s: Sums): DailyReportValues => sumDailyReport([{ ...s, channel: '', date: '1', unconfirmed: 0 }], '1', '1');
const shortDate = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const shortRange = (a: string, b: string) => (a === b ? shortDate(a) : `${shortDate(a)}~${shortDate(b)}`);
const visibleNames = (input: DailyTemplateInput) => input.breakdown.names.filter(n => !input.settings.hiddenChannels.includes(n.channel));
const visibleRows = (input: DailyTemplateInput) => input.breakdown.rows.filter(r => !input.settings.hiddenChannels.includes(r.channel));

export function buildDailyTemplateText(input: DailyTemplateInput): string {
  const { range, breakdown, settings } = input;
  const rows = visibleRows(input);
  const now = sumDailyReport(rows, range.from, range.to, breakdown.store);
  const total = sumDailyReport(rows, breakdown.cumulativeFrom, range.to, breakdown.store);
  // DB를 보고하는 서식이면 DB순, 아니면 구매순. 값이 같으면 누적이 많은 순입니다.
  const byDb = /DB/.test(settings.template) || !/구매|매출|ROAS/.test(settings.template);
  const result: DailyReportMetric = byDb ? 'dbCount' : 'purchases';
  const groups = groupDailyItems(visibleNames(input), settings.items).groups.map(g => ({ label: g.label, current: valuesOf(g.current), cumulative: valuesOf(g.cumulative) }));
  const sorted = (key: 'current' | 'cumulative') => groups
    .filter(g => (g[key].spend ?? 0) > 0 || (g[key][result] ?? 0) > 0)
    .sort((a, b) => (b[key][result] ?? 0) - (a[key][result] ?? 0) || (b.cumulative[result] ?? 0) - (a.cumulative[result] ?? 0));
  const oneLine = (key: 'current' | 'cumulative') => sorted(key).map(g => {
    const cost = byDb ? formatDailyMetric('cpa', g[key].cpa) : `ROAS ${formatDailyMetric('roas', g[key].roas)}`;
    return `${g.label} ${formatDailyMetric(result, g[key][result])}(${cost})`;
  }).join(' · ');
  const comment = input.comment.trim();

  const base: Record<string, string> = {
    광고주: input.advertiserName, 날짜: rangeText(range.from, range.to), '짧은 날짜': shortRange(range.from, range.to),
    '누적 기간': shortRange(breakdown.cumulativeFrom, range.to), 코멘트: comment, '항목 한 줄': oneLine('current'), '항목 누적 한 줄': oneLine('cumulative'),
  };
  const resolve = (token: string, group?: (typeof groups)[number]): string | null => {
    const t = token.trim().replace(/\s+/g, ' ');
    if (base[t] !== undefined) return base[t];
    if (t === '항목') return group?.label ?? null;
    const [, item, cumulative, label] = /^(항목 )?(누적 )?(.+)$/.exec(t) ?? [];
    const metric = LABEL_METRIC.get(label);
    if (!metric || (item && !group)) return null;
    const values = item && group ? (cumulative ? group.cumulative : group.current) : (cumulative ? total : now);
    return formatDailyMetric(metric, values[metric]);
  };
  const fill = (line: string, group?: (typeof groups)[number]) => line.replace(TOKEN, (whole, token: string) => resolve(token, group) ?? whole);

  const out: string[] = [];
  for (const line of settings.template.split('\n')) {
    const tokens = [...line.matchAll(TOKEN)].map(m => m[1].trim().replace(/\s+/g, ' '));
    if (tokens.some(t => t.startsWith('항목') && !t.endsWith('한 줄'))) {
      const onlyCumulative = tokens.some(t => t.startsWith('항목 누적')) && !tokens.some(t => /^항목 (?!누적)/.test(t));
      for (const g of sorted(onlyCumulative ? 'cumulative' : 'current')) out.push(fill(line, g));
    } else out.push(fill(line));
  }
  if (comment && !/\{\s*코멘트\s*\}/.test(settings.template)) out.push('', comment);
  // 빈 칸이 사라진 자리에 빈 줄이 겹치지 않게 정리합니다.
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 서식에 적었지만 유니버스가 모르는 칸 */
export function unknownTemplateTokens(template: string): string[] {
  const known = new Set(TEMPLATE_TOKENS.flatMap(g => g.tokens));
  return [...new Set([...template.matchAll(TOKEN)].map(m => m[1].trim().replace(/\s+/g, ' ')).filter(t => !known.has(t)))];
}

/** 항목별 숫자를 더해도 전체와 다를 때의 차이(보고 기간·누적). 항목을 쓰지 않는 서식이면 null */
export function dailyItemGap(input: DailyTemplateInput): { current: { spend: number; dbCount: number }; cumulative: { spend: number; dbCount: number } } | null {
  if (!/\{\s*항목/.test(input.settings.template)) return null;
  const rows = visibleRows(input);
  const { groups } = groupDailyItems(visibleNames(input), input.settings.items);
  const gap = (key: 'current' | 'cumulative', from: string) => {
    const total = sumDailyReport(rows, from, input.range.to);
    const sum = groups.reduce((s, g) => add(s, g[key]), EMPTY);
    return { spend: Math.round((total.spend ?? 0) - sum.spend), dbCount: Math.round((total.dbCount ?? 0) - sum.dbCount) };
  };
  const out = { current: gap('current', input.range.from), cumulative: gap('cumulative', input.breakdown.cumulativeFrom) };
  // 매체가 반올림해 준 값이라 몇 원 차이는 같은 것으로 봅니다.
  const off = (g: { spend: number; dbCount: number }) => Math.abs(g.spend) > 10 || g.dbCount !== 0;
  return off(out.current) || off(out.cumulative) ? out : null;
}
