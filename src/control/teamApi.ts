import { apiFetch } from '../hooks/useApi';

export type TeamUserRow = {
  id: string;
  email: string;
  name: string;
  title: string | null;
  department: string | null;
  status: 'pending' | 'invited' | 'active' | 'disabled' | 'rejected';
  is_owner: boolean;
  // 광고주 포털 계정이면 true. 광고주 범위는 항상 광고주 1곳입니다(전체 광고주로 바꿀 수 없음).
  is_advertiser_account?: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  role_ids: string[] | null;
  advertiser_ids: string[] | null;
  invited_at?: string | null;
  invite_expires_at?: string | null;
  invited_by?: string | null;
};

/** 초대를 만들거나 다시 만들었을 때 돌아오는 값. invitePath는 이 순간에만 받을 수 있습니다. */
export type InviteResult = {
  id: string;
  email: string;
  invitePath: string;
  expiresAt: string;
  emailSent: boolean;
  emailConfigured: boolean;
  validDays: number;
};

export type PasswordResetRequest = {
  id: string;
  user_id: string | null;
  email: string;
  status: 'requested' | 'resolved';
  requested_at: string;
  resolved_at: string | null;
};

export type AppRole = {
  id: string;
  name: string;
  description: string;
  scope: 'internal' | 'advertiser';
  permission_keys: string[];
  is_system: boolean;
  created_at: string;
  updated_at: string;
};

