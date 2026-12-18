import { describe, expect, it } from 'vitest';
import { scopeDbKpi } from '../utils/kpiMode';

const none = () => null;

describe('대시보드 DB형 광고주 판단', () => {
  it('매출이 없는 광고주 하나(다방이사)는 DB 기준', () => {
    expect(scopeDbKpi([{ name: '다방이사', spend: 278337, revenue: 0 }], none)).toEqual({ mode: 'db', source: 'auto', name: '다방이사' });
  });
  it('매출이 잡히는 광고주는 기존 화면 그대로', () => {
    expect(scopeDbKpi([{ name: '땡큐파머스', spend: 100000, revenue: 300000 }], none)).toBeNull();
  });
  it('KPI 관리 목표가 있으면 그 목표를 따른다', () => {
    const roasGoal = () => ({ mode: 'revenue' as const, source: 'kpi' as const });
    expect(scopeDbKpi([{ name: '다방이사', spend: 1000, revenue: 0 }], roasGoal)).toBeNull();
    const dbGoal = () => ({ mode: 'db' as const, source: 'kpi' as const });
    expect(scopeDbKpi([{ name: '쇼핑몰', spend: 1000, revenue: 5000 }], dbGoal)?.source).toBe('kpi');
  });
  it('여러 광고주 중 하나라도 매출형이면 기존 화면', () => {
    expect(scopeDbKpi([{ name: 'A', spend: 1, revenue: 0 }, { name: 'B', spend: 1, revenue: 10 }], none)).toBeNull();
  });
  it('데이터 없는 광고주는 판단에서 빼고, 모두 DB형이면 DB 기준', () => {
    expect(scopeDbKpi([{ name: 'A', spend: 1, revenue: 0 }, { name: 'B', spend: 0, revenue: 0 }], none)).toEqual({ mode: 'db', source: 'auto', name: 'A' });
  });
  it('데이터가 하나도 없고 광고주가 여럿이면 기존 화면', () => {
    expect(scopeDbKpi([{ name: 'A', spend: 0, revenue: 0 }, { name: 'B', spend: 0, revenue: 0 }], none)).toBeNull();
  });
});
