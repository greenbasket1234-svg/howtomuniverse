import { describe, expect, it } from 'vitest';
import { DEFAULT_CAMPAIGN_TYPE_RULES, LEGACY_DEFAULT_CAMPAIGN_TYPE_RULES, guessCampaignTypeGroup, isUncustomizedCampaignTypeRules, missingDefaultCampaignTypeRules, resolveCampaignTypeRules } from '../campaignTypeRules';
import { buildAIRecommendationPrompt, type AIRecommendationContext } from '../aiRecommendationPrompt';

const rec = (i: number, extra: Partial<AIRecommendationContext['recommendations'][number]> = {}): AIRecommendationContext['recommendations'][number] => ({
  title: `추천 ${i}`, summary: '요약', type: 'budget' as never, priorityLabel: '높음', evidence: ['근거'],
  confidence: { level: 'high', label: '신뢰도 높음', reason: '', sampleNote: '' } as never,
  advertiserName: '광고주A', targetLabel: `캠페인${i}`, targetType: 'campaign', mediaName: 'naver',
  metrics: [{ label: 'CPC', detail: '₩500' }] as never, campaignType: '파워링크', ...extra,
});

describe('campaign type rules', () => {
  it('uses new defaults when nothing or the old defaults are saved', () => {
    expect(resolveCampaignTypeRules(null)).toEqual(DEFAULT_CAMPAIGN_TYPE_RULES);
    expect(resolveCampaignTypeRules({})).toEqual(DEFAULT_CAMPAIGN_TYPE_RULES);
    expect(resolveCampaignTypeRules(LEGACY_DEFAULT_CAMPAIGN_TYPE_RULES)).toEqual(DEFAULT_CAMPAIGN_TYPE_RULES);
    expect(isUncustomizedCampaignTypeRules(DEFAULT_CAMPAIGN_TYPE_RULES)).toBe(true);
  });
  it('keeps a company\'s edited rules as they are', () => {
    const edited = { ...LEGACY_DEFAULT_CAMPAIGN_TYPE_RULES, '쇼핑 캠페인': '우리 기준' };
    expect(isUncustomizedCampaignTypeRules(edited)).toBe(false);
    expect(resolveCampaignTypeRules(edited)).toEqual(edited);
    expect(Object.keys(missingDefaultCampaignTypeRules(edited))).toHaveLength(Object.keys(DEFAULT_CAMPAIGN_TYPE_RULES).length);
  });
  it('keeps every default rule inside the server size limit', () => {
    for (const v of Object.values(DEFAULT_CAMPAIGN_TYPE_RULES)) expect(v.length).toBeLessThan(2000);
  });
  it('guesses a group from type code or name', () => {
    expect(guessCampaignTypeGroup('파워링크')).toBe('검색광고');
    expect(guessCampaignTypeGroup('쇼핑검색')).toBe('쇼핑');
    expect(guessCampaignTypeGroup('브랜드검색')).toBe('트래픽·도달·인지도');
    expect(guessCampaignTypeGroup('', '신차 잠재고객 12월')).toBe('리드(DB) 수집');
    expect(guessCampaignTypeGroup('', '이름만')).toBe('');
  });
});

describe('AI deep-dive prompt', () => {
  it('includes default rules and each item\'s campaign type when nothing was saved', () => {
    const p = buildAIRecommendationPrompt({ advertiser: 'A', period: 'p', recommendations: [rec(1)] }, {});
    expect(p).toContain('■ 검색광고 (네이버 파워링크·구글 검색)');
    expect(p).toContain('캠페인 유형: 파워링크 / 추정 분류: 검색광고');
  });
  it('drops low-priority items instead of exceeding the length limit', () => {
    const recs = Array.from({ length: 200 }, (_, i) => rec(i));
    const p = buildAIRecommendationPrompt({ advertiser: 'A', period: 'p', recommendations: recs }, {}, 6000);
    expect(p.length).toBeLessThanOrEqual(6000);
    expect(p).toContain('추천 0');
    expect(p).toMatch(/추천 \d+건은 길이 제한으로 생략/);
  });
});
