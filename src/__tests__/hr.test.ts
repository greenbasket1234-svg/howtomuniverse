import { describe, expect, it } from 'vitest';
import { normalizeExpenseInput, normalizeLeaveInput, weekdaysBetween, normalizeOfficeIps, ipInOffice, attendanceStatus, canManageHr, isCompanyStaff, leaveTotals, visibleLeaves, visibleHrLogs, normalizeAllotmentInput, normalizeAttachments, plainIp } from '../../lib/hr.mjs';
import { canManageHr as canManageHrClient } from '../utils/staffAccess';

describe('지출요청 입력', () => {
  it('회사·제목·금액', () => {
    expect(normalizeExpenseInput({ company: 'howtom', title: ' 도메인 연장 ', amount: '330,000원', dueOn: '2026-12-31' })).toMatchObject({ value: { company: 'howtom', title: '도메인 연장', amount: 330000, dueOn: '2026-12-31' } });
    expect(normalizeExpenseInput({ company: 'x', title: 'a' })).toHaveProperty('error');
    expect(normalizeExpenseInput({ company: 'etc', title: '' })).toHaveProperty('error');
    expect(normalizeExpenseInput({ company: 'etc', title: 'a', amount: '삼만' })).toHaveProperty('error');
  });
  it('첨부 크기', () => {
    expect(normalizeAttachments([{ name: 'a.pdf', data: Buffer.from('hello').toString('base64') }]).value?.[0]).toMatchObject({ name: 'a.pdf' });
    expect(normalizeAttachments(new Array(6).fill({ name: 'a', data: 'aGk=' }))).toHaveProperty('error');
  });
});

describe('연차', () => {
  it('주말 빼고 세기', () => {
    expect(weekdaysBetween('2026-12-21', '2026-12-27')).toBe(5);
    expect(normalizeLeaveInput({ kind: 'full', startOn: '2026-12-24', endOn: '2026-12-28' }).value?.days).toBe(3);
    expect(normalizeLeaveInput({ kind: 'am', startOn: '2026-12-24', endOn: '2026-12-30' }).value).toMatchObject({ days: 0.5, endOn: '2026-12-24' });
    expect(normalizeLeaveInput({ kind: 'full', startOn: '2026-12-26', endOn: '2026-12-27' })).toHaveProperty('error');
    expect(normalizeLeaveInput({ kind: 'full', startOn: '2026-12-28', endOn: '2026-12-24' })).toHaveProperty('error');
  });
  it('올해 승인된 일수', () => {
    const t = leaveTotals([
      { userKey: 'a', userName: '가', status: 'approved', startOn: '2026-03-02', days: 1 },
      { userKey: 'a', userName: '가', status: 'approved', startOn: '2026-05-02', days: 0.5 },
      { userKey: 'a', userName: '가', status: 'rejected', startOn: '2026-05-03', days: 1 },
      { userKey: 'b', userName: '나', status: 'approved', startOn: '2025-12-30', days: 1 },
    ] as never, '2026');
    expect(t).toEqual([{ personKey: 'a', userKey: 'a', userName: '가', days: 1.5, count: 2, pending: 0, allotted: null, remaining: null }]);
  });
  it('직책이 있는 사람만 직책을 같이 보내요', () => {
    const t = leaveTotals([], '2026', { people: [{ key: 'owner', name: '가', title: '대표이사' }, { key: 'b', name: '나', title: '' }] });
    expect(t.map(x => x.title)).toEqual(['대표이사', undefined]);
  });
  it('받은 연차에서 승인된 일수를 빼고, 이름만 있는 옛 글은 같은 이름의 계정에 이어요', () => {
    const t = leaveTotals([
      { userKey: 'a', userName: '가나', status: 'approved', startOn: '2026-03-02', days: 1 },
      { userKey: '', userName: '가나', status: 'approved', startOn: '2026-04-02', days: 0.5 },
      { userKey: 'a', userName: '가나', status: 'requested', startOn: '2026-06-02', days: 2 },
      { userKey: '', userName: '옛사람', status: 'approved', startOn: '2026-01-05', days: 3 },
    ] as never, '2026', {
      people: [{ key: 'a', name: '가나' }, { key: 'c', name: '다라' }],
      allotments: [{ personKey: 'a', userName: '가나', days: 15 }, { personKey: 'name:옛사람', userName: '옛사람', days: 2 }],
    });
    const by = Object.fromEntries(t.map(x => [x.personKey, x]));
    expect(by.a).toMatchObject({ days: 1.5, pending: 2, allotted: 15, remaining: 13.5 });
    expect(by['name:옛사람']).toMatchObject({ days: 3, allotted: 2, remaining: -1 });
    expect(by.c).toMatchObject({ days: 0, allotted: null, remaining: null });
  });
  it('숨긴 퇴사자는 빼고, 같은 이름의 지금 팀원은 남겨요', () => {
    const rows = [
      { userKey: '', userName: '옛 사람', status: 'approved' }, { userKey: 'gone', userName: '나간이', status: 'approved' },
      { userKey: '', userName: '가나', status: 'requested' }, { userKey: 'a', userName: '가나', status: 'approved' },
    ] as never;
    const people = [{ key: 'a', name: '가나' }];
    const names = (keys: string[]) => visibleLeaves(rows, new Set(keys), people).map((l: { userName: string }) => l.userName);
    expect(names([])).toHaveLength(4);
    expect(names(['name:옛사람'])).toEqual(['나간이', '가나', '가나']);
    expect(names(['gone', 'name:가나', 'a'])).toEqual(['옛 사람', '가나', '가나']);
  });
  it('다른 직원의 인사 기록은 인사 담당만 봐요', () => {
    const logs = [{ action: 'leave_created', actorId: 'a' }, { action: 'leave_rejected', actorId: 'b' }, { action: 'login', actorId: 'b' }] as never;
    expect(visibleHrLogs(logs, { canManage: true, userId: 'a' })).toHaveLength(3);
    expect(visibleHrLogs(logs, { canManage: false, userId: 'a' }).map((l: { action: string }) => l.action)).toEqual(['leave_created', 'login']);
    expect(visibleHrLogs(logs, { canManage: false, userId: undefined })).toHaveLength(1);
  });
  it('받은 연차 입력', () => {
    expect(normalizeAllotmentInput({ year: '2026', personKey: 'a', userName: '가나', days: '15.5' })).toEqual({ value: { year: 2026, personKey: 'a', userName: '가나', days: 15.5 } });
    expect(normalizeAllotmentInput({ year: '2026', personKey: 'a', userName: '가나', days: '' }).value?.days).toBeNull();
    expect(normalizeAllotmentInput({ personKey: 'a', userName: '가나', days: '15.3' })).toHaveProperty('error');
    expect(normalizeAllotmentInput({ personKey: '', userName: '가나', days: '1' })).toHaveProperty('error');
  });
});

