import { describe, expect, it } from 'vitest';
import {
  parseSheetLayout, buildReportGrid, planSheetWrites, autoValuesFromMetrics, guessSource, tabNameFor, normalizeTabPattern,
  parseSheetDate, colLetter, cellNumber, normalizeLabel, normalizeEditValue, DEFAULT_TAB_PATTERN,
} from '../../lib/reportSheets.mjs';

// 실제 광고주 보고 시트와 같은 모양: 2행 요일, 3행 날짜(일련번호), A열 항목, B열 TOTAL 수식, 합계·ROAS 줄은 수식
const values = [
  [],
  ['', '', '화', '수', '목'],
  ['땡큐파머스', '12월 TOTAL', 46357, 46358, 46359],
  ['메타 매출', 100, 2069700, 2007075, ''],
  ['구글 매출', 1, 455926.04, 423291.12, ''],
  ['플랙스지 매출액', 1, 3000764, 2201740, ''],
  ['총 광고비', 1, 671506, 527113, 0],
  ['메타 광고비', 1, 376297, 423291.12, ''],
  ['메타 ROAS', 1, 5.5, 4.7, 0],
];
const formulas = [
  [], [], [],
  ['메타 매출', '=sum(C4:AZ4)', 2069700, 2007075],
  ['구글 매출', '=sum(C5:AZ5)', 455926.04, 423291.12],
  ['플랙스지 매출액', '=sum(C6:AZ6)', 3000764, 2201740],
  ['총 광고비', '=sum(B8)', '=sum(C8:C8)', '=sum(D8:D8)', '=sum(E8:E8)'],
  ['메타 광고비', '=sum(C8:AZ8)', 376297, 423291.12],
  ['메타 ROAS', '=IFERROR(B4/B8,0)', '=IFERROR(C4/C8,0)', '=IFERROR(D4/D8,0)', '=IFERROR(E4/E8,0)'],
];

describe('시트 데일리 보고', () => {
  const layout = parseSheetLayout(values, formulas, '2026-12');

  it('날짜 줄·항목 열·수식 줄을 찾습니다', () => {
    expect(layout.found).toBe(true);
    expect(layout.headerRow).toBe(2);
    expect(layout.labelCol).toBe(0);
    expect(layout.dateCols).toEqual({ '2026-12-01': 2, '2026-12-02': 3, '2026-12-03': 4 });
    expect(layout.rows!.filter(r => r.formulaRow).map(r => r.label)).toEqual(['총 광고비', '메타 ROAS']);
  });

  it('다른 달 탭이면 날짜 줄을 못 찾습니다', () => {
    expect(parseSheetLayout(values, formulas, '2026-11').found).toBe(false);
  });

  it('항목 이름으로 처음 값을 고릅니다(연동 없는 항목은 직접 입력)', () => {
    expect(guessSource('메타 매출')).toBe('meta.revenue');
    expect(guessSource('메타 광고비')).toBe('meta.spend');
    expect(guessSource('구글 광고비')).toBe('google.spend');
    expect(guessSource('네이버 매출')).toBe('naver.revenue');
    expect(guessSource('GFA 매출')).toBe('manual');
    expect(guessSource('네이버 GFA 광고비')).toBe('manual');
    expect(guessSource('카카오모먼트 메세지 매출')).toBe('manual');
    expect(guessSource('플랙스지 매출액')).toBe('ga4.revenue');
    expect(guessSource('플랙스지 매출액(자사몰)')).toBe('ga4.revenue');
    expect(guessSource('자사몰 ROAS')).toBe('manual');
    expect(guessSource('메타 ROAS')).toBe('manual');
  });

  it('수정값이 자동값보다 우선하고, 다음 수집이 와도 수정값은 그대로입니다', () => {
    const auto = autoValuesFromMetrics([{ channel: 'meta', date: '2026-12-02', spend: 380000.4, revenue: 2007075 }]);
    const edits = [{ rowKey: normalizeLabel('메타 광고비'), date: '2026-12-02', value: 390000 }];
    const grid = buildReportGrid(layout, {}, auto, edits, '2026-12');
    const spend = grid.rows.find(r => r.label === '메타 광고비')!;
    expect(spend.cells[1]).toMatchObject({ auto: 380000, edit: 390000, value: 390000, sheet: 423291.12 });
    const auto2 = autoValuesFromMetrics([{ channel: 'meta', date: '2026-12-02', spend: 999999 }]);
    expect(buildReportGrid(layout, {}, auto2, edits, '2026-12').rows.find(r => r.label === '메타 광고비')!.cells[1].value).toBe(390000);
  });

  it('입력 칸 중 값이 있고 시트와 다른 칸만 씁니다(수식 칸·빈 직접 입력 칸·1원 미만 차이는 안 씀)', () => {
    const auto = autoValuesFromMetrics([
      { channel: 'meta', date: '2026-12-02', spend: 380000, revenue: 2007075 },
      { channel: 'meta', date: '2026-12-03', spend: 445548, revenue: 2254600 },
      { channel: 'google', date: '2026-12-01', spend: 78774, revenue: 455926.04 },
    ]);
    const edits = [{ rowKey: normalizeLabel('플랙스지 매출액'), date: '2026-12-03', value: 2844988 }];
    const grid = buildReportGrid(layout, {}, auto, edits, '2026-12');
    const writes = planSheetWrites(grid, layout, '2026년 12월', { from: '2026-12-01', to: '2026-12-15' });
    expect(writes.map(w => [w.range, w.after])).toEqual([
      ["'2026년 12월'!E4", 2254600],
      ["'2026년 12월'!E6", 2844988],
      ["'2026년 12월'!D8", 380000],
      ["'2026년 12월'!E8", 445548],
    ]);
    expect(writes.some(w => w.range.endsWith('!C9') || w.range.endsWith('!D7'))).toBe(false);
  });

  it("'시트에 쓰지 않음'으로 바꾼 줄과 기간 밖 날짜는 쓰지 않습니다", () => {
    const auto = autoValuesFromMetrics([{ channel: 'meta', date: '2026-12-03', spend: 445548, revenue: 2254600 }]);
    const grid = buildReportGrid(layout, { [normalizeLabel('메타 매출')]: 'skip' }, auto, [], '2026-12');
    expect(planSheetWrites(grid, layout, 'T', {}).map(w => w.label)).toEqual(['메타 광고비']);
    expect(planSheetWrites(grid, layout, 'T', { to: '2026-12-02' })).toEqual([]);
  });

  it('도움 함수', () => {
    expect(tabNameFor(DEFAULT_TAB_PATTERN, '2026-12')).toBe('2026년 12월');
    expect(tabNameFor('{YYYY}-{MM}', '2026-03')).toBe('2026-03');
    expect(normalizeTabPattern('보고')).toBe(DEFAULT_TAB_PATTERN);
    expect(parseSheetDate(46357)).toBe('2026-12-01');
    expect(parseSheetDate('2026. 12. 1')).toBe('2026-12-01');
    expect(parseSheetDate('메타 매출')).toBeNull();
    expect([colLetter(0), colLetter(25), colLetter(26), colLetter(51)]).toEqual(['A', 'Z', 'AA', 'AZ']);
    expect(cellNumber('₩1,234')).toBe(1234);
    expect(normalizeEditValue('')).toBeNull();
    expect(normalizeEditValue('1,000')).toBe(1000);
  });
});
