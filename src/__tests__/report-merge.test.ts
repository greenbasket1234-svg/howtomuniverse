import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { universeMenuGroups } from '../data/universeMenu';
import { advertiserGroupsFromKeys, defaultAdvertiserMenuKeys } from '../data/advertiserMenu';
import { reportViewsFor } from '../pages/ReportsMergedPage';

describe('보고서 탭 합치기(2027-01-02)', () => {
  const report = universeMenuGroups.flatMap(g => g.items).find(i => i.key === 'report-center')!;
  it('일간·통합·월간은 광고 보고서 한 탭이고, 다음달 제안서 탭은 없어요', () => {
    const keys = report.tabs!.map(t => t.key);
    expect(keys).toContain('report-center');
    for (const gone of ['ad-data', 'monthly-reports', 'next-month-proposal']) expect(keys).not.toContain(gone);
  });
  it('직원은 일간·기간별·월간, 광고주 계정은 일간·기간별만 골라요', () => {
    expect(reportViewsFor(false).map(v => v.key)).toEqual(['daily', 'period', 'monthly']);
    expect(reportViewsFor(true).map(v => v.key)).toEqual(['daily', 'period']);
  });
  it('예전에 일간 광고 데이터만 열어준 광고주도 광고 보고서 탭이 보여요', () => {
    const items = advertiserGroupsFromKeys(['ad-data']).flatMap(g => g.items);
    expect(items.find(i => i.label === '보고서')?.path).toBe('/report-center');
    const tier1 = advertiserGroupsFromKeys(defaultAdvertiserMenuKeys(1)).flatMap(g => g.items).flatMap(i => [i.key, ...(i.tabs || []).map(t => t.key)]);
    expect(tier1).not.toContain('next-month-proposal');
  });
  it('예전 주소는 합친 화면으로 넘어가요', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toContain('<Route path="reports" element={<Navigate to="/report-center?view=daily" replace/>}/>');
    expect(app).toContain('<Route path="monthly-reports" element={<Navigate to="/report-center?view=monthly" replace/>}/>');
    expect(app).toContain('<Route path="next-month-proposal" element={<Navigate to="/report-center?view=monthly" replace/>}/>');
  });
});
