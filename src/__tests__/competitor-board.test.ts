import { describe, expect, it } from 'vitest';
import {
  BOARD_FREE_LIMITS, boardItemToJson, boardLimitError, buildStudioParams, buildSummaryPrompt, canSeeCompetitorRow, decodeShot,
  domainOf, needsRecheck, normalizeHttpUrl, parseBoardItemInput, parseCompetitorInput, parseGoogleAdvertiserId, parseMetaPageId,
  parseStartDate, parseSummary, runningDays,
} from '../../lib/competitorBoard.mjs';
import { canAccessAdvertiser } from '../../lib/authHelpers.mjs';
import { libraryLinks, parseMetaPageId as clientMetaId, runningLabel } from '../intelligence/external/competitorBoard';
import { ADVERTISER_ALWAYS_MENU_KEYS, advertiserGroupsFromKeys } from '../data/advertiserMenu';
import { universeMenuGroups } from '../data/universeMenu';

const ADV = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const advertiserUser = { id: 'u1', isAdvertiserAccount: true, advertiserIds: [ADV] };
const staffAll = { id: 's1', isAdvertiserAccount: false, advertiserIds: null };

describe('경쟁사 광고 보드: 접근 범위', () => {
  it('광고주 계정은 회사 공통 경쟁사(advertiser_id 없음)를 볼 수 없어요', () => {
    expect(canSeeCompetitorRow(advertiserUser, null, canAccessAdvertiser)).toBe(false);
    expect(canSeeCompetitorRow(staffAll, null, canAccessAdvertiser)).toBe(true);
  });
  it('광고주 계정은 자기 광고주 것만 봐요', () => {
    expect(canSeeCompetitorRow(advertiserUser, ADV, canAccessAdvertiser)).toBe(true);
    expect(canSeeCompetitorRow(advertiserUser, OTHER, canAccessAdvertiser)).toBe(false);
    expect(canSeeCompetitorRow(null, ADV, canAccessAdvertiser)).toBe(false);
  });
});

describe('경쟁사 광고 보드: 무료 한도', () => {
  it('유료가 아니면 경쟁사 3곳·광고 20개에서 막혀요', () => {
    expect(boardLimitError('competitors', { pro: false, used: BOARD_FREE_LIMITS.competitors - 1 })).toBe('');
    expect(boardLimitError('competitors', { pro: false, used: BOARD_FREE_LIMITS.competitors })).toContain('유료 플랜');
    expect(boardLimitError('items', { pro: false, used: BOARD_FREE_LIMITS.items })).toContain('20개');
  });
  it('유료면 무료 한도가 없고 서버 최대치에서만 막혀요', () => {
    expect(boardLimitError('items', { pro: true, used: 500 })).toBe('');
    expect(boardLimitError('items', { pro: true, used: 1000 })).toContain('1000개');
  });
});

