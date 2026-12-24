import { describe, expect, it } from 'vitest';
import { dailyReportCumulativeFrom, dailyReportRange, normalizeDailyReportSettings } from '../../lib/dailyReport.mjs';
import { defaultDailyReportSettings, type DailyReportRow } from '../utils/dailyReportText';
import { buildDailyTemplateText, dailyItemGap, defaultDailyTemplate, groupDailyItems, suggestDailyItems, unknownTemplateTokens, type DailyReportName } from '../utils/dailyReportTemplate';

const s = (spend: number, dbCount: number) => ({ impressions: 0, clicks: 0, spend, dbCount, purchases: 0, revenue: 0 });
const row = (date: string, spend: number, dbCount: number): DailyReportRow => ({ channel: 'meta', date, unconfirmed: 0, ...s(spend, dbCount) });
// 차종별 보고를 받는 광고주의 2026-12-23 보고와 같은 숫자
const names: DailyReportName[] = [
  { channel: 'meta', name: '20261203_가나_BMW', current: s(22029, 2), cumulative: s(498024, 32) },
  { channel: 'meta', name: '20261203_가나_레이', current: s(27359, 2), cumulative: s(386701, 16) },
  { channel: 'meta', name: '20261203_가나_벤츠', current: s(21450, 3), cumulative: s(382105, 18) },
];
const range = dailyReportRange('2026-12-23', '2026-12-23', '2026-12-24') as any;
const breakdown = { cumulativeFrom: '2026-12-03', level: 'adgroup', store: null, names, rows: [row('2026-12-03', 1195992, 59), row('2026-12-23', 70838, 7)] };
const template = `안녕하세요! 가나컴퍼니 메타 잠재고객 광고 일일 성과 공유드립니다!

■ 전일 성과 ({짧은 날짜})

광고비 {광고비} / DB {DB} / DB당 {DB당 비용}

[차종별]

{항목}: {항목 DB} / DB당 {항목 DB당 비용}

■ 누적 성과 ({누적 기간})

광고비 {누적 광고비} / DB {누적 DB} / DB당 {누적 DB당 비용}
{항목 누적 한 줄}`;
const settings = { ...defaultDailyReportSettings('db'), useTemplate: true, template, items: suggestDailyItems(names) };
const input = { advertiserName: '가나', range, breakdown, settings, comment: '' };

describe('직접 쓰는 서식', () => {
  it('사람이 보내던 차종별 보고와 똑같이 나와요', () => {
    expect(buildDailyTemplateText(input)).toBe(`안녕하세요! 가나컴퍼니 메타 잠재고객 광고 일일 성과 공유드립니다!

■ 전일 성과 (12/23)

광고비 70,838원 / DB 7건 / DB당 10,120원

[차종별]

벤츠: 3건 / DB당 7,150원
BMW: 2건 / DB당 11,015원
레이: 2건 / DB당 13,680원

■ 누적 성과 (12/3~12/23)

광고비 1,266,830원 / DB 66건 / DB당 19,194원
BMW 32건(15,563원) · 벤츠 18건(21,228원) · 레이 16건(24,169원)`);
    expect(dailyItemGap(input)).toBeNull();
  });
  it('코멘트는 비면 줄째 빠지고, 칸이 없으면 끝에 붙어요', () => {
    expect(buildDailyTemplateText({ ...input, comment: '소재 교체', settings: { ...settings, template: '광고비 {광고비}' } })).toBe('광고비 70,838원\n\n소재 교체');
    expect(buildDailyTemplateText({ ...input, settings: { ...settings, template: '가\n\n{코멘트}\n\n나' } })).toBe('가\n\n나');
  });
  it('항목에 안 들어간 성과가 있으면 차이를 알려요', () => {
    const gap = dailyItemGap({ ...input, settings: { ...settings, items: [{ label: '벤츠', keywords: '' }, { label: 'BMW', keywords: 'bmw' }] } });
    expect(gap?.current).toEqual({ spend: 27359, dbCount: 2 });
    expect(gap?.cumulative).toEqual({ spend: 386701, dbCount: 16 });
    expect(dailyItemGap({ ...input, settings: { ...settings, template: '{광고비}', items: [] } })).toBeNull();
  });
  it('이름 하나는 처음 맞는 항목에만 들어가요', () => {
    const { groups, unmatched } = groupDailyItems(names, [{ label: '수입차', keywords: '벤츠, bmw' }, { label: 'BMW', keywords: '' }]);
    expect(groups.map(g => [g.label, g.cumulative.dbCount])).toEqual([['수입차', 50], ['BMW', 0]]);
    expect(unmatched.map(n => n.name)).toEqual(['20261203_가나_레이']);
  });
  it('모르는 칸을 찾아내고, 예시 서식에는 모르는 칸이 없어요', () => {
    expect(unknownTemplateTokens('{광고비} {매출액} {누적  DB}')).toEqual(['매출액']);
    expect(unknownTemplateTokens(defaultDailyTemplate('db') + defaultDailyTemplate('revenue'))).toEqual([]);
  });
});

describe('서식 설정 저장', () => {
  it('예전에 저장한 모양은 그대로 기본 모양이에요', () => {
    expect(normalizeDailyReportSettings({ metrics: ['spend'] })).toMatchObject({ useTemplate: false, template: '', cumulativeFrom: '', itemLevel: 'adgroup', items: [] });
    expect(normalizeDailyReportSettings({ useTemplate: true, cumulativeFrom: '2026-13-01', itemLevel: 'x', items: [{ label: ' 벤츠 ' }, { label: '' }] }))
      .toMatchObject({ useTemplate: true, cumulativeFrom: '', itemLevel: 'adgroup', items: [{ label: '벤츠', keywords: '' }] });
  });
  it('누적 시작일이 없거나 보고일보다 늦으면 이번 달 1일', () => {
    expect(dailyReportCumulativeFrom('2026-11-03', range)).toBe('2026-11-03');
    expect(dailyReportCumulativeFrom('', range)).toBe('2026-12-01');
    expect(dailyReportCumulativeFrom('2026-12-24', range)).toBe('2026-12-01');
    expect(dailyReportCumulativeFrom('2020-01-01', range)).toBe('2025-11-19');
  });
});
