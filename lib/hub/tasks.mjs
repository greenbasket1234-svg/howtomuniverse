/**
 * lib/hub/tasks.mjs – 일정·할 일 규칙(순수 함수, DB 없음 → 테스트하기 쉽게)
 *
 * 설계: "통합 대시보드 캘린더 + 채팅에서 담당자 지정 할 일"(2026-12-28 대표님 승인, 기본안 8가지)
 *  1. 회사 업무 > 일정·할 일(직원 전원) + 통합 대시보드 이번 주 캘린더 카드
 *  2. 채팅 입력창 '할 일' 버튼·/할일 → 제목·담당자(그 방 사람)·마감일(시간은 고를 때만) → 방에 할 일 카드
 *  3. 담당자 한 명. 여러 명을 고르면 사람마다 따로 할 일
 *  4. 보는 사람: 만든 사람·담당자·올린 방 사람. 대표는 전부
 *  5. 완료: 담당자·만든 사람·대표 / 날짜·담당자 바꾸기: 만든 사람·담당자 / 지우기: 만든 사람·대표(기록은 남음)
 *  6. 캘린더: 할 일 마감일, 승인된 연차·반차, 회사 일정
 *  7. 알림: 맡기면 담당자에게 웹 푸시, 마감 당일 오전 9시에 안 끝난 할 일만 한 번 더
 *  8. 채팅 메시지 메뉴 '할 일로 만들기'
 */

export const TASK_TITLE_MAX = 200;
export const TASK_NOTE_MAX = 2000;
export const TASK_MAX_ASSIGNEES = 20;
export const CALENDAR_MAX_DAYS = 100;
/** 마감 당일 알림 시각(한국 시간) */
export const TASK_REMIND_HOUR_KST = 9;

