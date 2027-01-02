import { apiFetch } from '../hooks/useApi';

export type AdvertiserAccountRow = {
  id: string;
  email: string;
  name: string;
  status: 'invited' | 'active' | 'disabled';
  advertiser_id: string;
  advertiser_name: string;
  last_login_at: string | null;
  created_at: string;
};

/** 로그인 화면에서 직접 가입 신청하고 승인을 기다리는 사람 */
export type PendingSignupRow = { id: string; email: string; name: string; created_at: string };

export const advertiserAccountApi = {
  // 가입 신청(승인 대기) 목록과, 광고주 1곳만 보는 광고주 계정으로 승인하기
  listSignups: () => apiFetch<{ items: PendingSignupRow[] }>('/advertiser-accounts/signups').then(r => r.items),
  approveSignup: (id: string, advertiserId: string) =>
    apiFetch<{ ok: true; email: string; advertiser_name: string }>(`/advertiser-accounts/signups/${encodeURIComponent(id)}/approve`, { method: 'POST', body: JSON.stringify({ advertiserId }) }),
  list: (advertiserId?: string) =>
    apiFetch<{ items: AdvertiserAccountRow[] }>(`/advertiser-accounts${advertiserId ? `?advertiserId=${encodeURIComponent(advertiserId)}` : ''}`).then(r => r.items),
  // sendNotice: 로그인 아이디·주소만 안내 메일로 보내기(비밀번호는 메일에 넣지 않음). 메일 발송이 켜져 있을 때만 나가요.
  create: (input: { advertiserId: string; email: string; name: string; initialPassword: string; sendNotice?: boolean }) =>
    apiFetch<AdvertiserAccountRow & { emailSent?: boolean; emailError?: string }>('/advertiser-accounts', { method: 'POST', body: JSON.stringify(input) }),
  patch: (id: string, patch: Partial<{ status: 'active' | 'disabled'; resetPassword: string; advertiserId: string }>) =>
    apiFetch<{ ok: true }>(`/advertiser-accounts/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  // 모든 기기에서 로그아웃(계정은 그대로).
  signOut: (id: string) => apiFetch<{ ok: true }>(`/advertiser-accounts/${id}/sign-out`, { method: 'POST' }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/advertiser-accounts/${id}`, { method: 'DELETE' }),
};