describe('사무실 IP', () => {
  it('입력 확인', () => {
    expect(normalizeOfficeIps('211.234.56.78\n10.0.0.0/24, ::ffff:1.2.3.4')).toEqual({ value: ['211.234.56.78', '10.0.0.0/24', '1.2.3.4'] });
    expect(normalizeOfficeIps(['300.1.1.1'])).toHaveProperty('error');
    expect(normalizeOfficeIps(['1.2.3.4/4'])).toHaveProperty('error');
  });
  it('맞추기', () => {
    expect(ipInOffice('211.234.56.78', ['211.234.56.78'])).toBe(true);
    expect(ipInOffice('::ffff:211.234.56.78', ['211.234.56.78'])).toBe(true);
    expect(ipInOffice('10.0.0.77', ['10.0.0.0/24'])).toBe(true);
    expect(ipInOffice('10.0.1.77', ['10.0.0.0/24'])).toBe(false);
    expect(ipInOffice('1.1.1.1', [])).toBe(false);
    expect(plainIp('::FFFF:1.2.3.4')).toBe('1.2.3.4');
  });
});

describe('출퇴근 상태', () => {
  it('오늘·지난 날', () => {
    expect(attendanceStatus({ workDate: '2026-12-22', checkInAt: 'x', checkOutAt: null }, '2026-12-22')).toBe('in');
    expect(attendanceStatus({ workDate: '2026-12-21', checkInAt: 'x', checkOutAt: null }, '2026-12-22')).toBe('no_out');
    expect(attendanceStatus({ workDate: '2026-12-21', checkInAt: 'x', checkOutAt: 'y' }, '2026-12-22')).toBe('done');
    expect(attendanceStatus({ workDate: '2026-12-21', checkInAt: null, checkOutAt: null }, '2026-12-22')).toBe('outside');
  });
});

describe('권한', () => {
  const hp = (u: { isOwner?: boolean; permissionKeys?: string[] }, k: string) => Boolean(u.isOwner || u.permissionKeys?.includes(k));
  const staff = { isAdvertiserAccount: false, advertiserIds: null, permissionKeys: ['admin.system.manage'] };
  it('인사 담당만 처리', () => {
    expect(canManageHr({ isOwner: true }, hp)).toBe(true);
    expect(canManageHr(staff, hp)).toBe(false);
    expect(canManageHr({ ...staff, permissionKeys: ['hr.manage'] }, hp)).toBe(true);
    expect(canManageHr({ ...staff, advertiserIds: ['a'], permissionKeys: ['hr.manage'] }, hp)).toBe(false);
    expect(canManageHrClient({ ...staff, permissionKeys: ['hr.manage'] })).toBe(true);
    expect(canManageHrClient(staff)).toBe(false);
  });
  it('회사 직원만 올리기·출퇴근', () => {
    expect(isCompanyStaff(staff)).toBe(true);
    expect(isCompanyStaff({ isAdvertiserAccount: true, advertiserIds: ['a'] })).toBe(false);
    expect(isCompanyStaff({ isAdvertiserAccount: false, advertiserIds: ['a'] })).toBe(false);
  });
});
