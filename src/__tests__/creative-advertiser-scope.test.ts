import { describe, expect, it } from 'vitest';
import { scopeCreativeAdvertisers } from '../analytics/creativeAdvertiserScope';

const brands = ['HOWTOM', '온동물병원', '다방이사', '서울우리아이치과', '서울치과'];

describe('소재 분석 광고주 범위', () => {
  it('상단에서 HOWTOM을 고르면 주소에 남은 온동물병원은 무시하고 HOWTOM으로 고정', () => {
    const s = scopeCreativeAdvertisers(brands, 'HOWTOM', '온동물병원', true);
    expect(s.advertisers).toEqual(['HOWTOM']);
    expect(s.advertiser).toBe('HOWTOM');
    expect(s.locked).toBe('HOWTOM');
    expect(s.inScope('온동물병원')).toBe(false);
  });

  it('상단 필터가 비어 있으면 관리자는 전체에서 고를 수 있음', () => {
    const s = scopeCreativeAdvertisers(brands, '', '온동물병원', true);
    expect(s.advertisers).toHaveLength(5);
    expect(s.advertiser).toBe('온동물병원');
    expect(s.locked).toBe('');
  });

  it('정확히 같은 이름이 있으면 그 광고주만 (부분 일치 광고주 제외)', () => {
    const s = scopeCreativeAdvertisers(brands, '서울치과', '', true);
    expect(s.advertisers).toEqual(['서울치과']);
  });

  it('부분 검색이면 범위 안 여러 광고주 중에서 고르게 함', () => {
    const s = scopeCreativeAdvertisers(brands, '서울', '다방이사', true);
    expect(s.advertisers).toEqual(['서울우리아이치과', '서울치과']);
    expect(s.advertiser).toBe('');
    expect(s.locked).toBe('');
  });

  it('광고주 로그인(광고주 1곳)은 그대로 고정', () => {
    const s = scopeCreativeAdvertisers(['다방이사'], '', '', false);
    expect(s.locked).toBe('다방이사');
    expect(s.advertiser).toBe('다방이사');
  });
});
