import type { AuthUser } from '../context/AuthContext';

/**
 * 회사 직원: 광고주 계정이 아니고 전체 광고주를 담당하는(advertiserIds가 null) 내부 계정입니다.
 * 이 계정은 역할과 관계없이 관리 > 광고주와 설정 메뉴를 보고 씁니다(서버 lib/authHelpers.mjs와 같은 기준).
 */
export function isFullScopeStaff(user: Pick<AuthUser, 'isAdvertiserAccount' | 'advertiserIds'> | null | undefined): boolean {
  return Boolean(user && !user.isAdvertiserAccount && (user.advertiserIds === null || user.advertiserIds === undefined));
}
