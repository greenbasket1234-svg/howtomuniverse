import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../hooks/useApi';
import type { MetricConnection } from '../../types/metrics';
import { formatSyncTime, oldestSyncTime } from '../../utils/lastSync';

/**
 * 홈 "마지막 업데이트 · 새로고침" 줄(2026-12-17).
 * - 마지막 업데이트: 연결된 Meta·네이버·Google 계정의 마지막 동기화 중 가장 오래된 시각.
 * - 새로고침: 오늘치만 매체에서 바로 받아옵니다(/api/campaigns/sync-today, cooldown).
 *   서버가 광고주별로 5분에 한 번만 매체를 부르고, 그 안에 누르면 남은 시간을 알려 줍니다.
 */
export function HomeSyncBar({ connections, advertiserId, onRefreshed }: {
  connections: MetricConnection[] | undefined;
  advertiserId?: string;
  onRefreshed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [, setTick] = useState(0);

  // "오늘 HH:MM" 표시가 자정을 넘기면 바뀌도록 1분마다 다시 그립니다.
  useEffect(() => { const t = window.setInterval(() => setTick(x => x + 1), 60_000); return () => window.clearInterval(t); }, []);
  useEffect(() => { setMessage(''); }, [advertiserId]);

  const last = formatSyncTime(oldestSyncTime(connections, advertiserId));

  async function refresh() {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      const r = await apiFetch<{ failed: { label: string; error: string }[] }>('/campaigns/sync-today', {
        method: 'POST',
        body: JSON.stringify({ ...(advertiserId ? { advertiserIds: [advertiserId] } : {}), cooldown: true }),
      });
      setMessage(r.failed?.length ? `${r.failed.map(f => f.label).join(', ')}은(는) 이번에 못 받았어요.` : '오늘 숫자를 새로 받았어요.');
      onRefreshed();
    } catch (e) {
      const err = e as Error & { status?: number };
      // 429(5분 안에 다시 누름)·409(이미 받는 중)는 서버 문구를 그대로 보여 줍니다.
      setMessage(err.message || '새로고침하지 못했어요.');
      if (err.status === 429) onRefreshed();
    } finally {
      setBusy(false);
    }
  }

  return <div className="home-sync-bar" role="status" aria-live="polite">
    <span className="home-sync-bar-time">{last ? `마지막 업데이트 ${last}` : '마지막 업데이트 기록 없음'}</span>
    <button type="button" className="home-sync-bar-btn" onClick={refresh} disabled={busy} title="오늘 숫자를 매체에서 바로 받아옵니다. 30분마다 자동으로도 받아와요.">
      <RefreshCw size={14} aria-hidden="true" className={busy ? 'spin' : undefined}/>{busy ? '받는 중' : '새로고침'}
    </button>
    {message && <span className="home-sync-bar-msg">{message}</span>}
  </div>;
}
