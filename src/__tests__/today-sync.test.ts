import { describe, expect, it } from 'vitest';
import { cooldownRemainingMs, isTodaySyncSlot, scheduledSyncTimeoutMs } from '../../lib/todaySync.mjs';
import { formatSyncTime, oldestSyncTime } from '../utils/lastSync';
import type { MetricConnection } from '../types/metrics';

const conn = (advertiserId: string, channel: string, lastSyncedAt: string | null, status: MetricConnection['status'] = 'connected') =>
  ({ advertiserId, advertiserName: advertiserId, channel, status, lastSyncedAt } as MetricConnection);

describe('오늘치 30분 자동 갱신 시각', () => {
  it('8시~23시의 20분·50분에만 돈다', () => {
    expect(isTodaySyncSlot(8, 20)).toBe(true);
    expect(isTodaySyncSlot(23, 50)).toBe(true);
    expect(isTodaySyncSlot(7, 50)).toBe(false);
    expect(isTodaySyncSlot(0, 20)).toBe(false);
    expect(isTodaySyncSlot(9, 0)).toBe(false);
    expect(isTodaySyncSlot(12, 35)).toBe(false);
  });
  it('네이버 전체 동기화는 10분, 나머지는 3분까지 기다린다', () => {
    expect(scheduledSyncTimeoutMs('naver')).toBe(600_000);
    expect(scheduledSyncTimeoutMs('meta')).toBe(180_000);
    expect(scheduledSyncTimeoutMs('google')).toBe(180_000);
  });
  it('새로고침은 5분 안에 다시 누르면 남은 시간을 돌려준다', () => {
    const now = 1_000_000_000;
    expect(cooldownRemainingMs(NaN, now)).toBe(0);
    expect(cooldownRemainingMs(now - 60_000, now)).toBe(240_000);
    expect(cooldownRemainingMs(now - 5 * 60_000, now)).toBe(0);
  });
});

describe('홈 마지막 업데이트 표시', () => {
  it('연결된 Meta·네이버·Google 중 가장 오래된 시각을 쓴다', () => {
    const list = [conn('a', 'meta', '2026-12-17T13:50:00Z'), conn('a', 'naver', '2026-12-17T13:20:00Z'), conn('a', 'kakao', '2026-12-17T00:00:00Z'), conn('b', 'meta', '2026-12-17T09:00:00Z')];
    expect(oldestSyncTime(list, 'a')).toBe('2026-12-17T13:20:00.000Z');
    expect(oldestSyncTime(list)).toBe('2026-12-17T09:00:00.000Z');
  });
  it('동기화 기록이 없는 계정이 있으면 표시하지 않는다', () => {
    expect(oldestSyncTime([conn('a', 'meta', null)], 'a')).toBeNull();
    expect(oldestSyncTime([conn('a', 'meta', '2026-12-17T13:50:00Z', 'disconnected')], 'a')).toBeNull();
  });
  it('오늘이면 "오늘 HH:MM", 아니면 날짜를 붙인다(한국 시간)', () => {
    const now = new Date('2026-12-17T13:55:00Z');
    expect(formatSyncTime('2026-12-17T13:20:00Z', now)).toBe('오늘 22:20');
    expect(formatSyncTime('2026-12-16T09:05:00Z', now)).toBe('12월 16일 18:05');
    expect(formatSyncTime(null, now)).toBe('');
  });
});
