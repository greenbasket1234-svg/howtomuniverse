import { describe, expect, it } from 'vitest';
import {
  assignPush, calendarRange, canCompleteTask, canDeleteTask, canEditEvent, canEditTask, canSeeEvent, canSeeTask, dayText, dueLabel, dueState,
  normalizeAssignees, normalizeEventInput, normalizeTaskInput, reminderPush, reminderTime, taskBuckets, taskCardFromRow, taskChanges, taskFromRow,
} from '../../lib/hub/tasks.mjs';
import { canDeleteMessage, canEditMessage, messageFromRow } from '../../lib/hub/chat.mjs';
import { parseSlashTask } from '../features/calendar/calendarApi';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const task = (over: Record<string, unknown> = {}) => ({ id: 't1', title: '시안 받기', note: '', assignee_key: B, assignee_name: '비', created_by: A, created_by_name: '에이', room_id: null, message_id: null, due_on: '2026-12-30', due_time: null, status: 'open', done_at: null, deleted_at: null, ...over });

describe('할 일 내용 확인', () => {
  it('제목은 꼭, 200자까지', () => {
    expect(normalizeTaskInput({ title: '  ' }).error).toBeTruthy();
    expect(normalizeTaskInput({ title: 'x'.repeat(201) }).error).toBeTruthy();
    expect(normalizeTaskInput({ title: ' 보고서\n 보내기 ' }).value).toMatchObject({ title: '보고서 보내기', dueOn: null, dueTime: null });
  });
  it('마감일·시간', () => {
    expect(normalizeTaskInput({ title: 'a', dueOn: '2026-02-30' }).error).toBeTruthy();
    expect(normalizeTaskInput({ title: 'a', dueTime: '10:00' }).error).toBeTruthy();
    expect(normalizeTaskInput({ title: 'a', dueOn: '2026-12-31', dueTime: '24:00' }).error).toBeTruthy();
    expect(normalizeTaskInput({ title: 'a', dueOn: '2026-12-31', dueTime: '09:30' }).value).toMatchObject({ dueOn: '2026-12-31', dueTime: '09:30' });
  });
  it('고치기는 들어온 칸만', () => {
    expect(normalizeTaskInput({ note: '메모' }, { partial: true }).value).toEqual({ note: '메모' });
    expect(normalizeTaskInput({ dueOn: null }, { partial: true }).value).toEqual({ dueOn: null, dueTime: null });
  });
  it('담당자는 한 명 이상, 중복 빼기', () => {
    expect(normalizeAssignees([]).error).toBeTruthy();
    expect(normalizeAssignees(['x']).error).toBeTruthy();
    expect(normalizeAssignees([A, A.toUpperCase(), 'owner']).value).toEqual([A, 'owner']);
  });
  it('캘린더 기간은 100일까지', () => {
    expect(calendarRange('2026-12-01', '2026-11-30').error).toBeTruthy();
    expect(calendarRange('2026-01-01', '2026-12-31').error).toBeTruthy();
    expect(calendarRange('2026-11-30', '2027-01-10').value).toEqual({ from: '2026-11-30', to: '2027-01-10' });
  });
});

