import type { AuthUser } from '../context/AuthContext';

/**
 * 회사 직원: 광고주 계정이 아니고 전체 광고주를 담당하는(advertiserIds가 null) 내부 계정입니다.
 * 이 계정은 역할과 관계없이 관리 > 광고주와 설정 메뉴를 보고 씁니다(서버 lib/authHelpers.mjs와 같은 기준).
 */
export function isFullScopeStaff(user: Pick<AuthUser, 'isAdvertiserAccount' | 'advertiserIds'> | null | undefined): boolean {
  return Boolean(user && !user.isAdvertiserAccount && (user.advertiserIds === null || user.advertiserIds === undefined));
}

/** 업무 > 정산 권한(서버 lib/adLedger.mjs의 SETTLEMENT_PERMISSION과 같음). 팀원 관리에서 '정산 담당' 역할로 줍니다. */
export const SETTLEMENT_PERMISSION = 'settlement.manage';
/** 정산을 볼 수 있는지: 최고관리자(대표)이거나, 전체 광고주를 맡은 직원 중 '정산 담당' 역할이 있는 사람 */
export function canSeeSettlement(user: Pick<AuthUser, 'isAdvertiserAccount' | 'advertiserIds' | 'isOwner' | 'permissionKeys'> | null | undefined): boolean {
  if (!user || user.isAdvertiserAccount) return false;
  if (user.isOwner) return true;
  return isFullScopeStaff(user) && Boolean(user.permissionKeys?.includes(SETTLEMENT_PERMISSION));
}

/** 업무 > 지출요청 처리·연차 승인·사무실 IP(서버 lib/hr.mjs의 HR_PERMISSION과 같음). 팀원 관리에서 '인사 담당' 역할로 줍니다. */
export const HR_PERMISSION = 'hr.manage';
export function canManageHr(user: Pick<AuthUser, 'isAdvertiserAccount' | 'advertiserIds' | 'isOwner' | 'permissionKeys'> | null | undefined): boolean {
  if (!user || user.isAdvertiserAccount) return false;
  if (user.isOwner) return true;
  return isFullScopeStaff(user) && Boolean(user.permissionKeys?.includes(HR_PERMISSION));
}

/** 회사 전체 > 통합 대시보드(서버 lib/hub/dashboard/cards.mjs의 dashboardAccess와 같은 기준). 팀원 관리에서 '통합 대시보드' 역할로 줍니다. */
export const DASHBOARD_PERMISSION = 'hub.dashboard.view';
export function canOpenDashboard(user: Pick<AuthUser, 'isAdvertiserAccount' | 'advertiserIds' | 'isOwner' | 'permissionKeys'> | null | undefined): boolean {
  if (!user || user.isAdvertiserAccount) return false;
  if (user.isOwner) return true;
  return isFullScopeStaff(user) && Boolean(user.permissionKeys?.includes(SETTLEMENT_PERMISSION) || user.permissionKeys?.includes(DASHBOARD_PERMISSION));
}
