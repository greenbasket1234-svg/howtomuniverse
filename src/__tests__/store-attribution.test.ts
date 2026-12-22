import { describe, expect, it } from 'vitest';
import { normalizeUtmContent, ga4CreativeReportBody, parseGa4CreativeRows, storeAttributionRange, aggregateByContent } from '../../lib/storeAttribution.mjs';
import { buildStoreLink, normalizeLandingUrl, splitCreativeId, storeKey, utmFor, MACRO_TEMPLATES, hasMacroTemplate } from '../utils/storeLinks';

describe('소재별 자사몰 매출(GA4 utm_content)', () => {
  it('빈 값·GA4 빈 표시·치환 안 된 매크로는 소재 ID로 보지 않습니다', () => {
    expect(normalizeUtmContent(' 120212345678901234 ')).toBe('120212345678901234');
    expect(normalizeUtmContent('(not set)')).toBeNull();
    expect(normalizeUtmContent('')).toBeNull();
    expect(normalizeUtmContent('{{ad.id}}')).toBeNull();
    expect(normalizeUtmContent('{creative}')).toBeNull();
  });

  it('GA4 요청은 utm_content가 있는 방문만, 세션·구매·매출을 묻습니다', () => {
    const body = ga4CreativeReportBody('2026-12-01', '2026-12-22');
    expect(body.dimensions.map((d: { name: string }) => d.name)).toEqual(['date', 'sessionSource', 'sessionMedium', 'sessionCampaignName', 'sessionManualAdContent']);
    expect(body.metrics.map((m: { name: string }) => m.name)).toEqual(['sessions', 'ecommercePurchases', 'purchaseRevenue']);
    expect(body.dimensionFilter.notExpression.filter.fieldName).toBe('sessionManualAdContent');
  });

  it('응답을 줄로 바꾸고 소재 ID별로 합칩니다', () => {
    const rows = parseGa4CreativeRows({ rows: [
      { dimensionValues: [{ value: '20261221' }, { value: 'meta' }, { value: 'paid_social' }, { value: '111' }, { value: 'AD1' }], metricValues: [{ value: '10' }, { value: '2' }, { value: '50000' }] },
      { dimensionValues: [{ value: '20261222' }, { value: 'meta' }, { value: 'paid_social' }, { value: '111' }, { value: 'AD1' }], metricValues: [{ value: '5' }, { value: '1' }, { value: '30000.5' }] },
      { dimensionValues: [{ value: '20261222' }, { value: 'kakao' }, { value: 'display' }, { value: '222' }, { value: 'K9' }], metricValues: [{ value: '3' }, { value: '0' }, { value: '0' }] },
      { dimensionValues: [{ value: '20261222' }, { value: 'x' }, { value: 'y' }, { value: 'z' }, { value: '(not set)' }], metricValues: [{ value: '9' }, { value: '9' }, { value: '9' }] },
      { dimensionValues: [{ value: 'bad' }], metricValues: [] },
    ] });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({ date: '2026-12-21', source: 'meta', medium: 'paid_social', campaign: '111', content: 'AD1', sessions: 10, purchases: 2, revenue: 50000 });
    const agg = aggregateByContent(rows);
    expect(agg[0]).toEqual({ content: 'AD1', sessions: 15, purchases: 3, revenue: 80000.5, sources: ['meta / paid_social'] });
    expect(agg[1].content).toBe('K9');
  });

  it('기간은 오늘까지, 최대 92일로 자릅니다', () => {
    expect(storeAttributionRange('2026-12-01', '2026-12-31', '2026-12-23')).toEqual({ from: '2026-12-01', to: '2026-12-23' });
    expect(storeAttributionRange('2026-01-01', '2026-12-23', '2026-12-23')).toEqual({ from: '2026-09-23', to: '2026-12-23' });
    expect(storeAttributionRange('2027-01-01', '2027-01-05', '2026-12-23')).toBeNull();
    expect(storeAttributionRange('2026-12-10', '2026-12-01', '2026-12-23')).toBeNull();
  });
});

describe('자사몰 추적 링크', () => {
  it('랜딩 주소를 정리하고 http(s)만 받습니다', () => {
    expect(normalizeLandingUrl('thankyou.example.co.kr/goods/1')).toBe('https://thankyou.example.co.kr/goods/1');
    expect(normalizeLandingUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLandingUrl('ftp://a.com')).toBeNull();
    expect(normalizeLandingUrl('localhost')).toBeNull();
  });

  it('소재별 링크에 UTM을 붙이고 다른 값은 그대로 둡니다', () => {
    const link = buildStoreLink('https://shop.example.com/p?id=7&utm_source=old', { channel: 'kakao', campaignId: 'C1', adId: '987' });
    const u = new URL(link!);
    expect(u.searchParams.get('id')).toBe('7');
    expect(u.searchParams.get('utm_source')).toBe('kakao');
    expect(u.searchParams.get('utm_medium')).toBe('display');
    expect(u.searchParams.get('utm_campaign')).toBe('C1');
    expect(u.searchParams.get('utm_content')).toBe('987');
    expect(buildStoreLink('', { channel: 'kakao', adId: '1' })).toBeNull();
    expect(new URL(buildStoreLink('https://a.com', { channel: 'meta', adId: '5' })!).searchParams.has('utm_campaign')).toBe(false);
  });

  it('메타·구글 매크로는 utm_content에 소재 ID를 넣습니다', () => {
    expect(MACRO_TEMPLATES.find(t => t.channel === 'meta')!.value).toContain('utm_content={{ad.id}}');
    expect(MACRO_TEMPLATES.find(t => t.channel === 'google')!.value).toContain('utm_content={creative}');
    expect(hasMacroTemplate('kakao')).toBe(false);
    expect(utmFor('google')).toEqual({ source: 'google', medium: 'cpc' });
  });

  it('소재 id에서 매체와 소재 ID를 나눕니다', () => {
    expect(splitCreativeId('meta-120212345')).toEqual({ channel: 'meta', adId: '120212345' });
    expect(splitCreativeId('kakao-12-34')).toEqual({ channel: 'kakao', adId: '12-34' });
    expect(storeKey(' 땡큐파머스 ', '1')).toBe('땡큐파머스|1');
  });
});
