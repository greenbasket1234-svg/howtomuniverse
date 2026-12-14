import { describe, expect, it } from 'vitest';
import {
  buildOffRecommendations, windowsFor, canToggleUnit, normalizePerformanceConfig, matchPerformanceRule,
  performanceRuleDue, automationAllowedFor, normalizeThresholds,
} from '../../lib/aiActions.mjs';

const END = '2026-12-13';
type Row = Record<string, string | number | null>;

/** 소재 하나의 일별 행을 기간만큼 만듭니다. */
function creativeDays(id: string, adgroup: string, from: string, days: number, perDay: Partial<Record<string, number>>, extra: Row = {}): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i);
    out.push({
      advertiser_id: 'adv1', channel: 'meta', campaign_id: 'c1', campaign_name: '캠페인1', adgroup_id: adgroup, adgroup_name: `세트 ${adgroup}`,
      ad_id: id, ad_name: `소재 ${id}`, date: d.toISOString().slice(0, 10),
      impressions: 0, clicks: 0, spend: 0, db_count: 0, purchases: 0, revenue: 0, thumbnail_url: null, media_type: 'image',
      ...perDay, ...extra,
    });
  }
  return out;
}

describe('기간', () => {
  it('최근 7일과 그 앞 7일', () => {
    expect(windowsFor(END, 7)).toEqual({ curFrom: '2026-12-07', curTo: '2026-12-13', prevFrom: '2026-11-30', prevTo: '2026-12-06' });
  });
  it('기준값은 범위 안으로 맞춥니다', () => {
    const t = normalizeThresholds({ days: 999, lowCtrRatio: -1 });
    expect(t.days).toBeLessThanOrEqual(30);
    expect(t.lowCtrRatio).toBeGreaterThan(0);
  });
});

describe('끄기 추천', () => {
  const good = creativeDays('good', 's1', '2026-12-07', 7, { impressions: 2000, clicks: 60, spend: 20000, purchases: 3, revenue: 120000 });
  const noConv = creativeDays('noconv', 's1', '2026-12-07', 7, { impressions: 2000, clicks: 50, spend: 10000 });
  const lowCtr = creativeDays('lowctr', 's1', '2026-12-07', 7, { impressions: 2000, clicks: 4, spend: 3000, purchases: 1, revenue: 30000 });

  it('전환 없이 돈만 쓴 소재와 CTR이 크게 낮은 소재를 고릅니다', () => {
    const { items } = buildOffRecommendations({ creativeRows: [...good, ...noConv, ...lowCtr], endDate: END, advertiserNames: { adv1: '광고주1' } });
    const creatives = items.filter(i => i.unit === 'creative');
    const byId = Object.fromEntries(creatives.map(i => [i.id, i]));
    expect(byId.noconv?.signals.map(s => s.code)).toContain('no_conversion');
    expect(byId.lowctr?.signals.map(s => s.code)).toContain('low_ctr');
    expect(byId.good).toBeUndefined();
    expect(byId.noconv.advertiserName).toBe('광고주1');
    expect(byId.noconv.canToggle).toBe(true);
    // 점수 높은 순
    for (let i = 1; i < items.length; i++) expect(items[i - 1].score).toBeGreaterThanOrEqual(items[i].score);
  });

  it('이미 꺼진 대상은 빼고, 이번 기간에 돈을 안 쓴 대상도 뺍니다', () => {
    const idle = creativeDays('idle', 's1', '2026-11-30', 7, { impressions: 2000, clicks: 50, spend: 10000 });
    const { items } = buildOffRecommendations({
      creativeRows: [...good, ...noConv, ...idle], endDate: END,
      statusRows: [{ advertiser_id: 'adv1', channel: 'meta', entity_type: 'creative', entity_id: 'noconv', status: 'off' }],
    });
    const ids = items.filter(i => i.unit === 'creative').map(i => i.id);
    expect(ids).not.toContain('noconv');
    expect(ids).not.toContain('idle');
  });

  it('CPC가 직전 기간보다 크게 오르면 CPC 상승', () => {
    const before = creativeDays('cpc', 's2', '2026-11-30', 7, { impressions: 3000, clicks: 30, spend: 3000, purchases: 1, revenue: 50000 });
    const after = creativeDays('cpc', 's2', '2026-12-07', 7, { impressions: 3000, clicks: 30, spend: 6000, purchases: 1, revenue: 50000 });
    const { items } = buildOffRecommendations({ creativeRows: [...good, ...before, ...after], endDate: END });
    const cpc = items.find(i => i.unit === 'creative' && i.id === 'cpc');
    expect(cpc?.signals.map(s => s.code)).toContain('cpc_rise');
    expect(cpc?.metrics.cpcChange).toBeCloseTo(100, 0);
  });

  it('세트는 소재 행을 모아 만듭니다', () => {
    const { items } = buildOffRecommendations({ creativeRows: [...good, ...noConv], endDate: END, thresholds: { noConversionSpend: 1 } });
    expect(items.some(i => i.unit === 'adset')).toBe(false); // s1 세트는 전환이 있어 추천 아님
    const { items: only } = buildOffRecommendations({ creativeRows: noConv, endDate: END });
    expect(only.find(i => i.unit === 'adset')?.id).toBe('s1');
  });
});

