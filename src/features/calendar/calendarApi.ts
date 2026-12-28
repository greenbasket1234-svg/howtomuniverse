/** 회사 업무 > 일정·할 일 API (서버: lib/hub/taskRoutes.mjs, 규칙: lib/hub/tasks.mjs) */
import { apiFetch } from '../../hooks/useApi';

export type CalPerson = { key: string; name: string; title: string; department: string };
export type CalMe = { allowed: boolean; reason?: string; userKey?: string; name?: string; isOwner?: boolean; chatEnabled?: boolean; today?: string; people?: CalPerson[] };
export type TaskState = 'done' | 'overdue' | 'today' | 'upcoming' | 'nodue' | 'deleted';
export type CalTask = {
  id: string; title: string; note: string; assigneeKey: string; assigneeName: string; createdBy: string; createdByName: string;
  roomId: string | null; roomName: string | null; messageId: string | null; dueOn: string | null; dueTime: string | null;
  status: 'open' | 'done'; state: TaskState; doneAt: string | null; doneByName: string; createdAt: string | null; deleted: boolean;
  can: { complete: boolean; edit: boolean; remove: boolean }; roomMember?: boolean;
};
export type CalEvent = {
  id: string; title: string; note: string; startsOn: string; endsOn: string; startTime: string | null; endTime: string | null;
  attendees: Array<{ key: string; name: string }>; everyone: boolean; createdBy: string; createdByName: string; canEdit: boolean;
};
export type CalLeave = { id: string; key: string | null; name: string; kind: string; kindLabel: string; startsOn: string; endsOn: string };
export type CalItems = { range: { from: string; to: string }; scope: 'mine' | 'team'; today: string; tasks: CalTask[]; events: CalEvent[]; leaves: CalLeave[] };
export type TaskBuckets = { overdue: CalTask[]; today: CalTask[]; week: CalTask[]; later: CalTask[]; nodue: CalTask[]; done: CalTask[] };
export type TaskHistory = { action: 'created' | 'edited' | 'done' | 'reopened' | 'deleted'; actorName: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string };
export type NewTask = { title: string; note?: string; dueOn?: string | null; dueTime?: string | null; assignees: string[]; roomId?: string; sourceMessageId?: string };
export type TaskPatch = Partial<{ title: string; note: string; dueOn: string | null; dueTime: string | null; assigneeKey: string; done: boolean }>;
export type EventInput = { title: string; note?: string; startsOn: string; endsOn?: string; startTime?: string | null; endTime?: string | null; attendees?: string[] };

const j = (body: unknown) => JSON.stringify(body);

export const calendarApi = {
  me: () => apiFetch<CalMe>('/calendar/me'),
  items: (from: string, to: string, scope: 'mine' | 'team') => apiFetch<CalItems>(`/calendar/items?from=${from}&to=${to}&scope=${scope}`),
  myTasks: () => apiFetch<{ today: string; buckets: TaskBuckets; delegated: CalTask[] }>('/calendar/my-tasks'),
  task: (id: string) => apiFetch<{ task: CalTask; history: TaskHistory[] }>(`/calendar/tasks/${id}`),
  createTasks: (input: NewTask) => apiFetch<{ tasks: CalTask[] }>('/calendar/tasks', { method: 'POST', body: j(input) }),
  updateTask: (id: string, patch: TaskPatch) => apiFetch<{ task: CalTask }>(`/calendar/tasks/${id}`, { method: 'PATCH', body: j(patch) }),
  removeTask: (id: string) => apiFetch<{ ok: true }>(`/calendar/tasks/${id}`, { method: 'DELETE' }),
  createEvent: (input: EventInput) => apiFetch<{ event: CalEvent }>('/calendar/events', { method: 'POST', body: j(input) }),
  updateEvent: (id: string, input: EventInput) => apiFetch<{ event: CalEvent }>(`/calendar/events/${id}`, { method: 'PATCH', body: j(input) }),
  removeEvent: (id: string) => apiFetch<{ ok: true }>(`/calendar/events/${id}`, { method: 'DELETE' }),
};

// ── 날짜 도우미(한국 시간) ──────────────────────────────────────
export const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 그 주 월요일 */
export const weekStart = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
export const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];
export function timeLabel(t: string | null) {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`;
}
export function dayLabel(day: string | null, { weekday = true } = {}) {
  if (!day) return '';
  const d = new Date(`${day}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일${weekday ? `(${'일월화수목금토'[d.getUTCDay()]})` : ''}`;
}
export function dueLabel(dueOn: string | null, dueTime: string | null) {
  if (!dueOn) return '마감 없음';
  return `${dayLabel(dueOn)}${dueTime ? ` ${timeLabel(dueTime)}` : ''}까지`;
}
export const STATE_LABEL: Record<TaskState, string> = { done: '완료', overdue: '마감 지남', today: '오늘 마감', upcoming: '진행 중', nodue: '진행 중', deleted: '지운 할 일' };

/** '/할일 제목' 또는 '/할 일 제목'으로 시작하면 제목(빈 글자 가능)을, 아니면 null */
export function parseSlashTask(text: string): string | null {
  const m = /^\s*\/할\s?일(?:\s+([\s\S]*))?$/.exec(text);
  return m ? (m[1] || '').trim() : null;
}
