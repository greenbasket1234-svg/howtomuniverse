import { describe, expect, it } from 'vitest';
import {
  detectAdClick, normalizeIp, isPrivateOrLocalIp, parseIpList, clientIpFromRequest, parseCollectPayload, findSuspiciousIps,
  normalizeClickGuardSettings, blockCapacity, MAX_ACTIVE_BLOCKS, MAX_NEW_BLOCKS_PER_RUN, naverExclusionMap, googleBlockStatus,
  isClickGuardOnlyPlan, clickGuardAllowedFor, isBotUserAgent, makeSiteKey,
} from '../../lib/clickGuard.mjs';
import { planFeatureList } from '../../lib/subscriptionRequests.mjs';
import { universeMenuGroups } from '../data/universeMenu';
import { advertiserGroupsFromKeys } from '../data/advertiserMenu';
import crypto from 'node:crypto';

const KEY = 'abcdefghijklmnop1234';

describe('광고 클릭 판별', () => {
  it('네이버 검색광고 파라미터', () => {
    expect(detectAdClick(new URLSearchParams('n_media=27758&n_query=꽃배달&n_rank=1'))).toEqual({ media: 'naver', keyword: '꽃배달' });
    expect(detectAdClick(new URLSearchParams('NaPm=ct%3Dabc'))?.media).toBe('naver');
  });
  it('구글 자동 태그', () => {
    expect(detectAdClick(new URLSearchParams('gclid=xyz&utm_term=신발'))).toEqual({ media: 'google', keyword: '신발' });
    expect(detectAdClick(new URLSearchParams('gbraid=1'))?.media).toBe('google');
  });
  it('utm cpc 표시', () => {
    expect(detectAdClick(new URLSearchParams('utm_source=naver&utm_medium=cpc'))?.media).toBe('naver');
  });
  it('광고가 아닌 방문은 null', () => {
    expect(detectAdClick(new URLSearchParams('utm_source=newsletter&utm_medium=email'))).toBeNull();
    expect(detectAdClick(new URLSearchParams(''))).toBeNull();
  });
});

describe('IP 정리', () => {
  it('IPv4·IPv6·매핑 주소', () => {
    expect(normalizeIp(' 1.2.3.4 ')).toBe('1.2.3.4');
    expect(normalizeIp('::ffff:8.8.8.8')).toBe('8.8.8.8');
    expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');
    expect(normalizeIp('999.1.1.1')).toBeNull();
    expect(normalizeIp('abc')).toBeNull();
  });
  it('사설 IP', () => {
    expect(isPrivateOrLocalIp('192.168.0.1')).toBe(true);
    expect(isPrivateOrLocalIp('10.1.1.1')).toBe(true);
    expect(isPrivateOrLocalIp('211.234.1.1')).toBe(false);
  });
  it('목록 정리', () => {
    expect(parseIpList('1.1.1.1, 2.2.2.2\n1.1.1.1 bad')).toEqual(['1.1.1.1', '2.2.2.2']);
  });
  it('요청 IP는 X-Real-IP → X-Forwarded-For 첫 값', () => {
    expect(clientIpFromRequest({ headers: { 'x-real-ip': '5.5.5.5', 'x-forwarded-for': '6.6.6.6' } })).toBe('5.5.5.5');
    expect(clientIpFromRequest({ headers: { 'x-forwarded-for': '6.6.6.6, 10.0.0.1' } })).toBe('6.6.6.6');
    expect(clientIpFromRequest({ headers: {}, socket: { remoteAddress: '::ffff:7.7.7.7' } })).toBe('7.7.7.7');
  });
});