const clean = (v, max) => String(v ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
const oneLine = (v, max) => clean(v, max * 2).replace(/\s+/g, ' ').trim().slice(0, max + 1);

/** 한국 시간 날짜 'YYYY-MM-DD' */
export function kstDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
/** 한국 시간 시(0~23) */
export const kstHour = (d = new Date()) => new Date(d.getTime() + 9 * 3600 * 1000).getUTCHours();

export const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === String(v);
export const isTime = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** DB 날짜·시간 값 → 'YYYY-MM-DD' / 'HH:MM' (pg는 date를 Date로, time을 'HH:MM:SS'로 줘요) */
export function dayText(v) {
  if (!v) return null;
  if (v instanceof Date) {
    // pg가 date를 서버 시간대 자정으로 만들어요. 그 날짜 그대로 읽어요.
    const y = v.getFullYear(), m = String(v.getMonth() + 1).padStart(2, '0'), d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(v).slice(0, 10);
  return isDate(s) ? s : null;
}
export const timeText = v => (v ? String(v).slice(0, 5) : null);

/** 할 일 내용 확인. partial이면 들어온 칸만 확인해요(고치기). */
export function normalizeTaskInput(body = {}, { partial = false } = {}) {
  const out = {};
  if (!partial || body.title !== undefined) {
    const title = oneLine(body.title, TASK_TITLE_MAX);
    if (!title) return { error: '할 일 제목을 적어 주세요.' };
    if (title.length > TASK_TITLE_MAX) return { error: `할 일 제목은 ${TASK_TITLE_MAX}자까지예요.` };
    out.title = title;
  }
  if (!partial || body.note !== undefined) {
    const note = clean(body.note, TASK_NOTE_MAX + 1).replace(/\r\n?/g, '\n').trim();
    if (note.length > TASK_NOTE_MAX) return { error: `메모는 ${TASK_NOTE_MAX.toLocaleString('ko-KR')}자까지예요.` };
    out.note = note;
  }
  if (!partial || body.dueOn !== undefined || body.dueTime !== undefined) {
    const dueOn = body.dueOn === null || body.dueOn === '' || body.dueOn === undefined ? null : String(body.dueOn);
    const dueTime = body.dueTime === null || body.dueTime === '' || body.dueTime === undefined ? null : String(body.dueTime).slice(0, 5);
    if (dueOn && !isDate(dueOn)) return { error: '마감일을 다시 골라 주세요.' };
    if (dueTime && !isTime(dueTime)) return { error: '마감 시간을 다시 골라 주세요.' };
    if (dueTime && !dueOn) return { error: '마감 시간을 넣으려면 마감일도 골라 주세요.' };
    out.dueOn = dueOn;
    out.dueTime = dueTime;
  }
  return { value: out };
}

/** 회사 일정 내용 확인 */
export function normalizeEventInput(body = {}) {
  const title = oneLine(body.title, TASK_TITLE_MAX);
  if (!title) return { error: '일정 제목을 적어 주세요.' };
  if (title.length > TASK_TITLE_MAX) return { error: `일정 제목은 ${TASK_TITLE_MAX}자까지예요.` };
  const note = clean(body.note, TASK_NOTE_MAX + 1).replace(/\r\n?/g, '\n').trim();
  if (note.length > TASK_NOTE_MAX) return { error: `메모는 ${TASK_NOTE_MAX.toLocaleString('ko-KR')}자까지예요.` };
  const startsOn = String(body.startsOn || '');
  const endsOn = body.endsOn ? String(body.endsOn) : startsOn;
  if (!isDate(startsOn)) return { error: '일정 날짜를 골라 주세요.' };
  if (!isDate(endsOn) || endsOn < startsOn) return { error: '끝나는 날짜는 시작 날짜와 같거나 뒤여야 해요.' };
  if (dayDiff(startsOn, endsOn) > 62) return { error: '일정은 두 달까지 이어서 넣을 수 있어요.' };
  const startTime = body.startTime ? String(body.startTime).slice(0, 5) : null;
  const endTime = body.endTime ? String(body.endTime).slice(0, 5) : null;
  if (startTime && !isTime(startTime)) return { error: '시작 시간을 다시 골라 주세요.' };
  if (endTime && !isTime(endTime)) return { error: '끝 시간을 다시 골라 주세요.' };
  if (endTime && !startTime) return { error: '끝 시간을 넣으려면 시작 시간도 골라 주세요.' };
  if (startTime && endTime && startsOn === endsOn && endTime < startTime) return { error: '끝 시간은 시작 시간보다 뒤여야 해요.' };
  const keys = Array.isArray(body.attendees) ? body.attendees : [];
  const attendees = [...new Set(keys.map(v => String(v || '').trim().toLowerCase()).filter(isUserKey))];
  if (attendees.length > 100) return { error: '참석자는 100명까지 넣을 수 있어요.' };
  return { value: { title, note, startsOn, endsOn, startTime, endTime, attendees } };
}

const KEY_RE = /^(owner|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
export const isUserKey = v => KEY_RE.test(String(v || ''));

/** 담당자 목록 확인(한 명 이상, 중복 빼기) */
export function normalizeAssignees(list) {
  const arr = Array.isArray(list) ? list : (list ? [list] : []);
  const keys = [...new Set(arr.map(v => String(v || '').trim().toLowerCase()).filter(isUserKey))];
  if (!keys.length) return { error: '담당자를 골라 주세요.' };
  if (keys.length > TASK_MAX_ASSIGNEES) return { error: `담당자는 한 번에 ${TASK_MAX_ASSIGNEES}명까지 고를 수 있어요.` };
  return { value: keys };
}

/** 캘린더 기간 확인: from~to(한국 날짜), 최대 100일 */
export function calendarRange(from, to) {
  if (!isDate(from) || !isDate(to)) return { error: '기간을 다시 골라 주세요.' };
  if (to < from) return { error: '끝 날짜가 시작 날짜보다 앞이에요.' };
  if (dayDiff(from, to) > CALENDAR_MAX_DAYS) return { error: `한 번에 ${CALENDAR_MAX_DAYS}일까지 볼 수 있어요.` };
  return { value: { from, to } };
}

// ── 권한 ───────────────────────────────────────────────────────
/**
 * 이 할 일을 볼 수 있나.
 * ctx: { me, isOwner, roomKeys: Set(그 방에 지금 들어 있는 사람) }
 */
export function canSeeTask(task, { me, isOwner = false, roomKeys = null } = {}) {
  if (!task || task.deleted_at) return Boolean(isOwner && task);
  if (isOwner) return true;
  if (task.created_by === me || task.assignee_key === me) return true;
  return Boolean(task.room_id && roomKeys && roomKeys.has(me));
}
/** 완료·다시 열기: 담당자·만든 사람·대표 */
export const canCompleteTask = (task, { me, isOwner = false } = {}) => Boolean(task && !task.deleted_at && (isOwner || task.assignee_key === me || task.created_by === me));
/** 제목·메모·날짜·담당자 바꾸기: 만든 사람·담당자(대표도) */
export const canEditTask = (task, { me, isOwner = false } = {}) => Boolean(task && !task.deleted_at && (isOwner || task.assignee_key === me || task.created_by === me));
/** 지우기: 만든 사람·대표 */
export const canDeleteTask = (task, { me, isOwner = false } = {}) => Boolean(task && !task.deleted_at && (isOwner || task.created_by === me));

/** 회사 일정: 참석자가 비면 직원 모두, 있으면 만든 사람·참석자. 대표는 전부. */
export function canSeeEvent(ev, { me, isOwner = false } = {}) {
  if (!ev || ev.deleted_at) return false;
  if (isOwner) return true;
  const att = Array.isArray(ev.attendees) ? ev.attendees : [];
  return !att.length || ev.created_by === me || att.includes(me);
}
export const canEditEvent = (ev, { me, isOwner = false } = {}) => Boolean(ev && !ev.deleted_at && (isOwner || ev.created_by === me));

// ── 화면용 모양 ─────────────────────────────────────────────────
/** 마감 상태: done | overdue | today | upcoming | nodue */
export function dueState(task, today = kstDate()) {
  if (task.status === 'done') return 'done';
  const due = dayText(task.due_on);
  if (!due) return 'nodue';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  return 'upcoming';
}

export function taskFromRow(row, { me, isOwner = false, roomKeys = null, roomName = null, today = kstDate() } = {}) {
  const deleted = Boolean(row.deleted_at);
  const t = {
    id: String(row.id),
    title: row.title,
    note: row.note || '',
    assigneeKey: row.assignee_key,
    assigneeName: row.assignee_name || '',
    createdBy: row.created_by,
    createdByName: row.created_by_name || '',
    roomId: row.room_id ? String(row.room_id) : null,
    roomName: roomName || null,
    messageId: row.message_id ? String(row.message_id) : null,
    dueOn: dayText(row.due_on),
    dueTime: timeText(row.due_time),
    status: row.status,
    state: deleted ? 'deleted' : dueState(row, today),
    doneAt: row.done_at ? new Date(row.done_at).toISOString() : null,
    doneByName: row.done_by_name || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    deleted,
    can: {
      complete: canCompleteTask(row, { me, isOwner }),
      edit: canEditTask(row, { me, isOwner }),
      remove: canDeleteTask(row, { me, isOwner }),
    },
  };
  if (roomKeys) t.roomMember = roomKeys.has(me);
  return t;
}

/** 채팅 카드에 붙일 짧은 모양(카드는 방 사람 모두가 같은 것을 받아요. 완료 버튼은 화면이 담당자·만든 사람·대표인지 보고 정해요) */
export function taskCardFromRow(row, { today = kstDate() } = {}) {
  if (!row) return null;
  const deleted = Boolean(row.deleted_at);
  return {
    id: String(row.id),
    title: deleted ? '' : row.title,
    assigneeKey: row.assignee_key,
    assigneeName: row.assignee_name || '',
    createdBy: row.created_by,
    createdByName: row.created_by_name || '',
    dueOn: deleted ? null : dayText(row.due_on),
    dueTime: deleted ? null : timeText(row.due_time),
    status: row.status,
    state: deleted ? 'deleted' : dueState(row, today),
    doneByName: row.done_by_name || '',
    deleted,
  };
}

export function eventFromRow(row, { me, isOwner = false, names = new Map() } = {}) {
  const att = Array.isArray(row.attendees) ? row.attendees : [];
  return {
    id: String(row.id),
    title: row.title,
    note: row.note || '',
    startsOn: dayText(row.starts_on),
    endsOn: dayText(row.ends_on),
    startTime: timeText(row.start_time),
    endTime: timeText(row.end_time),
    attendees: att.map(k => ({ key: k, name: names.get(k)?.name || '직원' })),
    everyone: att.length === 0,
    createdBy: row.created_by,
    createdByName: row.created_by_name || '',
    canEdit: canEditEvent(row, { me, isOwner }),
  };
}

/** '오후 3:00' 처럼 */
export function timeLabel(t) {
  if (!isTime(t)) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`;
}
/** '12월 30일(화)' 처럼 */
export function dayLabel(day) {
  if (!isDate(day)) return '';
  const d = new Date(`${day}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${'일월화수목금토'[d.getUTCDay()]})`;
}
export function dueLabel(dueOn, dueTime) {
  if (!dueOn) return '마감 없음';
  return `${dayLabel(dueOn)}${dueTime ? ` ${timeLabel(dueTime)}` : ''}까지`;
}

/** 방에 남는 카드 글(목록 미리 보기·검색에 쓰여요) */
export const taskCardBody = title => `할 일: ${String(title || '').slice(0, TASK_TITLE_MAX)}`;

/** 맡겼을 때 담당자 알림 */
export function assignPush({ creatorName, title, dueOn, dueTime, roomId = null, taskId }) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  return {
    title: `${creatorName || '직원'}님이 할 일을 맡겼어요`,
    body: `${t.length > 60 ? `${t.slice(0, 60)}…` : t} · ${dueLabel(dueOn, dueTime)}`,
    url: roomId ? `/work/chat?room=${encodeURIComponent(roomId)}` : `/work/calendar?task=${encodeURIComponent(taskId || '')}`,
  };
}
/** 완료했을 때 만든 사람 알림 */
export function donePush({ doerName, title, taskId }) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  return { title: `${doerName || '직원'}님이 할 일을 끝냈어요`, body: t.length > 80 ? `${t.slice(0, 80)}…` : t, url: `/work/calendar?task=${encodeURIComponent(taskId || '')}` };
}
/** 마감 당일 오전 9시 알림(사람마다 한 번에 모아서) */
export function reminderPush(tasks) {
  const n = tasks.length;
  const first = String(tasks[0]?.title || '').replace(/\s+/g, ' ').trim();
  return {
    title: n > 1 ? `오늘 마감인 할 일이 ${n}개 있어요` : '오늘 마감인 할 일이 있어요',
    body: n > 1 ? `${first.slice(0, 50)} 외 ${n - 1}개` : first.slice(0, 80),
    url: '/work/calendar',
  };
}
/** 지금 마감 당일 알림을 보낼 때인가(한국 시간 9시 이후) */
export const reminderTime = (now = new Date()) => kstHour(now) >= TASK_REMIND_HOUR_KST;

/** 내 할 일 목록 나누기: 지남 · 오늘 · 이번 주(일요일까지) · 나중 · 마감 없음 · 끝낸 일 */
export function taskBuckets(tasks, today = kstDate()) {
  const wd = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // 월 0 … 일 6
  const weekEnd = addDays(today, 6 - wd);
  const out = { overdue: [], today: [], week: [], later: [], nodue: [], done: [] };
  for (const t of tasks) {
    if (t.status === 'done') { out.done.push(t); continue; }
    if (!t.dueOn) out.nodue.push(t);
    else if (t.dueOn < today) out.overdue.push(t);
    else if (t.dueOn === today) out.today.push(t);
    else if (t.dueOn <= weekEnd) out.week.push(t);
    else out.later.push(t);
  }
  const byDue = (a, b) => `${a.dueOn || '9999'}${a.dueTime || '99'}`.localeCompare(`${b.dueOn || '9999'}${b.dueTime || '99'}`);
  for (const k of ['overdue', 'today', 'week', 'later']) out[k].sort(byDue);
  out.done.sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  return out;
}

/** 무엇이 바뀌었나(기록용): 바뀐 칸만 */
export function taskChanges(before, after) {
  const keys = ['title', 'note', 'dueOn', 'dueTime', 'assigneeKey'];
  const b = {}, a = {};
  for (const k of keys) if (after[k] !== undefined && after[k] !== before[k]) { b[k] = before[k] ?? null; a[k] = after[k] ?? null; }
  return Object.keys(a).length ? { before: b, after: a } : null;
}
