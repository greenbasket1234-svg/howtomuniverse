import { describe, it, expect } from 'vitest';
import { buildLiveRecommendations, WASTE_FALLBACK_SPEND } from '../liveRecommendationEngine';
import { advertiserMatcher, buildSections } from '../recommendationSections';
import type { CampaignMetricRow, CreativeMetricRow, KeywordMetricRow } from '../../../types/metrics';

const base = { impressions: 0, clicks: 0, spend: 0, dbCount: 0, purchases: 0, revenue: 0 };
function kw(o: Partial<KeywordMetricRow>): KeywordMetricRow {
  return { ...base, advertiserId: 'a1', advertiserName: '다시마전복수산', channel: 'naver', campaignId: 'c1', campaignName: '00_01. 24시간', campaignType: '파워링크', adgroupId: 'g1', adgroupName: '02_전복_저단가', keyword: 'k', ...o };
}
function camp(o: Partial<CampaignMetricRow>): CampaignMetricRow {
  return { ...base, advertiserId: 'a1', advertiserName: '다시마전복수산', channel: 'naver', campaignId: 'c1', campaignName: '00_01. 24시간', ...o };
}
function cr(o: Partial<CreativeMetricRow>): CreativeMetricRow {
  return { ...base, advertiserId: 'a1', advertiserName: '다시마전복수산', channel: 'naver', campaignId: 'c1', campaignName: '00_01. 24시간', campaignType: '파워링크', adgroupId: 'g1', adgroupName: '02_전복_저단가', adId: 'ad', adName: '소재', ...o };
}

describe('키워드 점검 기준 (광고비 ≥ 평균 CPA × 1.5, 광고그룹 단위)', () => {
  // 평균 CPA = 그 광고주·매체 키워드 전체 광고비 / 전환
  const converting = kw({ keyword: '전복선물', adgroupId: 'g9', adgroupName: '09', clicks: 100, spend: 80000, dbCount: 0, purchases: 10 });
  const campaigns = [camp({ clicks: 300, spend: 200000, purchases: 10 })];

  it('100원 광고그룹처럼 광고비가 적은 키워드는 클릭이 많아도 올리지 않습니다', () => {
    const recs = buildLiveRecommendations(campaigns, [], [converting, kw({ keyword: '전복', adgroupId: 'g5', adgroupName: '05_100원', clicks: 38, impressions: 102202, spend: 3592 })]);
    expect(recs.filter(r => r.type === 'adjust_keyword')).toHaveLength(0);
  });

  it('같은 광고그룹의 기준 초과 키워드는 카드 하나로 묶고, 클릭 0 키워드는 뺍니다', () => {
    const recs = buildLiveRecommendations(campaigns, [], [
      converting,
      kw({ keyword: '전복', clicks: 32, spend: 31934 }),
      kw({ keyword: '완도전복직거래', clicks: 16, spend: 25000 }),
      kw({ keyword: '손질전복', clicks: 11, spend: 9499 }),
      kw({ keyword: '전복가격', clicks: 0, impressions: 500, spend: 0 }),
    ]);
    const kwRecs = recs.filter(r => r.type === 'adjust_keyword');
    expect(kwRecs).toHaveLength(1);
    expect(kwRecs[0].items?.map(i => i.label)).toEqual(['전복', '완도전복직거래']);
    expect(kwRecs[0].targetLabel).toBe('키워드 2개');
    expect(kwRecs[0].summary).toContain('평균 CPA ₩14,643'); // (80,000+31,934+25,000+9,499)/10
    expect(kwRecs[0].metrics.find(m => m.label === '광고비')?.detail).toBe('₩56,934');
  });

  it('평균 CPA를 낼 전환이 없으면 3만원 기준을 씁니다', () => {
    const recs = buildLiveRecommendations([camp({ campaignId: 'cx', clicks: 50, spend: 50000, purchases: 1 })], [], [
      kw({ campaignId: 'c1', keyword: 'a', clicks: 20, spend: WASTE_FALLBACK_SPEND - 1 }),
      kw({ campaignId: 'c1', keyword: 'b', adgroupId: 'g2', clicks: 20, spend: WASTE_FALLBACK_SPEND + 1 }),
    ].map(r => ({ ...r, advertiserId: 'a2', advertiserName: '새광고주' })));
    const kwRecs = recs.filter(r => r.type === 'adjust_keyword');
    expect(kwRecs).toHaveLength(1);
    expect(kwRecs[0].items?.[0].label).toBe('b');
  });

  it('캠페인 전체 전환이 0이면 키워드는 캠페인 카드 안으로 들어갑니다', () => {
    const recs = buildLiveRecommendations([camp({ clicks: 60, spend: 90000 })], [], [kw({ keyword: '전복', clicks: 40, spend: 60000 })]);
    expect(recs.filter(r => r.type === 'adjust_keyword')).toHaveLength(0);
    const c = recs.find(r => r.targetType === 'campaign');
    expect(c?.title).toBe('전환 없는 캠페인 점검');
    expect(c?.items?.[0].label).toBe('키워드 "전복"');
  });
});

