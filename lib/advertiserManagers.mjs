/**
 * 광고주별 HOWTOM 내부 담당자 지정(서버 저장, 팀 전체 공유).
 * 담당자 지정은 "누가 이 광고주를 맡는지" 표시이고, 볼 수 있는 범위(app_memberships.advertiser_ids)와 함께 움직입니다:
 *  - 광고주 일부만 담당하는 팀원을 범위 밖 광고주의 담당자로 지정하면 그 광고주를 범위에 추가합니다.
 *    이건 데이터 접근을 넓히는 일이라 팀원 관리 권한(admin.users.manage)이 있는 사람만 할 수 있습니다.
 *  - 담당자에서 빼도 범위는 줄이지 않습니다(다른 일로 필요할 수 있어서). 범위는 팀원 관리에서 조정합니다.
 */

/** 이 팀원이 이 광고주를 이미 볼 수 있는지: 범위 null = 전체 광고주. */
export function memberCoversAdvertiser(advertiserIds, advertiserId) {
  if (advertiserIds === null || advertiserIds === undefined) return true;
  return Array.isArray(advertiserIds) && advertiserIds.map(String).includes(String(advertiserId));
}

/**
 * 지정 요청을 어떻게 처리할지 정합니다.
 * @returns {{ ok: true, widenScope: boolean } | { ok: false, status: number, error: string }}
 */
export function planManagerAssignment({ target, advertiserId, requesterCanManageUsers }) {
  if (!target) return { ok: false, status: 404, error: '팀원을 찾을 수 없습니다.' };
  if (target.is_advertiser_account) return { ok: false, status: 400, error: '광고주 계정은 내부 담당자로 지정할 수 없습니다.' };
  if (target.status !== 'active' && target.status !== 'invited') return { ok: false, status: 400, error: '사용 중인 팀원만 담당자로 지정할 수 있습니다.' };
  if (memberCoversAdvertiser(target.advertiser_ids, advertiserId)) return { ok: true, widenScope: false };
  if (!requesterCanManageUsers) {
    return { ok: false, status: 403, error: '이 팀원은 이 광고주를 볼 수 없어요. 팀원 관리에서 담당 광고주 범위를 먼저 넓혀 주세요.' };
  }
  return { ok: true, widenScope: true };
}

/** 범위에 광고주 하나를 더한 새 범위. 전체(null)는 그대로 둡니다. */
export function addAdvertiserToScope(advertiserIds, advertiserId) {
  if (advertiserIds === null || advertiserIds === undefined) return null;
  const list = (Array.isArray(advertiserIds) ? advertiserIds : []).map(String);
  return list.includes(String(advertiserId)) ? list : [...list, String(advertiserId)];
}

/** 연락처 입력값 정리: 이메일·전화 형식을 가볍게 확인합니다. */
export function validateContactInput({ email, phone }) {
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '이메일 형식을 확인해 주세요.';
  if (phone && !/^[0-9+\-()\s]{6,30}$/.test(phone)) return '전화번호는 숫자와 - 만 입력해 주세요.';
  return null;
}