describe('수집 내용', () => {
  it('광고 클릭만 받고 쿼리는 저장하지 않는다', () => {
    const p = parseCollectPayload({ k: KEY, u: 'https://shop.example.com/landing?gclid=abc&name=홍길동', d: 'dev12345' }, 'Mozilla/5.0 (iPhone)');
    expect(p).toMatchObject({ siteKey: KEY, media: 'google', deviceId: 'dev12345', isMobile: true, pageUrl: 'https://shop.example.com/landing' });
  });
  it('광고가 아니거나 키가 틀리면 null', () => {
    expect(parseCollectPayload({ k: KEY, u: 'https://a.com/?x=1' }, '')).toBeNull();
    expect(parseCollectPayload({ k: 'short', u: 'https://a.com/?gclid=1' }, '')).toBeNull();
    expect(parseCollectPayload({ k: KEY, u: 'javascript:alert(1)?gclid=1' }, '')).toBeNull();
    expect(parseCollectPayload(null, '')).toBeNull();
  });
  it('봇 user-agent', () => {
    expect(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (Windows NT 10.0)')).toBe(false);
  });
  it('사이트 키는 추적 스크립트 키 형식', () => {
    expect(makeSiteKey(crypto.randomBytes)).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });
});

describe('의심 IP 판정', () => {
  const settings = { thresholdClicks: 3, windowHours: 24, whitelistIps: ['9.9.9.9'] };
  it('기준 이상 IP·기기, 예외·사설·이미 차단 제외, 클릭 많은 순', () => {
    const out = findSuspiciousIps({
      ipRows: [{ ip: '1.1.1.1', clicks: 3 }, { ip: '2.2.2.2', clicks: 2 }, { ip: '9.9.9.9', clicks: 10 }, { ip: '192.168.0.2', clicks: 9 }, { ip: '3.3.3.3', clicks: 8 }],
      deviceRows: [{ device_id: 'd1', clicks: 5, ips: ['4.4.4.4', '1.1.1.1'] }],
      settings,
      activeIps: ['3.3.3.3'],
    });
    expect(out.map(o => o.ip).sort()).toEqual(['1.1.1.1', '4.4.4.4']);
    expect(out.every(o => o.clicks === 5 && o.reason.includes('같은 기기'))).toBe(true);
  });
  it('설정값 범위', () => {
    const s = normalizeClickGuardSettings({ thresholdClicks: 1, windowHours: 9999, retentionDays: 5, whitelistIps: '1.1.1.1' });
    expect(s.thresholdClicks).toBe(2);
    expect(s.windowHours).toBe(168);
    expect(s.retentionDays).toBe(30);
    expect(s.whitelistIps).toEqual(['1.1.1.1']);
  });
  it('차단 한도', () => {
    expect(blockCapacity(0)).toBe(MAX_NEW_BLOCKS_PER_RUN);
    expect(blockCapacity(MAX_ACTIVE_BLOCKS - 5)).toBe(5);
    expect(blockCapacity(MAX_ACTIVE_BLOCKS + 3)).toBe(0);
  });
});

describe('매체 응답', () => {
  it('네이버 IP 제외 목록', () => {
    expect([...naverExclusionMap([{ filterIp: '1.1.1.1', ipFilterId: 12 }, { filterIp: 'x' }])]).toEqual([['1.1.1.1', '12']]);
  });
  it('구글 캠페인별 결과 → 상태', () => {
    expect(googleBlockStatus(3, 0)).toBe('blocked');
    expect(googleBlockStatus(2, 1)).toBe('partial');
    expect(googleBlockStatus(0, 2)).toBe('failed');
    expect(googleBlockStatus(0, 0)).toBe('skipped');
  });
});

describe('구독 상품 부정클릭차단', () => {
  it('부정클릭차단만 든 상품은 추가 상품', () => {
    expect(isClickGuardOnlyPlan([{ featureKey: 'clickguard', enabled: true }])).toBe(true);
    expect(isClickGuardOnlyPlan([{ featureKey: 'clickguard', enabled: true }, { featureKey: 'automation', enabled: true }])).toBe(false);
    expect(isClickGuardOnlyPlan([])).toBe(false);
  });
  it('구독 상태로 사용 가능 여부', () => {
    expect(clickGuardAllowedFor({ status: 'active', entitlements: { clickGuardEnabled: true } })).toBe(true);
    expect(clickGuardAllowedFor({ status: 'paused', entitlements: { clickGuardEnabled: true } })).toBe(false);
    expect(clickGuardAllowedFor({ status: 'active', entitlements: {} })).toBe(false);
    expect(clickGuardAllowedFor(undefined)).toBe(false);
  });
  it('광고주 화면 기능 목록에 보인다', () => {
    expect(planFeatureList([{ featureKey: 'clickguard', enabled: true }])).toEqual([{ key: 'clickguard', label: '부정클릭차단 (네이버·구글 의심 IP 자동 차단)', limit: null }]);
  });
});

describe('메뉴', () => {
  it('플러스 서비스의 부정클릭차단 메뉴는 다른 메뉴와 같은 선 아이콘', () => {
    const item = universeMenuGroups.find(g => g.key === 'plus')?.items.find(i => i.key === 'click-guard');
    expect(item).toMatchObject({ label: '부정클릭차단', path: '/click-guard', icon: 'click-guard' });
    // 2026-12-31: 색 있는 매체 로고 대신 다른 메뉴와 같은 한 가지 색 선 아이콘
    expect(item?.brandIcons).toBeUndefined();
  });
  it('광고주 계정에는 항상 보인다(구독 없으면 잠김)', () => {
    const groups = advertiserGroupsFromKeys([]);
    expect(groups.flatMap(g => g.items).some(i => i.key === 'click-guard')).toBe(true);
  });
});