export const teamApi = {
  listUsers: () => apiFetch<{ items: TeamUserRow[] }>('/users').then(r => r.items),
  listUsersWithMeta: () => apiFetch<{ items: TeamUserRow[]; owner?: { name: string; title: string; email: string } | null; inviteMail?: boolean }>('/users'),
  // 팀원 초대: 계정을 '초대됨'으로 만들고 1회용 초대 링크를 받습니다(메일 설정이 있으면 메일도 발송).
  inviteUser: (input: { email: string; name: string; title?: string; roleIds: string[]; advertiserIds: string[] | null }) =>
    apiFetch<InviteResult>('/users/invite', { method: 'POST', body: JSON.stringify(input) }),
  reissueInvite: (id: string, sendEmail = false) =>
    apiFetch<InviteResult>(`/users/${id}/invite-link`, { method: 'POST', body: JSON.stringify({ sendEmail }) }),
  // 계정은 그대로 두고, 지금 로그인돼 있는 모든 기기에서 로그아웃시킵니다.
  signOutUser: (id: string) => apiFetch<{ ok: true }>(`/users/${id}/sign-out`, { method: 'POST' }),
  createUser: (input: { email: string; name: string; initialPassword: string; title?: string; department?: string; roleIds?: string[]; advertiserIds?: string[] | null }) =>
    apiFetch<TeamUserRow>('/users', { method: 'POST', body: JSON.stringify(input) }),
  patchUser: (id: string, patch: Partial<{ name: string; title: string; department: string; status: string; newPassword: string; roleIds: string[]; advertiserIds: string[] | null }>) =>
    apiFetch<{ ok: true }>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteUser: (id: string) => apiFetch<{ ok: true }>(`/users/${id}`, { method: 'DELETE' }),
  // 회원가입 승인/거절 - status='pending'인 계정에만 적용됩니다.
  // 회사 직원으로 승인: 역할과 담당 광고주 범위를 꼭 정해야 해요. 전체 광고주는 allAdvertisers: true로 직접 골라요.
  approveUser: (id: string, input: { roleIds: string[]; advertiserIds?: string[]; allAdvertisers?: boolean }) =>
    apiFetch<{ ok: true }>(`/users/${id}/approve`, { method: 'POST', body: JSON.stringify(input) }),
  rejectUser: (id: string) => apiFetch<{ ok: true }>(`/users/${id}/reject`, { method: 'POST' }),

  listRoles: () => apiFetch<{ items: AppRole[] }>('/roles').then(r => r.items),
  createRole: (input: { name: string; description?: string; scope?: 'internal' | 'advertiser'; permissionKeys?: string[] }) =>
    apiFetch<AppRole>('/roles', { method: 'POST', body: JSON.stringify(input) }),
  patchRole: (id: string, patch: Partial<{ name: string; description: string; permissionKeys: string[] }>) =>
    apiFetch<AppRole>(`/roles/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteRole: (id: string) => apiFetch<{ ok: true }>(`/roles/${id}`, { method: 'DELETE' }),
};

// 비밀번호 찾기 요청함 - 관리자가 확인하고 직접 새 비밀번호를 지정합니다(이메일 미연동).
export const passwordResetApi = {
  list: () => apiFetch<{ items: PasswordResetRequest[] }>('/password-reset-requests').then(r => r.items),
  resolve: (id: string, newPassword?: string) =>
    apiFetch<{ ok: true }>(`/password-reset-requests/${id}/resolve`, { method: 'POST', body: JSON.stringify(newPassword ? { newPassword } : {}) }),
};

/** 초대 링크 확인 결과. 광고주 초대면 advertiser.needsInfo가 true일 때 광고주 정보 양식을 보여줍니다. */
export type InviteCheck = {
  email: string;
  name: string;
  companyName: string;
  expiresAt: string;
  kind?: 'team' | 'advertiser';
  advertiser?: { name: string; needsInfo: boolean } | null;
};

/** 광고주가 초대 링크에서 넣는 정보(서버 lib/advertiserInvites.mjs validateAdvertiserOnboarding과 같은 칸). */
export type AdvertiserOnboardingInput = {
  companyName: string;
  businessRegNo: string;
  contactName: string;
  phone: string;
  website: string;
  industry: string;
  address: string;
};

/** 광고주 이메일 초대(광고주 > 광고주 목록). invitePath는 만든 순간에만 받을 수 있습니다. */
export const advertiserInviteApi = {
  invite: (input: { email: string; draftName?: string; sendEmail?: boolean }) =>
    apiFetch<InviteResult & { advertiserId: string }>('/advertisers/invite', { method: 'POST', body: JSON.stringify(input) }),
  reissue: (advertiserId: string, sendEmail = false) =>
    apiFetch<InviteResult & { advertiserId: string }>(`/advertisers/${encodeURIComponent(advertiserId)}/invite-link`, { method: 'POST', body: JSON.stringify({ sendEmail }) }),
  cancel: (advertiserId: string) => apiFetch<{ ok: true }>(`/advertisers/${encodeURIComponent(advertiserId)}/invite`, { method: 'DELETE' }),
};

// 공개(비로그인) 인증 관련 - 회원가입 신청과 비밀번호 찾기 요청. apiFetch는 401을 받으면
// 자동으로 로그인 화면으로 보내버리므로, 여기서는 인증 헤더가 필요 없는 순수 fetch를 씁니다.
import { API_BASE } from '../config/runtime';
async function publicPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || '요청에 실패했습니다.');
  return data as T;
}
export const publicAuthApi = {
  signup: (input: { email: string; name: string; password: string }) => publicPost<{ ok: true; message: string }>('/auth/signup', input),
  requestPasswordReset: (email: string) => publicPost<{ ok: true; message: string }>('/auth/password-reset-request', { email }),
  checkInvite: (token: string) => publicPost<InviteCheck>('/auth/invite/check', { token }),
  acceptInvite: (input: { token: string; password: string; name?: string } & Partial<AdvertiserOnboardingInput>) => publicPost<{ ok: true; email: string }>('/auth/invite/accept', input),
};

/** 초대 링크(/invite#t=토큰)에서 토큰을 꺼냅니다. */
export function inviteTokenFromLocation(loc: { pathname: string; hash: string }): string | null {
  if (!/^\/invite\/?$/.test(loc.pathname)) return null;
  const m = /(?:^#|&)t=([A-Za-z0-9_-]{40,64})(?:&|$)/.exec(loc.hash || '');
  return m ? m[1] : null;
}

/** 관리자 화면에서 복사할 전체 초대 링크. */
export function fullInviteUrl(invitePath: string, origin = typeof window !== 'undefined' ? window.location.origin : ''): string {
  return `${origin.replace(/\/+$/, '')}${invitePath}`;
}

// ── 메일 발송(설정 > 메일 발송). 서버 lib/mailer.mjs ──
export type MailStatus = { configured: boolean; via: 'company' | 'resend' | null; hasKey: boolean; from: string; replyTo: string; last30Days: { sent: number; failed: number; pending: number } };
export type MailLogRow = {
  id: string; kind: string; kindLabel: string; to: string; toName: string; advertiserId: string | null; advertiserName: string;
  subject: string; status: string; statusLabel: string; attempts: number; lastError: string; createdAt: string; sentAt: string | null;
  nextAttemptAt: string | null; createdByName: string; canResend: boolean;
};
export type MailSuppression = { email: string; reason: string; createdAt: string };
export const mailApi = {
  configured: () => apiFetch<{ configured: boolean }>('/mail/configured'),
  status: () => apiFetch<MailStatus>('/mail/status'),
  log: (status = '') => apiFetch<{ items: MailLogRow[] }>(`/mail/log${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  resend: (id: string) => apiFetch<{ status: string; error: string }>(`/mail/log/${encodeURIComponent(id)}/resend`, { method: 'POST' }),
  test: () => apiFetch<{ ok: true; to: string }>('/mail/test', { method: 'POST' }),
  suppressions: () => apiFetch<{ items: MailSuppression[] }>('/mail/suppressions'),
  unsuppress: (email: string) => apiFetch<{ ok: true }>('/mail/suppressions', { method: 'DELETE', body: JSON.stringify({ email }) }),
  setAdvertiserNotices: (advertiserId: string, enabled: boolean) =>
    apiFetch<{ id: string; mailNoticesEnabled: boolean }>(`/advertisers/${encodeURIComponent(advertiserId)}/mail-notices`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
};
