import { describe, it, expect } from 'vitest';
import { planWorkCalendar, workEventBody, workEventId } from '../../lib/workCalendar.mjs';
import { eventFingerprint } from '../../lib/leaveCalendar.mjs';

const CAL = 'c_company@group.calendar.google.com';
const OLD = 'c_old@group.calendar.google.com';
const A = '11111111-2222-4333-8444-555555555555';
const KIM = 'kim@howtom.co.kr', LEE = 'lee@howtom.co.kr';
const LINK = 'https://app.example/work/calendar';
const base = { id: A, title: '회의', startsOn: '2026-12-30', endsOn: '2026-12-30', startTime: null, endTime: null, done: false };
const task = (p = {}) => ({ ...base, kind: 'task', people: ['kim'], ...p });
const event = (p = {}) => ({ ...base, kind: 'event', people: [] as string[], ...p });
const row = (kind: string, calendarId: string, fingerprint = 'x') => ({ kind, itemId: A, calendarId, actingEmail: 'boss@howtom.co.kr', fingerprint });
const plan = (items: unknown[], existing: unknown[] = []) => {
  const p = planWorkCalendar({ items, existing, emails: new Map([['kim', KIM], ['lee', LEE]]), calendarId: CAL, actingEmail: 'boss@howtom.co.kr', today: '2026-12-29', link: LINK } as never);
  return { put: p.upserts.map((u: { calendarId: string }) => u.calendarId), del: p.removes.map((r: { calendarId: string }) => r.calendarId) };
};

describe('일정·할 일 → Google 캘린더', () => {
  it('할 일은 담당자, 전 직원 일정은 공용, 참석자 일정은 참석자에게만', () => {
    expect(plan([task()]).put).toEqual([KIM]);
    expect(plan([event()]).put).toEqual([CAL]);
    expect(plan([event({ people: ['kim', 'lee'] })]).put).toEqual([KIM, LEE]);
    // 아무도 Google을 연결하지 않았어도 공용으로 새지 않음
    expect(plan([event({ people: ['none'] }), task({ people: ['none'] })])).toEqual({ put: [], del: [] });
  });
  it('담당자·참석자가 바뀌면 옮기고, 지우면 지움', () => {
    expect(plan([task({ people: ['lee'] })], [row('task', KIM)])).toEqual({ put: [LEE], del: [KIM] });
    expect(plan([event({ people: ['kim'] })], [row('event', CAL)])).toEqual({ put: [KIM], del: [CAL] });
    expect(plan([], [row('event', CAL), row('task', KIM)]).del).toEqual([CAL, KIM]);
    expect(plan([], [row('task', 'gone@howtom.co.kr')]).del).toEqual([]);
  });
  it('같으면 두고, 지난 것은 새로 넣지 않지만 넣어 둔 것이 바뀌면 고침', () => {
    expect(plan([task()], [row('task', KIM, eventFingerprint(workEventBody(task(), LINK)))])).toEqual({ put: [], del: [] });
    const past = { startsOn: '2026-12-01', endsOn: '2026-12-01' };
    expect(plan([task(past)]).put).toEqual([]);
    expect(plan([task({ ...past, done: true })], [row('task', KIM)]).put).toEqual([KIM]);
    expect(plan([event(past)], [row('event', OLD)])).toEqual({ put: [], del: [] });
    expect(plan([event()], [row('event', OLD)])).toEqual({ put: [CAL], del: [OLD] });
  });
  it('시간·날짜·완료 표시', () => {
    expect(workEventBody(event({ endsOn: '2026-12-31' }), LINK)).toMatchObject({ summary: '회의', start: { date: '2026-12-30' }, end: { date: '2027-01-01' } });
    expect(workEventBody(task({ startTime: '23:45', done: true }), LINK)).toMatchObject({ summary: '✓ [할 일] 회의', start: { dateTime: '2026-12-30T23:45:00', timeZone: 'Asia/Seoul' }, end: { dateTime: '2026-12-31T00:15:00' } });
    expect(workEventBody(event({ startTime: '10:00', endTime: '11:30' }), LINK).end).toMatchObject({ dateTime: '2026-12-30T11:30:00' });
    expect(workEventBody(event({ startTime: '10:00' }), LINK).end).toMatchObject({ dateTime: '2026-12-30T11:00:00' });
    for (const k of ['task', 'event']) expect(workEventId(k, A)).toMatch(/^[a-v0-9]{5,}$/);
  });
});
