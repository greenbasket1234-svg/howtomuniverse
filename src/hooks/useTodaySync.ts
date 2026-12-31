import { useEffect, useRef, useState } from 'react';
import { apiFetch } from './useApi';

type TodaySyncResult = { total?: number; failed?: { label: string; error: string }[]; skipped?: string[] };

/** 새로고침 결과를 한 줄로 알려 줍니다. */
export function todaySyncMessage(r: TodaySyncResult): string {
  if (r.failed?.length) return `${r.failed.map(f => f.label).join(', ')}은(는) 이번에 못 받았어요.`;
  if (r.total === 0) return '새로 받을 수 있는 매체 계정이 없어요.';
  if (r.skipped?.length) return `${r.skipped.join(', ')}은(는) 이번에 건너뛰었어요.`;
  return '오늘 숫자를 새로 받았어요.';
}

/**
 * 홈·대시보드 "새로고침" 버튼이 함께 쓰는 동작입니다.
 * 오늘치만 매체에서 바로 받아옵니다(/api/campaigns/sync-today, cooldown).
 * 서버가 광고주별로 5분에 한 번만 매체를 부르고, 그 안에 누르면 남은 시간을 알려 줍니다.
 * advertiserIds를 비워 두면 볼 수 있는 광고주 전체를 받습니다.
 */
export function useTodaySync(advertiserIds: string[] | undefined, onRefreshed: () => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const scope = (advertiserIds || []).join(',');
  const currentScope = useRef(scope);
  currentScope.current = scope;
  useEffect(() => { setMessage(''); }, [scope]);

  async function refresh() {
    if (busy) return;
    // 받는 동안 다른 광고주로 바꾸면 이전 광고주의 결과 문구는 보여 주지 않습니다.
    const show = (text: string) => { if (currentScope.current === scope) setMessage(text); };
    setBusy(true); setMessage('');
    try {
      const r = await apiFetch<TodaySyncResult>('/campaigns/sync-today', {
        method: 'POST',
        body: JSON.stringify({ ...(advertiserIds?.length ? { advertiserIds } : {}), cooldown: true }),
      });
      show(todaySyncMessage(r));
      onRefreshed();
    } catch (e) {
      const err = e as Error & { status?: number };
      // 429(5분 안에 다시 누름)·409(이미 받는 중)는 서버 문구를 그대로 보여 줍니다.
      show(err.message || '새로고침하지 못했어요.');
      if (err.status === 429) onRefreshed();
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, refresh };
}
