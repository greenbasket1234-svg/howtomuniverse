// HQ 일정·할 일(hub.tasks, hub.calendar_events) → Google 캘린더. 켜고 끄기·공용 캘린더·실행 방법은 연차(lib/leaveCalendar.mjs)와 같이 씁니다.
//
//  - 할 일: 담당자 본인 캘린더에만(마감일이 있는 것만). 끝내면 제목 앞에 ✓를 붙입니다.
//  - 회사 일정: 참석자가 없으면(직원 모두) 공용 캘린더, 참석자가 있으면 그 사람들 본인 캘린더에만. 공용에는 절대 넣지 않습니다.
//  - 한 방향입니다. 메모는 넣지 않고 HQ 주소만 넣습니다.
//  - 이미 지난 것은 새로 넣지 않습니다. 넣어 둔 것이 바뀌면 지난 것이라도 고치고, 지우면 지웁니다.
import { eventFingerprint } from './leaveCalendar.mjs';

export const WORK_CALENDAR_TABLE_SQL = `CREATE TABLE IF NOT EXISTS work_calendar_events (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  item_id UUID NOT NULL,
  calendar_id TEXT NOT NULL,
  acting_email TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, item_id, calendar_id)
);`;

/** 일정 번호. Google은 a~v와 0~9만 받습니다. */
export const workEventId = (kind, id) => `hq${kind}${String(id).toLowerCase().replace(/[^0-9a-f]/g, '')}`;

const shared = calendarId => calendarId.endsWith('@group.calendar.google.com');
const nextDay = day => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const local = (day, time, plusMinutes = 0) => new Date(Date.parse(`${day}T${time}:00Z`) + plusMinutes * 60000).toISOString().slice(0, 19);
const at = dateTime => ({ dateTime, timeZone: 'Asia/Seoul' });

/** item: { kind:'task'|'event', id, title, startsOn, endsOn, startTime, endTime, done } */
export function workEventBody(item, link) {
  const task = item.kind === 'task';
  const body = {
    summary: `${item.done ? '✓ ' : ''}${task ? '[할 일] ' : ''}${item.title}`,
    description: `HOWTOM HQ 일정·할 일에서 자동으로 넣은 일정이에요. 바꾸려면 HQ에서 바꿔 주세요.\n${link}`,
    start: { date: item.startsOn }, end: { date: nextDay(item.endsOn) },
    transparency: item.startTime && !task ? 'opaque' : 'transparent',
    reminders: { useDefault: Boolean(item.startTime) && !item.done },
    status: 'confirmed',
  };
  if (item.startTime) {
    const start = local(item.startsOn, item.startTime);
    const end = item.endTime ? local(item.endsOn, item.endTime) : '';
    body.start = at(start);
    // 끝 시간이 없으면 할 일은 30분, 회사 일정은 1시간으로 넣습니다(여러 날이면 마지막 날의 같은 시각부터).
    body.end = at(end > start ? end : local(item.endsOn, item.startTime, task ? 30 : 60));
  }
  return body;
}

/**
 * items: 지우지 않은 할 일(마감일 있음)·회사 일정, emails: 직원 키 → 확인된 회사 Google 주소, existing: work_calendar_events 줄
 */
export function planWorkCalendar({ items, emails, existing, calendarId, actingEmail, today, link }) {
  const key = (kind, id, calendar) => `${kind}|${id}|${calendar}`;
  const have = new Map(existing.map(e => [key(e.kind, e.itemId, e.calendarId), e]));
  const byItem = new Map();
  const upserts = [];
  for (const item of items) {
    const toShared = item.kind === 'event' && !item.people.length;
    const targets = toShared
      ? [[calendarId, actingEmail]]
      : [...new Set(item.people.map(k => emails.get(k)).filter(Boolean))].map(email => [email, email]);
    const past = item.endsOn < today;
    byItem.set(`${item.kind}|${item.id}`, { toShared, past, calendars: new Set(targets.map(t => t[0])) });
    const body = workEventBody(item, link);
    const fingerprint = eventFingerprint(body);
    for (const [calendar, acting] of targets) {
      const old = have.get(key(item.kind, item.id, calendar));
      if (old ? old.fingerprint === fingerprint : past) continue;
      upserts.push({ kind: item.kind, itemId: item.id, eventId: workEventId(item.kind, item.id), calendarId: calendar, actingEmail: acting, body, fingerprint });
    }
  }
  const active = new Set(emails.values());
  const removes = existing.filter(e => {
    // 퇴사·연결 해제로 더는 들어갈 수 없는 개인 캘린더는 건드리지 않습니다(계속 실패만 하게 됩니다).
    if (!shared(e.calendarId) && !active.has(e.calendarId)) return false;
    const item = byItem.get(`${e.kind}|${e.itemId}`);
    if (!item) return true;
    if (item.calendars.has(e.calendarId)) return false;
    // 공용 캘린더를 다른 것으로 바꿨을 때 지난 일정은 예전 캘린더에 그대로 둡니다.
    return !(item.past && item.toShared && shared(e.calendarId));
  }).map(e => ({ ...e, eventId: workEventId(e.kind, e.itemId) }));
  return { upserts, removes };
}
