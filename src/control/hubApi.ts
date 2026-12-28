import { apiFetch } from '../hooks/useApi';

/** 허브(통합 로그인·조직·사업 권한) API. 서버: lib/hub/routes.mjs */
export type UnitRole = 'admin' | 'member' | 'viewer';
export const UNIT_ROLE_LABEL: Record<UnitRole, string> = { admin: '관리', member: '사용', viewer: '보기만' };
export type UnitStatus = 'active' | 'paused' | 'closed';
export const UNIT_STATUS_LABEL: Record<UnitStatus, string> = { active: '운영 중', paused: '중지', closed: '종료' };
export type EmploymentStatus = 'active' | 'leave' | 'left';
export const EMPLOYMENT_LABEL: Record<EmploymentStatus, string> = { active: '재직', leave: '휴직', left: '퇴사' };

export type HubUnit = { code: string; name: string; status: UnitStatus; serviceUrl: string | null; role: UnitRole; launchUrl: string | null };
export type HubMe = { ready: boolean; units: HubUnit[] };
export type LegalEntity = { id: string; code: string; name: string; biz_no: string | null; ceo_name: string | null };
export type BusinessUnit = { code: string; name: string; legal_entity_id: string | null; status: UnitStatus; service_url: string | null; sort_order: number; member_count: number };
export type Department = { id: string; name: string; parent_id: string | null; head_user_id: string | null; sort_order: number; archived_at: string | null; member_count: number };
export type ServiceClient = { client_id: string; unit_code: string; name: string; redirect_uris: string[]; disabled_at: string | null; last_used_at: string | null; problems: string[] };
export type HubOrg = { entities: LegalEntity[]; units: BusinessUnit[]; departments: Department[]; services: ServiceClient[]; canEditStructure: boolean };
export type HubMember = {
  id: string; name: string | null; email: string; title: string | null; status: string;
  department_id: string | null; employee_no: string | null; hired_on: string | null; employment_status: EmploymentStatus;
  units: Array<{ code: string; role: UnitRole }>;
};
export type AuditEvent = {
  id: string; at: string; actor_key: string | null; actor_name: string | null; unit_code: string | null; action: string;
  target_type: string | null; target_id: string | null; before: unknown; after: unknown; ip: string | null; meta: Record<string, unknown>;
};

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  login_success: '로그인', login_failed: '로그인 실패', logout: '로그아웃', sessions_revoked: '로그아웃시키기', user_disabled: '계정 사용 중지', user_enabled: '계정 다시 사용',
  user_deleted: '계정 삭제', user_scope_changed: '담당 광고주 변경', user_roles_changed: '권한 묶음 변경', password_changed: '비밀번호 변경',
  password_change_failed: '비밀번호 변경 실패', password_reset_requested: '비밀번호 재설정 요청', invite_created: '팀원 초대', invite_reissued: '초대 링크 다시 만들기',
  invite_accepted: '초대 수락', signup_requested: '가입 신청', signup_approved: '가입 승인', signup_rejected: '가입 거절', kakao_login_linked: '카카오 연결',
  kakao_login_unlinked: '카카오 연결 해제', google_login_linked: 'Google 연결', google_login_unlinked: 'Google 연결 해제', google_only_enabled: '직원 Google 전용 로그인 켬', google_only_disabled: '직원 Google 전용 로그인 끔', claude_connected: 'Claude 연결', claude_disconnected: 'Claude 연결 해제', role_created: '권한 묶음 만들기',
  role_updated: '권한 묶음 수정', role_deleted: '권한 묶음 삭제', advertiser_account_password_reset: '광고주 계정 비밀번호 재설정', rentcar_account_created: '하우투카 업체 계정 만들기',
  sso_login: '다른 서비스 로그인', sso_login_denied: '다른 서비스 로그인 거절', sso_code_reused: '로그인 코드 재사용 시도', sso_client_auth_failed: '서비스 비밀값 불일치',
  unit_access_changed: '사업 권한 변경', staff_profile_updated: '인사 정보 변경', org_entity_updated: '법인 정보 변경', org_unit_updated: '사업 설정 변경',
  org_department_created: '부서 만들기', org_department_updated: '부서 변경',
};

