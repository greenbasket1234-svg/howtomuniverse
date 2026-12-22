import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanScheduleMetrics, normalizeScheduleWhen, resolveScheduleResult, scheduleMetricLine, selectByMetricRule } from '../../lib/aiSchedule.mjs';

const target = (id: string, impressions: number, clicks: number, spend: number, extra: Record<string, unknown> = {}) => ({
  key: `meta~creative~${id}`, id, name: `소재${id}`, platform: 'meta', platformLabel: '메타', targetType: 'creative', status: 'on',
  metrics: { impressions, clicks, spend, dbCount: 0, purchases: 0, revenue: 0 }, ...extra,
});
const rule = (extra: Record<string, unknown> = {}) => ({
  unit: 'creative', platform: 'all', nameContains: '', conditions: [{ metric: 'ctr', op: 'lte', basis: 'value', value: 2 }],
  rank: { metric: 'none', order: 'lowest', count: 0 }, action: 'off', cadence: 'now', date: '', weekdays: [], time: '', ...extra,
});
const nowKey = '2026-12-22 18:30';
const run = (targets: any[], rules: any[], actions: any[] = []) => resolveScheduleResult({ reply: 'AI 문장', actions, rules }, targets, { nowKey, periodText: '2026-12-22' });
const ids = (r: { actions: any[] }) => r.actions.map(a => a.id);

// 1: 3.00%, 2: 1.00%, 3: 2.00%(화면 표시, 실제 2.004%), 4: 노출 없음, 5: 이미 꺼짐
const list = [target('1', 1000, 30, 4818), target('2', 1000, 10, 1637), target('3', 4990, 100, 900), target('4', 0, 0, 0), target('5', 1000, 1, 50, { status: 'off' })];

describe('AI 예약 성과 조건', () => {
  it('CTR 2% 이하인 켜진 소재만 고르고, 화면에 2.00%로 보이는 것도 포함한다', () => {
    const r = run(list, [rule()]);
    expect(ids(r)).toEqual(['2', '3']);
    expect(r.actions[0]).toMatchObject({ action: 'off', cadence: 'now', targetType: 'creative' });
    expect(r.actions[0].reason).toBe('CTR 1.00% · 노출 1,000회 · 소진 금액 ₩1,637');
    expect(r.reply).toContain('켜져 있는 소재 4개 중 CTR 2% 이하 조건에 맞는 2개');
    expect(r.reply).not.toContain('AI 문장');
  });
  it('노출이 없어 CTR을 계산할 수 없는 소재는 0%로 보지 않고 뺀 뒤 알려준다', () => {
    expect(run(list, [rule()]).problems.join()).toContain('소재 1개는 선택 기간에 계산할 성과가 없어');
  });
  it('숫자 없이 "낮은"이면 전체 평균과 비교한다', () => {
    const r = run([target('1', 1000, 30, 1), target('2', 1000, 10, 1)], [rule({ conditions: [{ metric: 'ctr', op: 'lt', basis: 'average', value: 100 }] })]);
    expect(ids(r)).toEqual(['2']);
    expect(r.reply).toContain('CTR 평균(2.00%) 미만');
  });
  it('낮은 순 N개, 여러 조건, 이름 조건', () => {
    expect(ids(run(list, [rule({ conditions: [], rank: { metric: 'ctr', order: 'lowest', count: 1 } })]))).toEqual(['2']);
    expect(ids(run(list, [rule({ conditions: [{ metric: 'ctr', op: 'lte', basis: 'value', value: 2 }, { metric: 'spend', op: 'gte', basis: 'value', value: 1000 }] })]))).toEqual(['2']);
    expect(ids(run(list, [rule({ nameContains: '소재3' })]))).toEqual(['3']);
  });
  it('켜기는 꺼진 대상만 본다', () => {
    expect(ids(run(list, [rule({ action: 'on' })]))).toEqual(['5']);
  });
  it('조건이 비었거나 하나라도 못 알아들으면 아무것도 고르지 않는다', () => {
    expect(run(list, [rule({ conditions: [] })]).actions).toEqual([]);
    const r = run(list, [rule({ conditions: [{ metric: 'spend', op: 'gte', basis: 'value', value: 0 }, { metric: '모름', op: 'lte', basis: 'value', value: 2 }] })]);
    expect(r.actions).toEqual([]);
    expect(r.reply).toContain('알아듣지 못했습니다');
  });
  it('노출이 적거나 켜진 소재가 모두 꺼지면 알려준다', () => {
    const r = run([target('1', 50, 0, 5)], [rule()]);
    expect(r.problems.join()).toContain('노출이 100회 미만');
    expect(r.problems.join()).toContain('모두 꺼지게');
  });
  it('구글·카카오 소재는 소재 단위로 끌 수 없어 뺀다', () => {
    const google = target('9', 1000, 1, 5, { key: 'google~creative~9', platform: 'google', platformLabel: '구글' });
    const byRule = run([google], [rule()]);
    expect(byRule.actions).toEqual([]);
    expect(byRule.reply).toContain('구글 소재는');
    expect(run([google], [], [{ campaignKey: google.key, action: 'off', cadence: 'now' }]).actions).toEqual([]);
  });
  it('시각이 있으면 예약하고, 지난 시각은 뺀다', () => {
    const r = run(list, [rule({ cadence: 'once', date: '2026-12-22', time: '23:00' })]);
    expect(r.actions[0]).toMatchObject({ cadence: 'once', date: '2026-12-22', time: '23:00' });
    expect(r.problems.join()).toContain('다시 계산하지는 않습니다');
    expect(run(list, [rule({ cadence: 'once', date: '2026-12-22', time: '18:30' })]).actions).toEqual([]);
  });
});

describe('기존 이름 예약', () => {
  it('목록에 없는 대상과 잘못된 시각을 거르고 AI 문장을 그대로 답한다', () => {
    const ok = { campaignKey: list[0].key, action: 'off', cadence: 'weekly', date: '', weekdays: [6, 6, 9], time: '00:00' };
    const r = run(list, [], [ok, { ...ok, campaignKey: '없음' }, { ...ok, time: '25:00' }, ok]);
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0].weekdays).toEqual([6]);
    expect(r.problems).toHaveLength(2);
    expect(r.reply).toBe('AI 문장');
  });
  it('실행 시점 확인', () => {
    expect(normalizeScheduleWhen({ cadence: 'now' }, nowKey)).toMatchObject({ cadence: 'now' });
    expect(normalizeScheduleWhen({ cadence: 'weekly', weekdays: [], time: '09:00' }, nowKey).error).toBeTruthy();
    expect(normalizeScheduleWhen({ cadence: 'once', date: '', time: '09:00' }, nowKey).error).toBeTruthy();
  });
});

describe('성과 전달', () => {
  it('AI 목록 줄에 CTR이 들어가고, 성과가 없으면 0이 아니라 없음으로 쓴다', () => {
    expect(scheduleMetricLine(list[0].metrics)).toContain('CTR 3.00%');
    expect(cleanScheduleMetrics(undefined)).toBeNull();
    expect(scheduleMetricLine(null)).toBe('성과 없음');
    expect(selectByMetricRule([target('1', 0, 0, 0, { metrics: null })], rule()).matched).toEqual([]);
  });
  it('채팅이 성과·기간·화면 단위를 서버로 보낸다', () => {
    const chat = readFileSync('src/pages/CampaignAiChat.tsx', 'utf8');
    expect(chat).toContain("message: text, history, scope, from: period?.from || ''");
    expect(chat).toContain('metrics: c.metrics })),');
  });
});
