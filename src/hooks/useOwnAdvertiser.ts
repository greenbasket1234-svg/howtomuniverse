import { useMemo } from 'react';
import { useAuth, type AuthUser } from '../context/AuthContext';
import type { Advertiser } from '../data/advertisers';

/**
 * 볼 수 있는 광고주가 정확히 1곳인 계정이면 그 광고주 ID를 돌려줍니다.
 * - 광고주 포털 계정(isAdvertiserAccount): 만들 때 항상 광고주 1곳에 묶입니다.
 * - 담당 광고주가 1곳으로 정해진 팀원 계정: 그 1곳만 볼 수 있습니다.
 * 최초 관리자(owner)나 전체 광고주를 보는 계정(advertiserIds=null), 담당이 여럿인 계정은 null.
 */
export function singleAdvertiserIdOf(user: AuthUser | null | undefined): string | null {
  if (!user || user.isOwner) return null;
  return Array.isArray(user.advertiserIds) && user.advertiserIds.length === 1 ? String(user.advertiserIds[0]) : null;
}

/**
 * 볼 수 있는 광고주가 1곳뿐인 계정이면 그 광고주를 돌려줍니다(아니면 null).
 * 그 1곳을 광고주 선택의 기본값이자 유일한 선택지로 씁니다.
 * 목록은 서버 응답(useAdvertisers) 중 계정의 광고주 ID와 같은 것만 고릅니다. 요청이 실패해
 * 예전에 저장된 목록(다른 사용자 것일 수 있음)으로 대체되어도 엉뚱한 광고주를 고르지 않게 합니다.
 */
export function useOwnAdvertiser(advertisers: Advertiser[]): Advertiser | null {
  const { user } = useAuth();
  const ownId = singleAdvertiserIdOf(user);
  return useMemo(() => (ownId ? advertisers.find(a => String(a.id) === ownId) ?? null : null), [advertisers, ownId]);
}

/**
 * 담당 광고주 범위가 정해진 계정인지(광고주 포털 계정, 담당 광고주가 정해진 팀원).
 * 이런 계정은 "전체 광고주" 대상 자동화 규칙을 만들거나 볼 수 없습니다(서버도 막습니다).
 */
export function isAdvertiserScoped(user: AuthUser | null | undefined): boolean {
  if (!user || user.isOwner) return false;
  return Boolean(user.isAdvertiserAccount) || Array.isArray(user.advertiserIds);
}
