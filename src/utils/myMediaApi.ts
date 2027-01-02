import { apiFetch } from '../hooks/useApi';

/** 광고주 계정의 '내 계정 > 매체 연결'(2027-01-02). 키 원문은 서버가 돌려주지 않습니다(server.mjs /api/my-media). */
export type MyMediaChannel = {
  channel: 'naver' | 'meta' | 'google' | 'kakao'; label: string;
  /** key: 광고주 본인 키로 바로 연결, request: 요청 후 직원 승인 */
  mode: 'key' | 'request';
  connected: boolean; accountHints: string[]; lastSyncedAt: string | null; lastSyncError: string | null;
};
export type MediaConnectRequest = {
  id: string; channel: string; label: string; accountId: string; note: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'; rejectReason: string | null; createdAt: string; decidedAt: string | null;
};
export type StaffMediaConnectRequest = MediaConnectRequest & {
  advertiserId: string; advertiserName: string; requestedByName: string | null; decidedByName: string | null; currentAccountIds: string[];
};

export const myMediaApi = {
  get: () => apiFetch<{ advertiserName: string; encryptionReady: boolean; channels: MyMediaChannel[]; requests: MediaConnectRequest[] }>('/my-media'),
  connectNaver: (input: { customerId: string; apiKey: string; secretKey: string }) => apiFetch<{ ok: true }>('/my-media/naver', { method: 'PUT', body: JSON.stringify(input) }),
  request: (input: { channel: string; accountId: string; note: string }) => apiFetch<{ id: string }>('/my-media/requests', { method: 'POST', body: JSON.stringify(input) }),
  cancel: (id: string) => apiFetch<{ ok: true }>(`/my-media/requests/${id}`, { method: 'DELETE' }),
};

export const mediaConnectRequestsApi = {
  list: (all = false) => apiFetch<{ items: StaffMediaConnectRequest[] }>(`/media-connect-requests${all ? '?status=all' : ''}`),
  approve: (id: string) => apiFetch<{ ok: true; accountIds: string[] }>(`/media-connect-requests/${id}/approve`, { method: 'POST' }),
  reject: (id: string, reason: string) => apiFetch<{ ok: true }>(`/media-connect-requests/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

export const MEDIA_REQUEST_STATUS_LABEL: Record<string, string> = { pending: '확인 기다림', approved: '연결됨', rejected: '거절됨', cancelled: '취소함' };