describe('할 일 권한(기본안 4·5)', () => {
  it('보기: 만든 사람·담당자·그 방 사람·대표', () => {
    expect(canSeeTask(task(), { me: A })).toBe(true);
    expect(canSeeTask(task(), { me: B })).toBe(true);
    expect(canSeeTask(task(), { me: C })).toBe(false);
    expect(canSeeTask(task(), { me: C, isOwner: true })).toBe(true);
    const inRoom = task({ room_id: 'r1' });
    expect(canSeeTask(inRoom, { me: C, roomKeys: new Set([C]) })).toBe(true);
    expect(canSeeTask(inRoom, { me: C, roomKeys: new Set([A]) })).toBe(false);
    expect(canSeeTask(task({ deleted_at: new Date() }), { me: A })).toBe(false);
  });
  it('완료: 담당자·만든 사람·대표 / 지우기: 만든 사람·대표', () => {
    expect(canCompleteTask(task(), { me: B })).toBe(true);
    expect(canCompleteTask(task(), { me: A })).toBe(true);
    expect(canCompleteTask(task(), { me: C })).toBe(false);
    expect(canCompleteTask(task(), { me: C, isOwner: true })).toBe(true);
    expect(canEditTask(task(), { me: B })).toBe(true);
    expect(canEditTask(task(), { me: C })).toBe(false);
    expect(canDeleteTask(task(), { me: B })).toBe(false);
    expect(canDeleteTask(task(), { me: A })).toBe(true);
    expect(canDeleteTask(task(), { me: C, isOwner: true })).toBe(true);
  });
  it('회사 일정: 참석자 없으면 모두, 있으면 만든 사람·참석자', () => {
    expect(canSeeEvent({ attendees: [], created_by: A }, { me: C })).toBe(true);
    expect(canSeeEvent({ attendees: [B], created_by: A }, { me: C })).toBe(false);
    expect(canSeeEvent({ attendees: [B], created_by: A }, { me: B })).toBe(true);
    expect(canEditEvent({ attendees: [B], created_by: A }, { me: B })).toBe(false);
    expect(canEditEvent({ attendees: [B], created_by: A }, { me: C, isOwner: true })).toBe(true);
  });
});

describe('일정 내용 확인', () => {
  it('끝 날짜·시간 순서', () => {
    expect(normalizeEventInput({ title: '회의', startsOn: '2026-12-30', endsOn: '2026-12-29' }).error).toBeTruthy();
    expect(normalizeEventInput({ title: '회의', startsOn: '2026-12-30', startTime: '15:00', endTime: '14:00' }).error).toBeTruthy();
    expect(normalizeEventInput({ title: '회의', startsOn: '2026-12-30', endTime: '14:00' }).error).toBeTruthy();
    expect(normalizeEventInput({ title: '회의', startsOn: '2026-12-30', startTime: '14:00', attendees: [A, 'bad', A] }).value).toMatchObject({ endsOn: '2026-12-30', startTime: '14:00', attendees: [A] });
  });
});

describe('화면 모양', () => {
  it('마감 상태와 날짜 글', () => {
    expect(dueState(task(), '2026-12-29')).toBe('upcoming');
    expect(dueState(task(), '2026-12-30')).toBe('today');
    expect(dueState(task(), '2026-12-31')).toBe('overdue');
    expect(dueState(task({ status: 'done' }), '2026-12-31')).toBe('done');
    expect(dueState(task({ due_on: null }), '2026-12-31')).toBe('nodue');
    expect(dueLabel('2026-12-30', '15:00')).toBe('12월 30일(수) 오후 3:00까지');
    expect(dueLabel(null, null)).toBe('마감 없음');
  });
  it('pg 날짜(Date)·글자 모두 같은 날짜로', () => {
    expect(dayText(new Date(2026, 11, 30))).toBe('2026-12-30');
    expect(dayText('2026-12-30')).toBe('2026-12-30');
    expect(dayText(null)).toBeNull();
  });
  it('화면용 할 일에는 버튼 권한이 같이', () => {
    const t = taskFromRow(task({ due_time: '09:00:00' }), { me: B, today: '2026-12-30' });
    expect(t).toMatchObject({ dueOn: '2026-12-30', dueTime: '09:00', state: 'today', can: { complete: true, edit: true, remove: false } });
  });
  it('채팅 카드: 지운 할 일은 제목을 비워요', () => {
    expect(taskCardFromRow(task(), { today: '2026-12-29' })).toMatchObject({ title: '시안 받기', createdBy: A, state: 'upcoming' });
    expect(taskCardFromRow(task({ deleted_at: new Date() }))).toMatchObject({ title: '', deleted: true, state: 'deleted' });
  });
  it('내 할 일 나누기(월요일 시작 주)', () => {
    const list = [
      { id: '1', status: 'open', dueOn: '2026-12-27', dueTime: null },
      { id: '2', status: 'open', dueOn: '2026-12-28', dueTime: null },
      { id: '3', status: 'open', dueOn: '2027-01-03', dueTime: null },
      { id: '4', status: 'open', dueOn: '2027-01-04', dueTime: null },
      { id: '5', status: 'open', dueOn: null, dueTime: null },
      { id: '6', status: 'done', dueOn: '2026-12-28', dueTime: null, doneAt: '2026-12-28T01:00:00Z' },
    ];
    const b = taskBuckets(list, '2026-12-28');
    expect(b.overdue.map(t => t.id)).toEqual(['1']);
    expect(b.today.map(t => t.id)).toEqual(['2']);
    expect(b.week.map(t => t.id)).toEqual(['3']);
    expect(b.later.map(t => t.id)).toEqual(['4']);
    expect(b.nodue.map(t => t.id)).toEqual(['5']);
    expect(b.done.map(t => t.id)).toEqual(['6']);
  });
  it('바뀐 칸만 기록', () => {
    expect(taskChanges({ title: 'a', dueOn: '2026-12-30', dueTime: null, assigneeKey: A, note: '' }, { title: 'a' })).toBeNull();
    expect(taskChanges({ title: 'a', dueOn: '2026-12-30', dueTime: null, assigneeKey: A, note: '' }, { dueOn: '2026-12-31', dueTime: null })).toEqual({ before: { dueOn: '2026-12-30' }, after: { dueOn: '2026-12-31' } });
  });
});

