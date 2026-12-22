import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './useApi';
import { useMetricsQuery } from '../context/MetricsQueryContext';

export type StoreGa4Link = { propertyId: string; lastSyncedAt: string | null; lastError: string | null; note: string; sharedWithReport: boolean };
export type StoreAttributionAdvertiser = { id: string; name: string; ga4: StoreGa4Link | null };
export type StoreAttributionRow = { advertiserId: string; advertiserName: string; adId: string; sessions: number; purchases: number; revenue: number; sources: string[] };
export type StoreAttributionResponse = {
  from: string; to: string; canEdit: boolean; configured: boolean; serviceAccountEmail: string; note: string;
  advertisers: StoreAttributionAdvertiser[]; rows: StoreAttributionRow[];
};

/** 소재 분석: 공통 기간의 GA4 소재별 자사몰 주문·매출(utm_content = 매체 소재 ID) */
export function useStoreAttribution() {
  const { range } = useMetricsQuery();
  const [data, setData] = useState<StoreAttributionResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [force, setForce] = useState(false);
  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams();
    if (range.from) qs.set('from', range.from);
    if (range.to) qs.set('to', range.to);
    if (force) qs.set('refresh', '1');
    setLoading(true);
    apiFetch<StoreAttributionResponse>(`/store-attribution?${qs.toString()}`)
      .then(r => { if (alive) { setData(r); setError(''); } })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (alive) { setLoading(false); setForce(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, tick]);
  const reload = useCallback((refresh = false) => { setForce(refresh); setTick(t => t + 1); }, []);
  return { data, error, loading, reload };
}
