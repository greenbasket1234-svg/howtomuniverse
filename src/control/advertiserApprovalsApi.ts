import { useEffect, useState } from 'react';
import { apiFetch } from '../hooks/useApi';

export type ApprovalStatus = 'pending' | 'approved' | 'revision_requested' | 'cancelled';
export type ServerApprovalRequest = {
  approvalId: string;
  advertiserId: string;
  targetType: string;
  targetLabel: string;
  title: string;
  note: string;
  status: ApprovalStatus;
  requestedByName: string;
  decidedByName: string;
  decisionNote: string;
  decidedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};
export type ApprovalListResult = { items: ServerApprovalRequest[]; canManage: boolean; canDecide: boolean; isAdvertiser: boolean };

/** 승인 요청이 바뀌면 같은 화면의 다른 칸(대기 건수 등)도 다시 읽도록 알립니다. */
export const APPROVALS_CHANGED_EVENT = 'howtom:approvals-changed';
const notify = () => window.dispatchEvent(new Event(APPROVALS_CHANGED_EVENT));

export const advertiserApprovalsApi = {
  list: (advertiserId: string) => apiFetch<ApprovalListResult>(`/advertiser-approvals?advertiserId=${encodeURIComponent(advertiserId)}`),
  create: async (advertiserId: string, title: string, targetType = 'monthly-report') => {
    const row = await apiFetch<ServerApprovalRequest>('/advertiser-approvals', { method: 'POST', body: JSON.stringify({ advertiserId, title, targetType }) });
    notify();
    return row;
  },
  decide: async (approvalId: string, status: 'approved' | 'revision_requested', note?: string) => {
    const row = await apiFetch<ServerApprovalRequest>(`/advertiser-approvals/${encodeURIComponent(approvalId)}`, { method: 'PATCH', body: JSON.stringify({ status, ...(note ? { note } : {}) }) });
    notify();
    return row;
  },
};

export const APPROVAL_STATUS_LABEL: Record<ApprovalStatus, string> = { pending: '확인 대기', approved: '승인', revision_requested: '수정 요청', cancelled: '취소' };

/** 광고주의 확인 대기 승인 요청 건수(서버). 읽지 못하면 null. */
export function usePendingApprovalCount(advertiserId: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    const fn = () => setRev(x => x + 1);
    window.addEventListener(APPROVALS_CHANGED_EVENT, fn);
    return () => window.removeEventListener(APPROVALS_CHANGED_EVENT, fn);
  }, []);
  useEffect(() => {
    let alive = true;
    if (!advertiserId) { setCount(null); return; }
    advertiserApprovalsApi.list(advertiserId)
      .then(r => { if (alive) setCount(r.items.filter(i => i.status === 'pending').length); })
      .catch(() => { if (alive) setCount(null); });
    return () => { alive = false; };
  }, [advertiserId, rev]);
  return count;
}
