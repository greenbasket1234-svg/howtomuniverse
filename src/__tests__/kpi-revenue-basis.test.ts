import { describe, expect, it } from 'vitest';
import { normalizeRevenueBasis, monthsBetween, pickStoreRevenueRow, storeRevenueFromGrid, mergeStoreRevenue, storeRoasSummary } from '../../lib/kpiRevenueBasis.mjs';
import { buildReportGrid, parseSheetLayout } from '../../lib/reportSheets.mjs';

const cell = (date: string, v: { auto?: number | null; edit?: number | null; sheet?: number | null }) => ({
  date, auto: v.auto ?? null, edit: v.edit ?? null, value: v.edit ?? v.auto ?? null, sheet: v.sheet ?? null, formula: false, inSheet: true,
});

describe('KPI 매출 기준', () => {
  it('모르는 값은 매체 전환 매출(media)', () => {
    expect(normalizeRevenueBasis('store')).toBe('store');
    expect(normalizeRevenueBasis('media')).toBe('media');
    expect(normalizeRevenueBasis('ga4')).toBe('media');
    expect(normalizeRevenueBasis(null)).toBe('media');
  });

  it('기간이 걸친 달을 셉니다(92일 넘으면 null)', () => {
    expect(monthsBetween('2026-09-19', '2026-12-17')).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    expect(monthsBetween('2026-12-01', '2026-12-17')).toEqual(['2026-12']);
    expect(monthsBetween('2026-11-20', '2027-01-05')).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(monthsBetween('2026-01-01', '2026-12-17')).toBeNull();
    expect(monthsBetween('2026-12-17', '2026-12-01')).toBeNull();
    expect(monthsBetween('bad', '2026-12-01')).toBeNull();
  });

  it('자사몰 줄: GA4로 이어진 줄이 먼저, 없으면 이름이 자사몰 매출인 직접 입력 줄', () => {
    const grid = { rows: [
      { label: '메타 매출', source: 'meta.revenue', formulaRow: false, cells: [] },
      { label: '플랙스지 매출액(자사몰)', source: 'manual', formulaRow: false, cells: [] },
      { label: '총 매출', source: 'formula', formulaRow: true, cells: [] },
    ] };
    expect(pickStoreRevenueRow(grid)?.label).toBe('플랙스지 매출액(자사몰)');
    const withGa4 = { rows: [...grid.rows, { label: '자사몰 매출', source: 'ga4.revenue', formulaRow: false, cells: [] }] };
    expect(pickStoreRevenueRow(withGa4)?.label).toBe('자사몰 매출');
    expect(pickStoreRevenueRow({ rows: [{ label: '자사몰 ROAS', source: 'formula', formulaRow: true, cells: [] }] })).toBeNull();
  });

  it('날짜마다 직접 입력 → GA4 → 시트 값, 아무것도 없으면 빠집니다', () => {
    const grid = { rows: [{ label: '자사몰 매출', source: 'ga4.revenue', formulaRow: false, cells: [
      cell('2026-12-01', { edit: 1000, auto: 900, sheet: 800 }),
      cell('2026-12-02', { auto: 900.4, sheet: 800 }),
      cell('2026-12-03', { sheet: 700 }),
      cell('2026-12-04', {}),
    ] }] };
    expect(storeRevenueFromGrid(grid)).toEqual({
      '2026-12-01': { value: 1000, source: 'edit' },
      '2026-12-02': { value: 900, source: 'ga4' },
      '2026-12-03': { value: 700, source: 'sheet' },
    });
    // 자사몰 API(예: FLEXG)가 생기면 가장 먼저 씁니다.
    expect(storeRevenueFromGrid(grid, { '2026-12-03': 750, '2026-12-04': 0 })['2026-12-04']).toEqual({ value: 0, source: 'api' });
  });

  it('직접 입력 줄이면 자동값(GA4)은 쓰지 않습니다', () => {
    const grid = { rows: [{ label: '플랙스지 매출액(자사몰)', source: 'manual', formulaRow: false, cells: [cell('2026-12-02', { auto: 900, sheet: 500 })] }] };
    expect(storeRevenueFromGrid(grid)).toEqual({ '2026-12-02': { value: 500, source: 'sheet' } });
  });

  it('시트 데일리 보고 표(시트 미연결)의 자사몰 줄에 입력한 값을 읽습니다', () => {
    const grid = buildReportGrid(null, {}, {}, [{ rowKey: '자사몰매출(ga4)', date: '2026-12-05', value: 123456 }], '2026-12');
    expect(storeRevenueFromGrid(grid)).toEqual({ '2026-12-05': { value: 123456, source: 'edit' } });
  });

  it('연결된 시트의 자사몰 칸 값을 읽습니다', () => {
    const values = [
      ['', '', '2026-12-01', '2026-12-02', '2026-12-03'],
      ['메타 광고비', '', 100, 200, 300],
      ['플랙스지 매출액(자사몰)', '', 5000, '', 7000],
    ];
    const layout = parseSheetLayout(values, values.map(r => r.map(() => '')), '2026-12');
    const grid = buildReportGrid(layout, {}, {}, [], '2026-12');
    expect(storeRevenueFromGrid(grid)).toEqual({ '2026-12-01': { value: 5000, source: 'sheet' }, '2026-12-03': { value: 7000, source: 'sheet' } });
  });

  it('달을 합치고 기간 밖은 뺍니다', () => {
    const merged = mergeStoreRevenue([{ '2026-11-30': { value: 1, source: 'edit' }, '2026-11-01': { value: 9, source: 'edit' } }, { '2026-12-01': { value: 2, source: 'sheet' } }], '2026-11-20', '2026-12-17');
    expect(Object.keys(merged).sort()).toEqual(['2026-11-30', '2026-12-01']);
  });

  it('ROAS는 매출이 입력된 날의 광고비로만 나눕니다', () => {
    const rows = [{ date: '2026-12-01', spend: 100 }, { date: '2026-12-02', spend: 100 }, { date: '2026-12-03', spend: 300 }];
    const s = storeRoasSummary(rows, { '2026-12-01': { value: 300 }, '2026-12-02': { value: 100 } });
    expect(s).toEqual({ spend: 200, revenue: 400, entered: 2, total: 3, roas: 200 });
    expect(storeRoasSummary(rows, {}).roas).toBe(0);
  });
});
