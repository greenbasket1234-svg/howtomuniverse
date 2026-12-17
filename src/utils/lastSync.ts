import type { MetricConnection } from '../types/metrics';

/** 오늘치 자동 갱신(30분마다)이 받는 매체. 카카오 등은 하루 2번 전체 동기화만 합니다. */
export const TODAY_SYNC_CHANNELS = ['meta', 'naver', 'google'];

/**
 * 홈에 보여줄 "마지막 업데이트" 시각: 연결된 매체 계정들의 마지막 동기화 중 가장 오래된 시각.
 * 가장 최근 값을 쓰면 한 매체만 갱신되고 다른 매체는 멈춰 있어도 최신처럼 보이기 때문입니다.
 * advertiserId를 주면 그 광고주 계정만 봅니다. 동기화 기록이 없는 계정이 있으면 null입니다.
 */
export function oldestSyncTime(connections: MetricConnection[] | undefined | null, advertiserId?: string): string | null {
  const list = (connections || []).filter(c => c && c.status !== 'disconnected' && c.status !== 'connector_unimplemented'
    && TODAY_SYNC_CHANNELS.includes(c.channel) && (!advertiserId || String(c.advertiserId) === String(advertiserId)));
  if (!list.length) return null;
  let oldest: number | null = null;
  for (const c of list) {
    const t = c.lastSyncedAt ? Date.parse(c.lastSyncedAt) : NaN;
    if (!Number.isFinite(t)) return null;
    if (oldest === null || t < oldest) oldest = t;
  }
  return oldest === null ? null : new Date(oldest).toISOString();
}

/** "오늘 22:10" / "12월 16일 18:05"처럼 짧게 보여줍니다(한국시간). */
export function formatSyncTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const day = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  const time = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  if (day(d) === day(now)) return `오늘 ${time}`;
  const md = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' }).format(d);
  return `${md} ${time}`;
}
