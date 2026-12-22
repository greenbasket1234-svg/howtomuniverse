import { normalizeAdvertiserName } from '../utils/advertiserMatch';

/**
 * 소재 분석: 상단 광고주 필터(글로벌)를 먼저 적용하고,
 * 화면 안 광고주 선택은 그 범위 안에서만 고를 수 있게 합니다.
 * - 상단에서 고른 광고주명이 정확히 일치하면 그 광고주만, 아니면 부분 일치로 거릅니다.
 * - 화면 주소(?advertiser=)에 남아 있는 다른 광고주는 무시합니다.
 * - 범위 안 광고주가 하나뿐이면(상단에서 골랐거나, 광고주 로그인) 그 광고주로 고정합니다.
 */
export type CreativeAdvertiserScope = {
  /** 상단 필터 범위 안의 광고주 목록 */
  advertisers: string[];
  /** 실제로 적용할 광고주 ('' = 범위 안 전체) */
  advertiser: string;
  /** 화면 안 선택 대신 고정 표시할 광고주 ('' = 선택 상자 표시) */
  locked: string;
  /** 광고주 이름이 상단 필터 범위에 드는지 */
  inScope: (brand: string) => boolean;
};

export function scopeCreativeAdvertisers(
  brands: string[],
  globalFilter: string,
  pageAdvertiser: string,
  isAdmin: boolean,
): CreativeAdvertiserScope {
  const q = normalizeAdvertiserName(globalFilter || '');
  const unique = [...new Set(brands.filter(Boolean))];
  const exact = q ? unique.some(b => normalizeAdvertiserName(b) === q) : false;
  const inScope = (brand: string) => {
    if (!q) return true;
    const n = normalizeAdvertiserName(brand || '');
    return exact ? n === q : n.includes(q);
  };
  const advertisers = unique.filter(inScope).sort((a, b) => a.localeCompare(b, 'ko'));
  const locked = advertisers.length === 1 && (!isAdmin || !!q) ? advertisers[0] : '';
  const advertiser = locked || (advertisers.includes(pageAdvertiser) ? pageAdvertiser : '');
  return { advertisers, advertiser, locked, inScope };
}