describe('검색광고 소재', () => {
  it('클릭률 낮은 검색 소재는 광고주·매체당 카드 하나로 묶고, 광고비 0원 소재는 뺍니다', () => {
    const recs = buildLiveRecommendations([camp({ clicks: 10, spend: 10000, purchases: 1 })], [
      cr({ adId: 'x1', adName: '소재1', impressions: 5000, clicks: 5, ctr: 0.1, spend: 2000 }),
      cr({ adId: 'x2', adName: '소재2', adgroupId: 'g2', adgroupName: '05_100원', impressions: 3000, clicks: 3, ctr: 0.1, spend: 300 }),
      cr({ adId: 'x3', adName: '브랜드', adgroupId: 'g3', impressions: 3000, clicks: 3, ctr: 0.1, spend: 0 }),
    ], []);
    const c = recs.filter(r => r.targetType === 'creative');
    expect(c).toHaveLength(1);
    expect(c[0].title).toBe('클릭률 낮은 검색광고 소재 검토');
    expect(c[0].items?.map(i => i.label)).toEqual(['02_전복_저단가 · 소재1', '05_100원 · 소재2']);
  });
  it('키워드 성과가 있는 매체는 검색 소재의 전환 없음을 따로 올리지 않습니다', () => {
    const campaigns = [camp({ clicks: 100, spend: 100000, purchases: 2 })];
    const ad = cr({ adId: 'w1', clicks: 60, impressions: 2000, ctr: 3, spend: 90000 });
    expect(buildLiveRecommendations(campaigns, [ad], [kw({ keyword: '전복', clicks: 60, spend: 90000 })]).filter(r => r.title === '전환 없는 검색광고 소재 점검')).toHaveLength(0);
    expect(buildLiveRecommendations(campaigns, [ad], []).filter(r => r.title === '전환 없는 검색광고 소재 점검')).toHaveLength(1);
  });
  it('메타 소재는 예전처럼 하나씩 봅니다', () => {
    const recs = buildLiveRecommendations([], [
      cr({ channel: 'meta', campaignType: '', adId: 'm1', impressions: 5000, clicks: 5, ctr: 0.1 }),
      cr({ channel: 'meta', campaignType: '', adId: 'm2', impressions: 5000, clicks: 5, ctr: 0.1 }),
    ], []);
    expect(recs.filter(r => r.targetType === 'creative')).toHaveLength(2);
  });
});

describe('광고주별 보기', () => {
  it('같은 이름이 있으면 그 광고주만, 없으면 부분 일치로 봅니다', () => {
    const names = ['다방이사', '다방이사2', '땡큐파머스'];
    expect(['다방이사', '다방이사2'].filter(advertiserMatcher('다방이사', names))).toEqual(['다방이사']);
    expect(names.filter(advertiserMatcher('다방', names))).toEqual(['다방이사', '다방이사2']);
    expect(names.filter(advertiserMatcher('', names))).toEqual(names);
  });
  it('광고주 전체면 광고주별로, 고르면 긴급·개선 필요·확대 후보 순으로 묶습니다', () => {
    const recs = buildLiveRecommendations([
      camp({ campaignId: 'c1', clicks: 20, spend: 30000 }),
      camp({ campaignId: 'c2', clicks: 50, spend: 50000, purchases: 5, revenue: 500000, roas: 1000 }),
      camp({ advertiserId: 'b', advertiserName: '땡큐파머스', campaignId: 'c3', clicks: 20, spend: 30000 }),
    ], [], []);
    const byAdv = buildSections(recs, true);
    expect(byAdv.map(s => s.title).sort()).toEqual(['다시마전복수산', '땡큐파머스']);
    const byCat = buildSections(recs.filter(r => r.advertiserName === '다시마전복수산'), false);
    expect(byCat.map(s => s.title)).toEqual(['개선 필요', '확대 후보']);
  });
});