describe('알림(기본안 7)', () => {
  it('맡겼을 때: 채팅방이면 그 방으로, 아니면 캘린더로', () => {
    expect(assignPush({ creatorName: '에이', title: '시안', dueOn: '2026-12-30', dueTime: null, roomId: 'r1', taskId: 't1' })).toEqual({ title: '에이님이 할 일을 맡겼어요', body: '시안 · 12월 30일(수)까지', url: '/work/chat?room=r1' });
    expect(assignPush({ creatorName: '에이', title: '시안', dueOn: null, dueTime: null, taskId: 't1' }).url).toBe('/work/calendar?task=t1');
  });
  it('마감 당일 알림은 한국 시간 9시부터, 여러 개면 묶어서', () => {
    expect(reminderTime(new Date('2026-12-27T23:59:00Z'))).toBe(false); // 08:59 KST
    expect(reminderTime(new Date('2026-12-28T00:00:00Z'))).toBe(true); // 09:00 KST
    expect(reminderPush([{ title: '하나' }, { title: '둘' }]).title).toBe('오늘 마감인 할 일이 2개 있어요');
    expect(reminderPush([{ title: '하나' }]).body).toBe('하나');
  });
});

describe('채팅 할 일 카드', () => {
  it('할 일 카드는 메시지로 고치거나 지우지 않아요', () => {
    const msg = { kind: 'task', sender_key: A, created_at: new Date().toISOString(), deleted_at: null };
    expect(canEditMessage(msg, A)).toBe(false);
    expect(canDeleteMessage(msg, A)).toBe(false);
  });
  it('메시지에 할 일 상태가 붙어요', () => {
    const row = { id: 5, room_id: 'r1', sender_key: A, sender_name: '에이', kind: 'task', body: '할 일: 시안', created_at: new Date(), edited_at: null, deleted_at: null };
    const card = taskCardFromRow(task());
    expect(messageFromRow(row, [], card).task).toEqual(card);
    expect('task' in messageFromRow({ ...row, kind: 'text' }, [], null)).toBe(false);
  });
  it('/할일 입력', () => {
    expect(parseSlashTask('/할일 시안 받기')).toBe('시안 받기');
    expect(parseSlashTask('/할 일')).toBe('');
    expect(parseSlashTask('  /할일')).toBe('');
    expect(parseSlashTask('할일 시안')).toBeNull();
    expect(parseSlashTask('/할일시안')).toBeNull();
  });
});
