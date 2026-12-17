import { describe, expect, it } from 'vitest';
import { normalizeGa4PropertyId, ga4MonthRange, ga4ReportBody, parseGa4DailyRows, ga4ErrorMessage, GA4_NOTE } from '../../lib/ga4.mjs';
import { autoValuesFromMetrics, buildReportGrid, parseSheetLayout, planSheetWrites } from '../../lib/reportSheets.mjs';

describe('GA4 자사몰 매출', () => {
  it('속성 ID를 여러 모양에서 꺼내고 측정 ID는 거릅니다', () => {
    expect(normalizeGa4PropertyId('123456789')).toBe('123456789');
    expect(normalizeGa4PropertyId(' properties/987654321 ')).toBe('987654321');
    expect(normalizeGa4PropertyId('https://analytics.google.com/analytics/web/#/p345678901/reports/intelligenthome')).toBe('345678901');
    expect(normalizeGa4PropertyId('G-ABC123XYZ')).toBeNull();
    expect(normalizeGa4PropertyId('abc')).toBeNull();
    expect(normalizeGa4PropertyId('')).toBeNull();
  });

  it('이번 달은 오늘까지, 지난달은 말일까지, 다음 달은 건너뜁니다', () => {
    expect(ga4MonthRange('2026-12', '2026-12-17')).toEqual({ from: '2026-12-01', to: '2026-12-17' });
    expect(ga4MonthRange('2026-11', '2026-12-17')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(ga4MonthRange('2027-01', '2026-12-17')).toBeNull();
    expect(ga4MonthRange('2026-13', '2026-12-17')).toBeNull();
  });

  it('요청은 날짜별 구매 매출·구매 수', () => {
    const b = ga4ReportBody('2026-12-01', '2026-12-17');
    expect(b.dimensions).toEqual([{ name: 'date' }]);
    expect(b.metrics.map(m => m.name)).toEqual(['purchaseRevenue', 'ecommercePurchases']);
    expect(b.dateRanges[0]).toEqual({ startDate: '2026-12-01', endDate: '2026-12-17' });
  });

  it('응답을 날짜 순 줄로 바꿉니다', () => {
    const rows = parseGa4DailyRows({ rows: [
      { dimensionValues: [{ value: '20261202' }], metricValues: [{ value: '2201740.5' }, { value: '31' }] },
      { dimensionValues: [{ value: '20261201' }], metricValues: [{ value: '3000764' }, { value: '40' }] },
      { dimensionValues: [{ value: '(other)' }], metricValues: [{ value: '1' }, { value: '1' }] },
    ] });
    expect(rows).toEqual([
      { date: '2026-12-01', revenue: 3000764, purchases: 40 },
      { date: '2026-12-02', revenue: 2201740.5, purchases: 31 },
    ]);
    expect(parseGa4DailyRows({})).toEqual([]);
  });

  it('오류를 할 일로 알려 줍니다', () => {
    expect(ga4ErrorMessage(403, { status: 'PERMISSION_DENIED', message: 'User does not have sufficient permissions' }, 'sa@x.iam.gserviceaccount.com')).toContain('sa@x.iam.gserviceaccount.com');
    expect(ga4ErrorMessage(403, { status: 'PERMISSION_DENIED', message: 'Google Analytics Data API has not been used in project 1 before or it is disabled' })).toContain('Data API');
    expect(ga4ErrorMessage(400, { message: 'bad' })).toContain('속성 ID');
    expect(GA4_NOTE).toBe('GA4 기준, 취소·환불 미반영');
  });

  it('GA4 매출이 시트의 자사몰 매출 입력 칸에만 들어갑니다', () => {
    const values = [
      [], [],
      ['땡큐파머스', '12월 TOTAL', 46357, 46358, 46359],
      ['플랙스지 매출액(자사몰)', 1, 3000000, '', ''],
      ['총 매출', 1, 3000000, 0, 0],
    ];
    const formulas = [[], [], [], ['', '=SUM(C4:AG4)', 3000000, '', ''], ['', '=SUM(C5:AG5)', '=C4', '=D4', '=E4']];
    const layout = parseSheetLayout(values, formulas, '2026-12');
    const auto = autoValuesFromMetrics([
      { channel: 'ga4', date: '2026-12-01', revenue: 3000764.4, purchases: 40 },
      { channel: 'ga4', date: '2026-12-02', revenue: 2201740, purchases: 31 },
    ]);
    const grid = buildReportGrid(layout, {}, auto, [], '2026-12');
    const row = grid.rows.find(r => r.label.startsWith('플랙스지'));
    expect(row?.source).toBe('ga4.revenue');
    const writes = planSheetWrites(grid, layout, '2026년 12월', { from: '2026-12-01', to: '2026-12-02' });
    expect(writes.map(w => [w.range, w.after])).toEqual([
      ["'2026년 12월'!C4", 3000764],
      ["'2026년 12월'!D4", 2201740],
    ]);
  });
});
