import { describe, expect, it } from 'vitest';
import { dailyReportRange, dailyReportWarnings, normalizeDailyReportSettings, normalizeDailyReportText } from '../../lib/dailyReport.mjs';
import { advertiserGroupsFromKeys, ADVERTISER_MENU_CATALOG } from '../data/advertiserMenu';
import { buildDailyReportText, defaultDailyReportSettings, formatDailyChange, sumDailyReport, type DailyReportRow } from '../utils/dailyReportText';

const row = (date: string, channel: string, v: Partial<DailyReportRow>): DailyReportRow => ({ date, channel, impressions: 0, clicks: 0, spend: 0, dbCount: 0, purchases: 0, revenue: 0, unconfirmed: 0, ...v });
const rows = [
  row('2026-12-01', 'meta', { spend: 100000, clicks: 100, purchases: 1, revenue: 100000 }),
  row('2026-12-21', 'meta', { spend: 100000, clicks: 200, purchases: 4, revenue: 400000 }),
  row('2026-12-22', 'meta', { spend: 150000, clicks: 300, purchases: 6, revenue: 900000 }),
  row('2026-12-22', 'naver', { spend: 50000, clicks: 50, purchases: 1, revenue: 100000 }),
];
const range = dailyReportRange('2026-12-22', '2026-12-22', '2026-12-23') as any;

describe('보고 기간', () => {
  it('비교 기간과 이번 달 시작을 함께 정해요', () => {
    expect(range).toMatchObject({ days: 1, prevFrom: '2026-12-21', prevTo: '2026-12-21', monthFrom: '2026-12-01', readFrom: '2026-12-01' });
    expect(dailyReportRange('2026-12-01', '2026-12-03', '2026-12-23')).toMatchObject({ days: 3, prevFrom: '2026-11-28', prevTo: '2026-11-30', readFrom: '2026-11-28' });
  });
  it('잘못된 기간은 막아요', () => {
    for (const [a, b] of [['2026-12-22', '2026-12-21'], ['2026-12-24', '2026-12-24'], ['2026-11-01', '2026-12-22'], ['x', '2026-12-22']]) expect(dailyReportRange(a, b, '2026-12-23').error).toBeTruthy();
  });
});

describe('카톡 문구', () => {
  const settings = defaultDailyReportSettings('revenue');
  it('전체·매체별·누적이 순서대로 나와요', () => {
    expect(buildDailyReportText({ advertiserName: '하오', range, rows, store: null, settings, comment: '소재 교체' })).toBe([
      '안녕하세요, 하우투엠입니다.', '12월 22일(화) 하오 광고 성과 보고드립니다.', '',
      '■ 전체 성과 (전일 대비)', '- 광고비: 200,000원 (▲100.0%)', '- 클릭: 350회 (▲75.0%)', '- 구매: 7건 (▲75.0%)', '- 매출: 1,000,000원 (▲150.0%)', '- ROAS: 500% (▲100%p)', '',
      '■ 매체별', '- 메타: 광고비 150,000원 / 구매 6건 / ROAS 600%', '- 네이버: 광고비 50,000원 / 구매 1건 / ROAS 200%', '',
      '■ 12월 누적 (12/1~12/22)', '- 광고비: 400,000원', '- 구매: 12건', '- 매출: 1,500,000원', '- ROAS: 375%', '',
      '■ 코멘트', '소재 교체', '', '감사합니다.',
    ].join('\n'));
  });
  it('끈 내용과 뺀 매체는 합계에서도 빠져요', () => {
    const text = buildDailyReportText({ advertiserName: '하오', range, rows, store: null, comment: '', settings: { ...settings, hiddenChannels: ['naver'], showCompare: false, showMonth: false, metrics: ['spend'], greeting: '', closing: '' } });
    expect(text).toBe('■ 전체 성과\n- 광고비: 150,000원\n\n■ 매체별\n- 메타: 광고비 150,000원 / 구매 6건 / ROAS 600%');
  });
  it('이전 값이 0이거나 없으면 비교를 적지 않아요', () => {
    expect(formatDailyChange('spend', 100, 0)).toBe('');
    expect(formatDailyChange('roas', null, 100)).toBe('');
    expect(formatDailyChange('clicks', 100, 100)).toBe('변동 없음');
    expect(formatDailyChange('ctr', 1.5, 2)).toBe('▼0.50%p');
  });
  it('자사몰 기준은 매출이 입력된 날의 광고비로만 ROAS를 계산해요', () => {
    const v = sumDailyReport(rows, '2026-12-21', '2026-12-22', { '2026-12-22': { value: 800000, source: 'edit' } });
    expect(v).toMatchObject({ spend: 300000, revenue: 800000, roas: 400 });
    expect(sumDailyReport(rows, '2026-12-21', '2026-12-21', {})).toMatchObject({ revenue: null, roas: null });
  });
});

describe('설정·안내', () => {
  it('모르는 지표와 이상한 값은 버려요', () => {
    expect(normalizeDailyReportSettings({ metrics: ['spend', 'x', 'spend'], hiddenChannels: ['meta', '<b>'], greeting: 'a\u0000\r\nb', showMonth: false }))
      .toMatchObject({ metrics: ['spend'], channelMetrics: [], hiddenChannels: ['meta'], greeting: 'a\nb', showMonth: false, showCompare: true });
    expect(normalizeDailyReportText('  가\n나 ')).toBe('가\n나');
  });
  it('하루가 끝나기 전에 수집한 매체, 빠진 날, 오류를 알려요', () => {
    const accounts = [
      { channel: 'meta', lastSyncedAt: '2026-12-23T00:10:00Z', error: null },
      { channel: 'naver', lastSyncedAt: '2026-12-22T09:05:00Z', error: null },
      { channel: 'google', lastSyncedAt: '2026-12-23T00:10:00Z', error: null },
      { channel: 'kakao', lastSyncedAt: '2026-12-23T00:10:00Z', error: '만료' },
    ];
    expect(dailyReportWarnings({ accounts, rows, from: '2026-12-22', to: '2026-12-22' }).map((w: any) => `${w.channel}:${w.kind}`)).toEqual(['naver:early', 'google:missing', 'kakao:error']);
  });
  it('데일리 보고는 광고주 계정 메뉴에 나오지 않아요', () => {
    const keys = advertiserGroupsFromKeys(ADVERTISER_MENU_CATALOG.flatMap(g => g.items.map(i => i.key))).flatMap(g => g.items);
    const reports = keys.find(i => i.key === 'report-center')!;
    expect(reports.path).not.toBe('/daily-report');
    expect((reports.tabs ?? []).map(t => t.key)).not.toContain('daily-report');
  });
});