describe('경쟁사 광고 보드: 입력 확인', () => {
  it('메타 페이지 ID와 구글 광고주 ID를 주소에서 뽑아요', () => {
    expect(parseMetaPageId('https://www.facebook.com/ads/library/?active_status=all&view_all_page_id=104567890123&search_type=page')).toBe('104567890123');
    expect(parseMetaPageId('123456789')).toBe('123456789');
    expect(parseMetaPageId('그냥 이름')).toBe('');
    expect(clientMetaId('https://www.facebook.com/ads/library/?view_all_page_id=987654321')).toBe('987654321');
    expect(parseGoogleAdvertiserId('https://adstransparency.google.com/advertiser/AR16735076323512287233?region=KR')).toBe('AR16735076323512287233');
    expect(parseGoogleAdvertiserId('AR12')).toBe('');
  });
  it('주소·도메인·날짜를 확인해요', () => {
    expect(normalizeHttpUrl('javascript:alert(1)')).toBe('');
    expect(normalizeHttpUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(domainOf('https://www.Example.co.kr/shop')).toBe('example.co.kr');
    expect(domainOf('example.com')).toBe('example.com');
    const now = new Date('2026-12-31T00:00:00+09:00');
    expect(parseStartDate('2026-12-01', now)).toBe('2026-12-01');
    expect(parseStartDate('2027-02-01', now)).toBeNull();
    expect(parseStartDate('12/01/2026', now)).toBeNull();
  });
  it('경쟁사 이름이 없거나 메타 페이지를 못 읽으면 막아요', () => {
    expect(parseCompetitorInput({ name: '' }).error).toBeTruthy();
    expect(parseCompetitorInput({ name: '행복과일', metaPage: 'facebook 페이지' }).error).toContain('메타 페이지');
    const ok = parseCompetitorInput({ name: '행복과일', websiteUrl: 'https://www.happy.kr', metaPage: '1234567' });
    expect(ok.value).toMatchObject({ name: '행복과일', website_url: 'happy.kr', meta_page_id: '1234567', priority: 'normal' });
  });
  it('광고 입력: 링크는 http(s)만, 후킹은 8개까지', () => {
    expect(parseBoardItemInput({ url: 'ftp://x' }).error).toContain('http');
    const ok = parseBoardItemInput({ platform: '메타', url: 'https://www.facebook.com/ads/library/?id=1', hookTypes: 'a,b,c,d,e,f,g,h,i', adStartedAt: '2026-11-01' }, { now: new Date('2026-12-31T00:00:00+09:00') });
    expect(ok.value?.hook_types).toHaveLength(8);
    expect(ok.value?.platform).toBe('메타');
    expect(parseBoardItemInput({ platform: '모르는매체' }).value?.platform).toBe('기타');
  });
  it('캡처는 이미지 data URL만, 크기를 확인해요', () => {
    expect(decodeShot('data:text/html;base64,PGgxPg==').error).toBeTruthy();
    const ok = decodeShot(`data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}`);
    expect(ok.mime).toBe('image/png');
    expect(ok.bytes?.length).toBe(9);
    const big = decodeShot(`data:image/jpeg;base64,${Buffer.alloc(1_600_000).toString('base64')}`);
    expect(big.error).toContain('1.5MB');
  });
});

describe('경쟁사 광고 보드: 오래 켜진 광고와 확인', () => {
  const base = { ad_started_at: '2026-11-01T00:00:00Z', created_at: '2026-11-10T00:00:00Z' };
  it('시작일부터 마지막으로 켜져 있는 걸 확인한 날까지 세요', () => {
    expect(runningDays({ ...base, ad_status: 'active', last_seen_at: '2026-12-10T00:00:00Z' })).toBe(40);
    expect(runningDays({ ...base, ad_status: 'inactive', ad_stopped_at: '2026-11-05T00:00:00Z' })).toBe(5);
    expect(runningDays({ created_at: '2026-11-10T00:00:00Z' })).toBeNull();
  });
  it('켜진 광고를 7일 넘게 확인하지 않으면 확인할 때예요', () => {
    const now = new Date('2026-12-31T00:00:00Z').getTime();
    expect(needsRecheck({ ad_status: 'active', last_seen_at: '2026-12-20T00:00:00Z' }, now)).toBe(true);
    expect(needsRecheck({ ad_status: 'active', last_seen_at: '2026-12-29T00:00:00Z' }, now)).toBe(false);
    expect(needsRecheck({ ad_status: 'inactive', last_seen_at: '2026-01-01T00:00:00Z' }, now)).toBe(false);
  });
  it('화면용 모양: 30일 넘으면 오래 켜진 광고, 캡처가 있으면 shotId', () => {
    const json = boardItemToJson({ id: 'r1', competitor_id: 'c1', competitor_name: '행복과일', platform: '메타', ...base, ad_status: 'active', last_seen_at: '2026-12-10T00:00:00Z', shot_id: 's1', thumbnail_url: 'https://x/y.png', hook_types: ['가격·할인'] }, new Date('2026-12-12T00:00:00Z').getTime());
    expect(json).toMatchObject({ longRunning: true, runningDays: 40, shotId: 's1', thumbnailUrl: '', needsRecheck: false, adStartedAt: '2026-11-01' });
    expect(runningLabel({ runningDays: 40, adStatus: 'active' })).toBe('게재 40일째');
    expect(runningLabel({ runningDays: 5, adStatus: 'inactive' })).toBe('5일 게재 후 끝남');
  });
});

describe('경쟁사 광고 보드: AI 정리', () => {
  it('문구가 없는 광고(캡처만)는 빼고 보내요', () => {
    const { prompt, used, skipped } = buildSummaryPrompt({ advertiserName: '그린바스켓', items: [
      { competitor_name: 'A', platform: '메타', headline: '오늘만 50% 할인', body: '산지 직송', cta: '구매하기', hook_types: ['가격·할인'], ad_started_at: '2026-11-01', last_seen_at: '2026-12-10', ad_status: 'active' },
      { competitor_name: 'B', platform: '구글' },
    ] });
    expect(used).toBe(1);
    expect(skipped).toBe(1);
    expect(prompt).toContain('오래 켜진 광고');
    expect(prompt).toContain('오늘만 50% 할인');
  });
  it('AI 답은 정해진 모양만 받아요', () => {
    expect(parseSummary('아무 말')).toBeNull();
    const ok = parseSummary('```json\n{"summary":"할인 강조가 많아요","patterns":[{"title":"가격 강조","detail":"첫 줄에 할인율","count":3}],"ideas":["우리 산지 이야기로"],"cautions":[]}\n```');
    expect(ok?.patterns[0]).toEqual({ title: '가격 강조', detail: '첫 줄에 할인율', count: 3 });
  });
});

describe('경쟁사 광고 보드: 제작소로 보내기', () => {
  it('그대로 따라 하지 말라는 요청을 붙이고, 제작소 한도(500자) 안으로 보내요', () => {
    const qs = buildStudioParams({ advertiserName: '그린바스켓', competitorName: '행복과일', item: { platform: '메타', hook_types: ['가격·할인'], headline: '오늘만 50%', body: '가'.repeat(1000), cta: '구매하기', content_type: '이미지' } });
    expect(qs.get('patternAdvertiser')).toBe('그린바스켓');
    expect(qs.get('patternHook')).toBe('가격·할인');
    expect(qs.get('patternChannel')).toBe('메타');
    const req = qs.get('patternRequest') || '';
    expect(req).toContain('그대로 따라 하지 말고');
    expect(req.length).toBeLessThanOrEqual(480);
  });
});

describe('경쟁사 광고 보드: 바로 열기와 메뉴', () => {
  it('메타는 페이지 ID가 있으면 그 페이지 광고만, 없으면 검색어로 한국 광고를 열어요', () => {
    const byPage = libraryLinks({ name: '행복과일', searchKeyword: '', websiteUrl: '', metaPageId: '123456789', googleAdvertiserId: '' });
    expect(byPage.find(l => l.key === 'meta')?.url).toContain('view_all_page_id=123456789');
    expect(byPage.find(l => l.key === 'meta')?.url).toContain('country=KR');
    const byName = libraryLinks({ name: '행복 과일', searchKeyword: '', websiteUrl: 'happy.kr', metaPageId: '', googleAdvertiserId: 'AR123' });
    expect(byName.find(l => l.key === 'meta')?.url).toContain('q=%ED%96%89%EB%B3%B5%20%EA%B3%BC%EC%9D%BC');
    expect(byName.find(l => l.key === 'google')?.url).toBe('https://adstransparency.google.com/advertiser/AR123?region=KR');
    expect(byName.map(l => l.key)).toEqual(['meta', 'google', 'tiktok', 'naver', 'daum']);
  });
  it('광고주 계정 메뉴에 경쟁사 광고 보드가 항상 보여요(광고 보드 탭만)', () => {
    expect(ADVERTISER_ALWAYS_MENU_KEYS).toContain('competitor-board');
    const groups = advertiserGroupsFromKeys([], universeMenuGroups);
    const content = groups.find(g => g.key === 'content');
    expect(content?.items.map(i => i.key)).toEqual(['market-insights']);
    expect(content?.items[0].path).toBe('/insights/competitors');
    expect(content?.items[0].tabs).toBeUndefined();
  });
});