const json = (body: unknown) => ({ body: JSON.stringify(body) });
export const hubApi = {
  me: () => apiFetch<HubMe>('/hub/me'),
  ssoCode: (params: Record<string, string>) => apiFetch<{ redirect: string; service: string }>('/hub/sso/code', { method: 'POST', ...json(params) }),
  org: () => apiFetch<HubOrg>('/hub/org'),
  updateEntity: (id: string, input: { name?: string; bizNo?: string; ceoName?: string }) => apiFetch<{ ok: boolean }>(`/hub/org/entities/${id}`, { method: 'PATCH', ...json(input) }),
  updateUnit: (code: string, input: { name?: string; legalEntityId?: string | null; status?: UnitStatus; serviceUrl?: string | null }) => apiFetch<{ ok: boolean }>(`/hub/org/units/${code}`, { method: 'PATCH', ...json(input) }),
  createDepartment: (input: { name: string; parentId?: string | null }) => apiFetch<{ id: string }>('/hub/org/departments', { method: 'POST', ...json(input) }),
  updateDepartment: (id: string, input: { name?: string; parentId?: string | null; headUserId?: string | null; archived?: boolean }) => apiFetch<{ ok: boolean }>(`/hub/org/departments/${id}`, { method: 'PATCH', ...json(input) }),
  members: () => apiFetch<{ items: HubMember[] }>('/hub/members'),
  setUnits: (userId: string, units: Array<{ code: string; role: UnitRole }>) => apiFetch<{ ok: boolean }>(`/hub/members/${userId}/units`, { method: 'PUT', ...json({ units }) }),
  setProfile: (userId: string, input: { departmentId?: string | null; employeeNo?: string; hiredOn?: string; employmentStatus?: EmploymentStatus }) => apiFetch<{ ok: boolean; disabled: boolean }>(`/hub/members/${userId}/profile`, { method: 'PUT', ...json(input) }),
  audit: (before = '', action = '') => apiFetch<{ items: AuditEvent[]; nextBefore: string | null }>(`/hub/audit?limit=100${before ? `&before=${before}` : ''}${action ? `&action=${action}` : ''}`),
};

/** /sso/authorize 로 넘어온 값 중 서버에 보낼 것만 고릅니다(나머지는 버림). */
export const SSO_PARAM_KEYS = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method'] as const;
export function readSsoParams(search: string): Record<string, string> | null {
  const q = new URLSearchParams(search);
  const out: Record<string, string> = {};
  for (const key of SSO_PARAM_KEYS) { const v = q.get(key); if (v) out[key] = v.slice(0, 500); }
  return out.client_id && out.redirect_uri && out.state && out.code_challenge ? out : null;
}

/** 카카오 로그인처럼 페이지를 떠났다 오는 로그인 뒤에도 /sso/authorize 로 돌아오게 잠깐 기억합니다. */
export const SSO_RETURN_KEY = 'howtom-sso-return';
export function rememberSsoReturn(path: string) {
  if (!path.startsWith('/sso/authorize?')) return;
  try { sessionStorage.setItem(SSO_RETURN_KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* 저장 못 해도 로그인은 계속 */ }
}
export function takeSsoReturn(): string | null {
  try {
    const raw = sessionStorage.getItem(SSO_RETURN_KEY);
    sessionStorage.removeItem(SSO_RETURN_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { path?: string; at?: number };
    if (typeof v.path !== 'string' || !v.path.startsWith('/sso/authorize?') || !v.at || Date.now() - v.at > 10 * 60 * 1000) return null;
    return v.path;
  } catch { return null; }
}

/** 상단 메뉴·앱 전환이 같이 쓰는 내 사업 목록(1분 동안 같은 결과를 씀). */
let meCache: { at: number; promise: Promise<HubMe> } | null = null;
export function loadHubMe(): Promise<HubMe> {
  if (!meCache || Date.now() - meCache.at > 60_000) {
    const promise = hubApi.me().catch(error => { meCache = null; throw error; });
    meCache = { at: Date.now(), promise };
  }
  return meCache.promise;
}
export function clearHubMeCache() { meCache = null; }
