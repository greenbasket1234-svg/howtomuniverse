import { apiFetch } from '../hooks/useApi';

export type AdvertiserManagerCandidate = {
  id: string;
  name: string;
  email: string;
  title?: string | null;
  status: 'active' | 'invited' | string;
  assigned: boolean;
  isPrimary: boolean;
  /** all = 전체 광고주 담당, some = 일부 광고주만 담당 */
  scope: 'all' | 'some';
  /** 이 팀원이 이 광고주를 이미 볼 수 있는지 */
  coversAdvertiser: boolean;
};

export type AdvertiserManagersResult = { items: AdvertiserManagerCandidate[]; canEdit: boolean; canWidenScope: boolean };

export type AdvertiserContact = {
  id: string;
  advertiser_id: string;
  name: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  note?: string | null;
};

export type AdvertiserContactInput = { name: string; title?: string; email?: string; phone?: string; note?: string };

export const advertiserContactsApi = {
  listManagers: (advertiserId: string) => apiFetch<AdvertiserManagersResult>(`/advertiser-managers?advertiserId=${encodeURIComponent(advertiserId)}`),
  setManager: (advertiserId: string, userId: string, assigned: boolean, isPrimary?: boolean) =>
    apiFetch<{ ok: boolean; scopeWidened?: boolean }>('/advertiser-managers', { method: 'PUT', body: JSON.stringify({ advertiserId, userId, assigned, ...(isPrimary === undefined ? {} : { isPrimary }) }) }),
  listContacts: (advertiserId: string) => apiFetch<{ items: AdvertiserContact[] }>(`/advertiser-contacts?advertiserId=${encodeURIComponent(advertiserId)}`),
  addContact: (advertiserId: string, input: AdvertiserContactInput) => apiFetch<AdvertiserContact>('/advertiser-contacts', { method: 'POST', body: JSON.stringify({ advertiserId, ...input }) }),
  updateContact: (id: string, input: AdvertiserContactInput) => apiFetch<AdvertiserContact>(`/advertiser-contacts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  removeContact: (id: string) => apiFetch<{ ok: boolean }>(`/advertiser-contacts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

/** 담당자 칸에 보여줄 이 팀원의 상태 설명. */
export function managerCandidateNote(m: Pick<AdvertiserManagerCandidate, 'title' | 'status' | 'scope' | 'coversAdvertiser'>): string {
  const parts = [m.title?.trim() || '직책 미설정'];
  if (m.status === 'invited') parts.push('초대 수락 전');
  if (m.scope === 'all') parts.push('전체 광고주 담당');
  else if (!m.coversAdvertiser) parts.push('이 광고주는 담당 범위 밖');
  return parts.join(' · ');
}
