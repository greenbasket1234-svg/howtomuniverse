import { useEffect, useState } from 'react';
import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

export type AssetShare = {
  shareId: string;
  advertiserId: string;
  assetId: string;
  name: string;
  assetType: string;
  documentType: string;
  description: string;
  thumbnailUrl: string;
  fileName: string;
  fileSize: number | null;
  hasFile: boolean;
  /** 자산 보관함에서 지워졌거나 휴지통에 있음(직원에게만 보여요) */
  missing: boolean;
  sharedByName: string;
  createdAt: string | null;
};
export type AssetShareList = { items: AssetShare[]; canManage: boolean; isAdvertiser: boolean };

export const SHARES_CHANGED_EVENT = 'howtom:asset-shares-changed';
const notify = () => window.dispatchEvent(new Event(SHARES_CHANGED_EVENT));

export const assetSharesApi = {
  list: (advertiserId: string) => apiFetch<AssetShareList>(`/asset-shares?advertiserId=${encodeURIComponent(advertiserId)}`),
  share: async (advertiserId: string, assetId: string) => {
    const row = await apiFetch<AssetShare>('/asset-shares', { method: 'POST', body: JSON.stringify({ advertiserId, assetId }) });
    notify();
    return row;
  },
  unshare: async (shareId: string) => {
    await apiFetch<{ ok: boolean }>(`/asset-shares/${encodeURIComponent(shareId)}`, { method: 'DELETE' });
    notify();
  },
  /** 공유받은 파일 내려받기 */
  download: async (share: AssetShare) => {
    let token: string | null = null;
    try { token = localStorage.getItem('acc_token'); } catch { token = null; }
    const res = await fetch(`${API_BASE}/asset-shares/${encodeURIComponent(share.shareId)}/file`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})) as { error?: string }).error || '파일을 받지 못했어요.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = share.fileName || share.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

/** 광고주에게 공유 중인 자료 수(서버). 읽지 못하면 null. */
export function useSharedAssetCount(advertiserId: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    const fn = () => setRev(x => x + 1);
    window.addEventListener(SHARES_CHANGED_EVENT, fn);
    return () => window.removeEventListener(SHARES_CHANGED_EVENT, fn);
  }, []);
  useEffect(() => {
    let alive = true;
    if (!advertiserId) { setCount(null); return; }
    assetSharesApi.list(advertiserId)
      .then(r => { if (alive) setCount(r.items.filter(i => !i.missing).length); })
      .catch(() => { if (alive) setCount(null); });
    return () => { alive = false; };
  }, [advertiserId, rev]);
  return count;
}