describe('끌 수 있는 단위', () => {
  it('구글 소재는 못 끄고, 메타·네이버는 다 끕니다', () => {
    expect(canToggleUnit('creative', 'google')).toBe(false);
    expect(canToggleUnit('adset', 'google')).toBe(true);
    expect(canToggleUnit('creative', 'meta')).toBe(true);
    expect(canToggleUnit('creative', 'naver')).toBe(true);
    expect(canToggleUnit('campaign', 'kakao')).toBe(false);
  });
});

describe('성과 규칙', () => {
  it('설정 기본값과 범위', () => {
    const c = normalizePerformanceConfig({ action: 'off', maxOffPerRun: 99, time: '25:00', units: ['x'] });
    expect(c.action).toBe('off');
    expect(c.maxOffPerRun).toBe(20);
    expect(c.time).toBe('10:00');
    expect(c.units).toEqual(['creative']);
    expect(normalizePerformanceConfig({}).action).toBe('notify');
  });
  it('단위와 신호 수로 거릅니다', () => {
    const items = [
      { unit: 'creative', signals: [{ code: 'low_ctr' }, { code: 'fatigue' }] },
      { unit: 'creative', signals: [{ code: 'cpc_rise' }] },
      { unit: 'campaign', signals: [{ code: 'low_ctr' }, { code: 'fatigue' }] },
    ];
    const matched = matchPerformanceRule(items as never, { units: ['creative'], signals: ['low_ctr', 'fatigue'], minSignals: 2 });
    expect(matched).toHaveLength(1);
  });
  it('매일 정한 시각(한국 시간) 이후 하루 한 번', () => {
    const rule = { config: { time: '10:00' }, last_run_at: null };
    expect(performanceRuleDue(rule, new Date('2026-12-14T00:59:00Z')).due).toBe(false); // 09:59 KST
    expect(performanceRuleDue(rule, new Date('2026-12-14T01:00:00Z')).due).toBe(true); // 10:00 KST
    expect(performanceRuleDue({ ...rule, last_run_at: '2026-12-14T01:00:30Z' }, new Date('2026-12-14T05:00:00Z')).due).toBe(false);
    expect(performanceRuleDue({ ...rule, last_run_at: '2026-12-13T01:00:30Z' }, new Date('2026-12-14T05:00:00Z')).due).toBe(true);
  });
});

describe('유료 플랜', () => {
  it('automationEnabled가 true일 때만', () => {
    expect(automationAllowedFor({ automationEnabled: true })).toBe(true);
    expect(automationAllowedFor({ automationEnabled: false })).toBe(false);
    expect(automationAllowedFor({})).toBe(false);
    expect(automationAllowedFor(null)).toBe(false);
  });
});

describe('유료 플랜 확인 대상 계정', () => {
  it('광고주 포털 계정과 광고주 한 곳만 보는 팀원 계정', async () => {
    const { automationPlanScope } = await import('../../lib/aiActions.mjs');
    expect(automationPlanScope({ isAdvertiserAccount: true, advertiserIds: ['a1'] })).toEqual({ gated: true, advertiserId: 'a1' });
    expect(automationPlanScope({ isAdvertiserAccount: false, advertiserIds: ['a1'], permissionKeys: ['campaign.edit'] })).toEqual({ gated: true, advertiserId: 'a1' });
  });
  it('대표·시스템 관리자·전체 또는 여러 광고주를 보는 직원은 확인하지 않음', async () => {
    const { automationPlanScope } = await import('../../lib/aiActions.mjs');
    expect(automationPlanScope({ isOwner: true, advertiserIds: null }).gated).toBe(false);
    expect(automationPlanScope({ advertiserIds: null, permissionKeys: [] }).gated).toBe(false);
    expect(automationPlanScope({ advertiserIds: ['a1', 'a2'], permissionKeys: [] }).gated).toBe(false);
    expect(automationPlanScope({ advertiserIds: ['a1'], permissionKeys: ['admin.system.manage'] }).gated).toBe(false);
  });
  it('광고주가 정해지지 않은 광고주 포털 계정은 확인 대상이지만 광고주가 없음(=막힘)', async () => {
    const { automationPlanScope } = await import('../../lib/aiActions.mjs');
    expect(automationPlanScope({ isAdvertiserAccount: true, advertiserIds: [] })).toEqual({ gated: true, advertiserId: null });
  });
});
