/**
 * 설정 > 내 정보: 지금 로그인한 계정의 표시 정보를 만듭니다.
 * requester는 resolveRequestUser 결과, row는 app_users + app_memberships 한 줄입니다(최초 관리자는 DB에 없어 ownerTitle을 씁니다).
 */
export function buildMyProfile(requester, { row = null, roleNames = [], ownerTitle = '' } = {}) {
  const ids = requester.advertiserIds;
  return {
    name: requester.name || '',
    email: requester.email || '',
    title: (requester.isOwner ? ownerTitle : row?.title) || '',
    status: requester.status || '',
    roleNames: requester.isOwner ? ['최초 관리자'] : roleNames,
    // null이면 전체 광고주, 숫자면 담당 광고주 수
    advertiserCount: ids == null ? null : ids.length,
    lastLoginAt: row?.last_login_at ? new Date(row.last_login_at).toISOString() : null,
  };
}
