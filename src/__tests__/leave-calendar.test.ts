import { describe, it, expect } from 'vitest';
import { eventFingerprint, leaveEventBody, leaveEventId, normalizeCalendarId, planLeaveCalendar, runLeaveCalendarPlan } from '../../lib/leaveCalendar.mjs';

const CAL = 'c_company@group.calendar.google.com';
const A = '11111111-2222-4333-8444-555555555555';
const leave = (patch = {}) => ({ id: A, userKey: 'k1', userName: '김직원', kind: 'full', startOn: '2026-12-30', endOn: '2026-12-31', reason: '병원', ...patch });
const plan = (patch = {}) => planLeaveCalendar({ approved: [leave()], emails: new Map([['k1', 'kim@howtom.co.kr']]), existing: [], calendarId: CAL, actingEmail: 'boss@howtom.co.kr', today: '2026-12-28', ...patch } as never);
const row = (calendarId: string, fingerprint = 'x', leaveId = A) => ({ leaveId, calendarId, actingEmail: 'boss@howtom.co.kr', fingerprint });

describe('연차 → Google 캘린더', () => {
  it('종일 일정의 끝은 다음 날이고 사유는 넣지 않음', () => {
    const body = leaveEventBody(leave(), true);
    expect(body).toMatchObject({ summary: '김직원 연차', start: { date: '2026-12-30' }, end: { date: '2027-01-01' } });
    expect(JSON.stringify(body)).not.toContain('병원');
    expect(leaveEventBody(leave({ kind: 'am' }), false).summary).toBe('오전 반차');
    expect(leaveEventId(A)).toMatch(/^[a-v0-9]{5,}$/);
  });
  it('공용 캘린더와 본인 캘린더에 넣고, 이미 같은 내용이면 하지 않음', () => {
    const p = plan();
    expect(p.upserts.map((u: { calendarId: string; actingEmail: string }) => [u.calendarId, u.actingEmail])).toEqual([[CAL, 'boss@howtom.co.kr'], ['kim@howtom.co.kr', 'kim@howtom.co.kr']]);
    expect(plan({ emails: new Map(), existing: [row(CAL, eventFingerprint(leaveEventBody(leave(), true)))] })).toEqual({ upserts: [], removes: [] });
  });
  it('지난 연차는 새로 넣지도 지우지도 않지만, 승인이 취소되면 지움', () => {
    const past = leave({ startOn: '2026-12-01', endOn: '2026-12-01' });
    expect(plan({ approved: [past], existing: [row(CAL)] })).toEqual({ upserts: [], removes: [] });
    expect(plan({ approved: [], existing: [row(CAL)] }).removes).toHaveLength(1);
  });
  it('공용 캘린더를 바꾸면 예전 캘린더에서 지움', () => {
    expect(plan({ existing: [row('old@group.calendar.google.com')] }).removes.map((r: { calendarId: string }) => r.calendarId)).toEqual(['old@group.calendar.google.com']);
  });
  it('개인 캘린더 주소는 공용으로 받지 않음', () => {
    expect(normalizeCalendarId(` ${CAL} `)).toBe(CAL);
    for (const v of ['kim@howtom.co.kr', 'primary', 'a/b@group.calendar.google.com']) expect(normalizeCalendarId(v)).toBe('');
  });
  it('한 건이 실패해도 나머지는 계속, 이미 있으면 고치고, 이미 지워졌으면 끝난 것으로 봄', async () => {
    const saved: string[] = []; const deleted: string[] = [];
    const calls: string[] = [];
    const call = async (_: string, method: string, url: string) => {
      calls.push(method);
      if (method === 'DELETE') return { status: 410, data: {} };
      if (method === 'POST') return url.includes('kim') ? { status: 403, data: {} } : { status: 409, data: {} };
      return { status: 200, data: {} };
    };
    const r = await runLeaveCalendarPlan({ ...plan(), removes: [row(CAL, 'x', 'dead')] } as never, { call, saveEvent: async (e: { calendarId: string }) => { saved.push(e.calendarId); }, deleteEvent: async (e: { leaveId: string }) => { deleted.push(e.leaveId); } } as never);
    expect(r).toMatchObject({ saved: 1, removed: 1, failed: 1 }); expect(r.error).toContain('권한');
    expect(saved).toEqual([CAL]); expect(deleted).toEqual(['dead']); expect(calls).toEqual(['DELETE', 'POST', 'PUT', 'POST']);
  });
});
