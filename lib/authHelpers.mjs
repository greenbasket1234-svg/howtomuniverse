/**
 * authHelpers.mjs – Universe 보안 순수 함수 모음
 *
 * server.mjs 와 테스트 코드가 동일한 구현을 공유하도록
 * 부작용 없는 순수 함수만 이 파일에 모읍니다.
 */
import dns from 'node:dns';

// ── SSRF 방어 ─────────────────────────────────────────────────────────────────
export function _isPrivateIp(ip) {
  // IPv4 사설·루프백·링크로컬·메타데이터 서버 범위
  const v4Private = [
    /^127\./,                      // 127.0.0.0/8 loopback
    /^10\./,                       // 10.0.0.0/8
    /^172\.(1[6-9]|2\d|3[01])\./,  // 172.16.0.0/12
    /^192\.168\./,                 // 192.168.0.0/16
    /^169\.254\./,                 // 169.254.0.0/16 link-local / AWS metadata
    /^0\./,                        // 0.0.0.0/8
    /^(::1|::ffff:127\.|fc|fd)/i,  // IPv6 loopback, ULA
  ];
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  return v4Private.some(r => r.test(ip));
}

export const SSRF_BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal', '169.254.169.254']);

export async function validateSsrfUrl(rawUrl) {
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw Object.assign(new Error('유효한 URL 형식이 아닙니다.'), { status: 400 }); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('http/https URL만 허용됩니다.'), { status: 400 });
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (SSRF_BLOCKED_HOSTS.has(hostname)) {
    throw Object.assign(new Error('접근이 차단된 호스트입니다.'), { status: 400 });
  }
  // 순수 IP 주소로 입력된 경우도 차단
  if (_isPrivateIp(hostname)) {
    throw Object.assign(new Error('사설 IP 주소로의 요청은 허용되지 않습니다.'), { status: 400 });
  }
  // DNS 조회로 실제 IP 확인
  try {
    const addrs = await dns.promises.lookup(hostname, { all: true });
    for (const { address } of addrs) {
      if (_isPrivateIp(address)) {
        throw Object.assign(new Error('내부 네트워크 주소로 확인된 호스트입니다.'), { status: 400 });
      }
    }
  } catch (e) {
    if (e.status === 400) throw e;
    throw Object.assign(new Error(`호스트 조회에 실패했습니다: ${e.message}`), { status: 400 });
  }
  return parsed;
}

// ── BOLA/IDOR 방어 ────────────────────────────────────────────────────────────
/**
 * 요청자가 특정 광고주 리소스에 접근할 수 있는지 확인합니다.
 *
 * - advertiserId가 없으면 "광고주 미지정 공용 데이터"로 보고 허용합니다.
 * - isOwner(관리자)이면 항상 허용합니다.
 * - advertiserIds가 null이면: 멤버십 있는 팀원(전체 광고주 담당)은 허용, 광고주 계정은 거부합니다.
 *   (멤버십 없는 사용자는 resolveRequestUser 단계에서 이미 걸러집니다)
 *   (예전 코드: `!user.advertiserIds` → true → 전체 허용 → BOLA P0 취약점)
 * - advertiserIds 배열에 포함된 경우만 허용합니다.
 */
export function canAccessAdvertiser(user, advertiserId) {
  if (!advertiserId) return true;
  if (!user) return false;
  if (user.isOwner) return true;
  // 멤버십이 없는 사용자는 resolveRequestUser가 아예 요청자로 인정하지 않습니다(null 반환).
  // 그래서 여기까지 온 팀원의 advertiserIds === null은 "전체 광고주 담당"입니다 - 팀원 등록 API가 그렇게
  // 저장하고, 광고주·캠페인 목록 API도 전체를 보여줍니다. 예전엔 여기서만 막아서 목록에서 고른 캠페인을
  // 열거나 바꿀 때 "접근 권한 없음"이 났습니다. 광고주 계정은 항상 광고주 1곳이어야 하므로 계속 거부합니다.
  if (user.advertiserIds === null) return !user.isAdvertiserAccount;
  // 그 밖에 배열이 아니면(미검증 등) → 거부
  if (!Array.isArray(user.advertiserIds)) return false;
  return user.advertiserIds.includes(advertiserId);
}

/**
 * 요청자가 볼 수 있는 광고주 범위.
 * - null: 전체 광고주(최초 관리자, 담당 광고주가 정해지지 않은 팀원)
 * - 배열: 그 광고주들만(광고주 계정, 담당 광고주가 정해진 팀원). 광고주 계정은 범위가 비어 있으면
 *   아무 광고주도 보지 못합니다(전체로 넓어지지 않음).
 */
export function advertiserScopeOf(user) {
  if (!user) return [];
  if (user.isOwner) return null;
  if (user.advertiserIds === null && !user.isAdvertiserAccount) return null;
  return Array.isArray(user.advertiserIds) ? user.advertiserIds.map(String) : [];
}

/**
 * 범위가 정해진 요청자라면 SQL 조건("광고주가 범위 안에 있음")을 만들어 params에 값을 더합니다.
 * 광고주가 지정되지 않은 행(advertiser_id IS NULL, 전체 광고주 대상 규칙·기록)은 범위가 정해진
 * 요청자에게 보이지 않습니다. 전체 광고주를 보는 요청자면 null(조건 없음)을 돌려줍니다.
 */
export function scopedAdvertiserClause(user, params, column = 'advertiser_id') {
  const scope = advertiserScopeOf(user);
  if (scope === null) return null;
  params.push(scope);
  return `${column}::text = ANY($${params.length}::text[])`;
}

/**
 * 광고주 계정(is_advertiser_account=true)에 저장된 광고주 범위를 요청자 정보로 바꿉니다.
 * 광고주 계정은 범위가 비어 있거나(null) 잘못 저장되어도 "전체"가 되지 않고 빈 범위가 됩니다.
 */
export function normalizeAdvertiserIds(isAdvertiserAccount, advertiserIds) {
  if (!isAdvertiserAccount) return advertiserIds ?? null;
  return Array.isArray(advertiserIds) ? advertiserIds.filter(Boolean).map(String) : [];
}

/** 광고주 계정의 범위로 저장해도 되는 값인지: 광고주 정확히 1곳만 허용합니다. */
export function validAdvertiserAccountScope(advertiserIds) {
  return Array.isArray(advertiserIds) && advertiserIds.length === 1 && typeof advertiserIds[0] === 'string' && advertiserIds[0].trim() !== '';
}

/**
 * 회사 직원(광고주 계정이 아니고 전체 광고주를 담당하는 내부 계정)은 역할과 관계없이
 * 관리 > 광고주와 설정 메뉴(구독 상품·결제 내역 포함)를 쓰므로 이 권한을 늘 갖습니다(2026-12-16 결정).
 * 광고주 일부만 담당하는 팀원 계정(광고주 측 로그인 포함)은 역할에 준 권한만 씁니다.
 */
export const STAFF_BASE_PERMISSIONS = ['advertisers.view', 'advertisers.manage', 'settings.manage', 'admin.plans.manage'];

export function isFullScopeStaff(isAdvertiserAccount, advertiserIds) {
  return !isAdvertiserAccount && (advertiserIds === null || advertiserIds === undefined);
}

export function withStaffBasePermissions(permissionKeys, isAdvertiserAccount, advertiserIds) {
  const keys = Array.isArray(permissionKeys) ? permissionKeys : [];
  if (!isFullScopeStaff(isAdvertiserAccount, advertiserIds)) return [...keys];
  return [...new Set([...keys, ...STAFF_BASE_PERMISSIONS])];
}
