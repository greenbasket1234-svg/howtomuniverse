import { describe, expect, it } from 'vitest';
import { findSiteRank, liveRankScheduleKey, liveRankUrl, parseNaverAdList, siteKey, summarizeLiveRank } from '../../lib/naverLiveRank.mjs';

const HTML = `
<ol class="lst_type">
  <li><a class="tit" href="https://ader.naver.com/v1/a">제사상 전문</a><a class="lnk_url" href="https://ader.naver.com/v1/a2">www.abc.co.kr</a></li>
  <li><span class="url">https://barunjesa.co.kr/event</span><a class="url_link">barunjesa.co.kr</a></li>
  <li><a class="txt_url">smartstore.naver.com/foo</a></li>
  <li><a class="url">www.abc.co.kr</a></li>
</ol>
<a class="url">naver.com</a>`;

describe('사이트 주소 비교 키', () => {
  it('프로토콜·www·경로를 떼고 소문자로', () => {
    expect(siteKey('https://www.Example.co.kr/abc?x=1')).toBe('example.co.kr');
    expect(siteKey('m.barunjesa.co.kr')).toBe('m.barunjesa.co.kr');
  });
  it('네이버 안 주소는 첫 경로까지', () => {
    expect(siteKey('https://smartstore.naver.com/foo/products/1')).toBe('smartstore.naver.com/foo');
  });
  it('주소가 아니면 null', () => {
    expect(siteKey('')).toBeNull();
    expect(siteKey('제사상')).toBeNull();
  });
});

describe('광고 목록 읽기', () => {
  it('표시 URL 순서대로, 같은 광고는 한 번만', () => {
    expect(parseNaverAdList(HTML)).toEqual([
      { position: 1, site: 'abc.co.kr' },
      { position: 2, site: 'barunjesa.co.kr' },
      { position: 3, site: 'smartstore.naver.com/foo' },
    ]);
  });
  it('우리 사이트 순위', () => {
    const ads = parseNaverAdList(HTML);
    expect(findSiteRank(ads, 'http://www.barunjesa.co.kr')).toBe(2);
    expect(findSiteRank(ads, 'https://smartstore.naver.com/foo')).toBe(3);
    expect(findSiteRank(ads, 'other.com')).toBeNull();
    expect(findSiteRank([{ position: 1, site: 'm.barunjesa.co.kr' }], 'barunjesa.co.kr')).toBe(1);
  });
});

describe('확인 결과 정리', () => {
  it('찾음 / 안 보임 / 목록 없음', () => {
    expect(summarizeLiveRank({ httpStatus: 200, html: HTML, mySite: 'barunjesa.co.kr' })).toMatchObject({ status: 'found', rank: 2, adCount: 3 });
    expect(summarizeLiveRank({ httpStatus: 200, html: HTML, mySite: 'zzz.com' })).toMatchObject({ status: 'not_shown', rank: null, adCount: 3 });
    expect(summarizeLiveRank({ httpStatus: 200, html: '<p></p>', mySite: 'zzz.com' })).toMatchObject({ status: 'no_ads' });
  });
  it('막힘·오류·사이트 없음', () => {
    expect(summarizeLiveRank({ httpStatus: 429, html: '', mySite: 'a.com' })).toMatchObject({ status: 'blocked' });
    expect(summarizeLiveRank({ httpStatus: 200, html: '<p>자동입력 방지 문자</p>', mySite: 'a.com' })).toMatchObject({ status: 'blocked' });
    expect(summarizeLiveRank({ httpStatus: 500, html: '', mySite: 'a.com' })).toMatchObject({ status: 'error' });
    expect(summarizeLiveRank({ httpStatus: 200, html: HTML, mySite: null })).toMatchObject({ status: 'no_site' });
  });
});

describe('예약 시각과 주소', () => {
  it('한국 시간 10·14·18시 20분에만', () => {
    expect(liveRankScheduleKey(new Date('2026-12-17T01:20:30Z'))).toBe('2026-12-17-10');
    expect(liveRankScheduleKey(new Date('2026-12-17T05:20:00Z'))).toBe('2026-12-17-14');
    expect(liveRankScheduleKey(new Date('2026-12-17T01:21:00Z'))).toBeNull();
    expect(liveRankScheduleKey(new Date('2026-12-17T02:20:00Z'))).toBeNull();
  });
  it('PC·모바일 광고 목록 주소', () => {
    expect(liveRankUrl('제사상', 'PC')).toContain('https://ad.search.naver.com/');
    expect(liveRankUrl('제사상', 'MOBILE')).toContain('https://m.ad.search.naver.com/');
  });
});
