import { describe, expect, it } from 'vitest';
import { campaignRuleDecision, latestCampaignOccurrence, normalizeTime } from '../../lib/automationSchedule.mjs';

const kst = (s: string) => new Date(`${s}+09:00`);
const created = '2026-12-11T01:00:00Z'; // 한국 시간 12/11 10:00에 만든 규칙

describe('캠페인 예약 실행 판단', () => {
  const offRule = { config: { cadence: 'once', date: '2026-12-11', time: '18:00', action: 'off' }, created_at: created, updated_at: created, last_run_at: null };

  it('예약 시각 전에는 실행하지 않는다', () => {
    expect(campaignRuleDecision(offRule, kst('2026-12-11T17:59:30')).action).toBe('skip');
  });

  it('정시에 실행한다', () => {
    const d = campaignRuleDecision(offRule, kst('2026-12-11T18:00:20'));
    expect(d.action).toBe('run');
    expect(d.lateMinutes).toBe(0);
  });

  it('18:00을 놓쳤으면 늦게라도 실행한다', () => {
    const d = campaignRuleDecision(offRule, kst('2026-12-11T19:05:00'));
    expect(d.action).toBe('run');
    expect(d.lateMinutes).toBe(65);
  });

  it('이미 실행했으면 다시 실행하지 않는다', () => {
    const ran = { ...offRule, last_run_at: '2026-12-11T09:00:40Z' };
    expect(campaignRuleDecision(ran, kst('2026-12-11T18:05:00')).action).toBe('skip');
  });

  it('3시간 넘게 늦은 1회 예약은 놓침으로 기록한다', () => {
    expect(campaignRuleDecision(offRule, kst('2026-12-11T21:30:00')).action).toBe('missed');
  });

  it('예약 시각 뒤에 만든 1회 예약은 실행하지 않는다', () => {
    const late = { ...offRule, created_at: '2026-12-11T09:30:00Z', updated_at: '2026-12-11T09:30:00Z' };
    expect(campaignRuleDecision(late, kst('2026-12-11T18:40:00')).action).toBe('missed');
  });

  it('매주 반복 예약은 해당 요일에만, 놓쳐도 늦게 실행한다', () => {
    const weekly = { config: { cadence: 'weekly', weekdays: [5], time: '18:00' }, created_at: created, updated_at: created, last_run_at: null };
    expect(campaignRuleDecision(weekly, kst('2026-12-11T18:30:00')).action).toBe('run'); // 금요일
    expect(campaignRuleDecision(weekly, kst('2026-12-12T18:30:00')).action).toBe('skip'); // 토요일
  });

  it('자정 예약은 전날 밤 시각과 섞이지 않는다', () => {
    const at = latestCampaignOccurrence({ cadence: 'daily', time: '00:00' }, kst('2026-12-13T00:00:30'));
    expect(at?.toISOString()).toBe('2026-12-12T15:00:00.000Z');
  });

  it('시각 형식을 맞춘다', () => {
    expect(normalizeTime('9:00')).toBe('09:00');
    expect(normalizeTime('24:00')).toBe('');
  });
});
