// ============================================================
// 로그인 화면에서 직접 가입 신청한 사람(app_users.status='pending') 승인
// ------------------------------------------------------------
// 두 가지로 승인합니다.
// 1) 회사 직원으로 승인 (설정 > 팀원 관리): 역할과 담당 광고주 범위를 반드시 직접 고릅니다.
//    예전에는 범위를 안 보내면 "전체 광고주"가 되어, 광고주 측 사람이 모든 광고주 데이터를
//    볼 수 있게 승인될 수 있었습니다(2026-12-22 고영주·노멜 건). 이제 "전체 광고주"도
//    명시적으로 골라야 합니다.
// 2) 광고주 계정으로 승인 (팀원 관리 또는 광고주 > 포털 계정): 광고주 1곳만 보는 포털 계정이
//    되고(is_advertiser_account=true), 팀원 관리 목록에서 빠지고 포털 계정 목록에 보입니다.
//
// 거절된 신청의 이메일은 광고주 계정 발급·광고주 초대·팀원 초대에 다시 쓸 수 있게
// 그 거절된 행을 지우고 진행합니다(로그인한 적 없는 신청 기록이라 지워도 안전).
// ============================================================

export const SCOPE_REQUIRED_ERROR = '담당 광고주를 고르거나 "전체 광고주"를 직접 골라 주세요.';
export const SCOPE_ALL_DENIED_ERROR = '전체 광고주 범위로 승인할 권한이 없습니다. 담당 광고주를 골라 주세요.';
export const SCOPE_OUTSIDE_ERROR = '접근 권한이 없는 광고주가 포함되어 있습니다.';
export const ROLE_REQUIRED_ERROR = '역할을 하나 이상 골라 주세요.';
export const ADVERTISER_REQUIRED_ERROR = '이 계정이 볼 광고주를 골라 주세요.';

/**
 * 직원 승인 요청 본문에서 담당 광고주 범위를 정합니다.
 * - allAdvertisers === true 이고 advertiserIds를 보내지 않았을 때만 전체(null).
 * - advertiserIds가 비어 있지 않은 배열이면 그 광고주만.
 * - 둘 다 아니면 오류(조용히 전체 광고주가 되지 않게).
 * @param {{ allAdvertisers?: unknown, advertiserIds?: unknown }} body
 * @param {{ requesterAdvertiserIds: string[] | null, canAccess: (id: string) => boolean }} ctx
 * @returns {{ ok: true, advertiserIds: string[] | null } | { ok: false, status: number, error: string }}
 */
export function planStaffApprovalScope(body, ctx) {
  const ids = Array.isArray(body?.advertiserIds)
    ? [...new Set(body.advertiserIds.map(x => String(x ?? '').trim()).filter(Boolean))]
    : [];
  if (ids.length) {
    if (ids.some(id => !ctx.canAccess(id))) return { ok: false, status: 403, error: SCOPE_OUTSIDE_ERROR };
    return { ok: true, advertiserIds: ids };
  }
  if (body?.allAdvertisers === true) {
    if (ctx.requesterAdvertiserIds) return { ok: false, status: 403, error: SCOPE_ALL_DENIED_ERROR };
    return { ok: true, advertiserIds: null };
  }
  return { ok: false, status: 400, error: SCOPE_REQUIRED_ERROR };
}

/** 요청 본문의 역할 ID 목록을 정리합니다(빈 값·중복 제거). */
export function cleanRoleIds(roleIds) {
  return Array.isArray(roleIds) ? [...new Set(roleIds.map(x => String(x ?? '').trim()).filter(Boolean))] : [];
}

/** 광고주 계정 승인 본문에서 광고주 1곳을 꺼냅니다. */
export function advertiserIdForApproval(body) {
  const id = String(body?.advertiserId ?? '').trim();
  return id && id.length <= 120 ? id : '';
}

/**
 * 이미 같은 이메일의 계정 행이 있을 때, 그 행이 "거절된 가입 신청"이라 지우고 새로 만들어도 되는지.
 * 광고주 계정·최초 관리자·다른 상태는 지우지 않습니다.
 */
export function isReusableRejectedSignup(row) {
  return Boolean(row && row.status === 'rejected' && !row.is_advertiser_account && !row.is_owner);
}

/** 가입 신청(승인 대기)이 들어와 있는 이메일로 광고주 계정을 만들려 할 때 안내 문구. */
export const PENDING_SIGNUP_FOR_ADVERTISER_MSG = '이 이메일로 가입 신청이 들어와 있어요. 광고주 > 포털 계정 맨 위 "가입 신청 승인 대기"에서 광고주를 골라 광고주 계정으로 승인해 주세요.';
