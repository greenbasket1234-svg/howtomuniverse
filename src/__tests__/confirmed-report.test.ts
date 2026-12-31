import { describe, expect, it } from 'vitest';
import { canConfirmReports, canReadConfirmedReports, normalizeConfirmedReport } from '../../lib/confirmedReports.mjs';
import { buildRows, defaultProfileFor } from '../features/reports/reportCore';
import { confirmedReportSections, confirmedReportSummary, snapshotReportRows } from '../utils/confirmedReport';

const days = (v: Record<number, number>) => Array.from({ length: 31 }, (_, i) => v[i + 1] ?? 0);
const profile = { ...defaultProfileFor('테스트'), reportType: 'revenue' as const, platforms: ['메타', '구글', '카페24'], metrics: ['revenue', 'spend', 'roas'] as any };
const rows = buildRows(profile, '2026-12', {
  메타: { revenue: days({ 24: 81000, 25: 44900 }), spend: days({ 24: 77160, 25: 83011 }) },
  구글: { revenue: days({}), spend: days({}) },
  카페24: { revenue: days({ 24: 434900, 25: 142900 }) },
});

describe('확정 보고서', () => {
  it('값이 있는 마지막 날까지만 담고, 값 없는 매체는 빼고, 지표별로 묶어요', () => {
    const snap = snapshotReportRows(rows, '2026-12');
    expect([snap.fromDay, snap.toDay]).toEqual([1, 25]);
    const sections = confirmedReportSections([...snap.rows, { ...snap.rows[0], id: 'g', label: '구글 광고비', platform: '구글', metric: 'spend', values: days({}), total: 0 }]);
    expect(sections.map(s => [s.title, s.rows.map(r => r.name)])).toEqual([['매출', ['메타', '카페24', '총 매출']], ['광고비', ['메타', '총 광고비']], ['ROAS', ['메타', '전체 ROAS']]]);
    expect(confirmedReportSummary(snap.rows, 'revenue').map(r => Math.round(r.total!))).toEqual([577800, 160171, 361]);
  });
  it('주간은 고른 기간으로 합계와 ROAS를 다시 계산해요', () => {
    const snap = snapshotReportRows(rows, '2026-12', [23]);
    expect([snap.fromDay, snap.toDay]).toEqual([24, 24]);
    expect(confirmedReportSummary(snap.rows, 'revenue').map(r => Math.round(r.total!))).toEqual([434900, 77160, 564]);
  });
  it('서버는 기간 밖 값과 모르는 항목을 버리고, 빈 보고서는 막아요', () => {
    const base = { month: '2026-12', reportType: 'revenue', periodType: 'weekly', fromDay: 24, toDay: 25 };
    const r = normalizeConfirmedReport({ ...base, rows: [{ id: 'a', label: '메타', metric: 'spend', format: 'currency', values: days({ 1: 9, 24: 5 }), total: 5, customMetricFormula: 'x' }] }) as any;
    expect(r.value).toMatchObject({ periodStart: '2026-12-24', periodEnd: '2026-12-25' });
    expect(r.value.rows[0].values[0]).toBeNull();
    expect(r.value.rows[0].values[23]).toBe(5);
    expect(r.value.rows[0]).not.toHaveProperty('customMetricFormula');
    expect(normalizeConfirmedReport({ ...base, rows: [{ label: 'a', values: days({}), total: 0 }] }).error).toBeTruthy();
    for (const bad of [{ month: '2026-13' }, { toDay: 32 }, { fromDay: 26 }, { reportType: 'x' }, { rows: null }]) expect(normalizeConfirmedReport({ ...base, rows: [], ...bad }).error).toBeTruthy();
  });
  it('광고주 계정은 보기만, 확정은 권한 있는 직원만 해요', () => {
    const adv = { isAdvertiserAccount: true, permissionKeys: ['reports.generate'] };
    expect([canReadConfirmedReports(adv), canConfirmReports(adv)]).toEqual([true, false]);
    expect(canConfirmReports({ permissionKeys: ['reports.generate'] })).toBe(true);
    expect(canConfirmReports({ permissionKeys: ['reports.view'] })).toBe(false);
    expect([canReadConfirmedReports(null), canReadConfirmedReports({ permissionKeys: [] })]).toEqual([false, false]);
  });
});
