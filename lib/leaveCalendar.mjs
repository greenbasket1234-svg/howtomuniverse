// HQ 근태관리의 승인된 연차 → Google 캘린더(회사 공용 캘린더 + 연차 쓰는 직원 본인 캘린더)
//
//  - 한 방향입니다. HQ가 원본이고, Google에서 고치거나 지워도 HQ 연차는 바뀌지 않습니다.
//  - 우리가 만든 일정(표 leave_calendar_events에 있는 것)만 고치고 지웁니다. 다른 일정은 읽지도 건드리지도 않습니다.
//  - 일정 번호를 연차 번호로 정해 두어, 같은 일을 여러 번 해도 일정이 겹쳐 생기지 않습니다.
//  - 연차 사유는 캘린더에 넣지 않습니다.
//  - 오늘 이후까지 이어지는 연차만 새로 넣고, 지난 연차는 그대로 둡니다. 승인 취소·삭제된 것은 지난 것이라도 지웁니다.
import crypto from 'node:crypto';

export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3/calendars';
const KIND_LABEL = { full: '연차', am: '오전 반차', pm: '오후 반차' };

export const LEAVE_CALENDAR_TABLE_SQL = `CREATE TABLE IF NOT EXISTS leave_calendar_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  calendar_id TEXT NOT NULL,
  acting_email TEXT NOT NULL,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS leave_calendar_events (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  leave_id UUID NOT NULL,
  calendar_id TEXT NOT NULL,
  acting_email TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, leave_id, calendar_id)
);`;

/** 공용 캘린더 ID만 받습니다(개인 캘린더 주소를 잘못 넣어 모두의 연차가 한 사람 캘린더에 쌓이는 일을 막습니다). */
export function normalizeCalendarId(raw) {
  const v = String(raw || '').trim();
  return /^[A-Za-z0-9_.-]{5,200}@group\.calendar\.google\.com$/.test(v) ? v : '';
}

/** 연차 번호(UUID) → 일정 번호. Google은 a~v와 0~9만 받습니다. */
export const leaveEventId = leaveId => `hqleave${String(leaveId).toLowerCase().replace(/[^0-9a-f]/g, '')}`;

const nextDay = day => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** shared: 공용 캘린더면 누구의 연차인지 이름을 붙입니다. 종일 일정의 끝 날짜는 '다음 날'로 적어야 합니다. */
export function leaveEventBody(leave, shared) {
  const label = KIND_LABEL[leave.kind] || KIND_LABEL.full;
  return {
    summary: shared ? `${leave.userName} ${label}` : label,
    description: 'HOWTOM HQ 근태관리에서 자동으로 넣은 일정이에요. 바꾸려면 HQ에서 바꿔 주세요.',
    start: { date: leave.startOn }, end: { date: nextDay(leave.endOn) },
    transparency: !shared && leave.kind === 'full' ? 'opaque' : 'transparent',
    reminders: { useDefault: false },
    status: 'confirmed',
  };
}

export const eventFingerprint = body => crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 32);

/**
 * 지금 연차와 이미 넣은 일정을 비교해 할 일을 정합니다.
 * approved: 승인된 연차 전부(지난 것 포함), emails: 직원 키 → 확인된 회사 Google 주소, existing: leave_calendar_events 줄
 */
export function planLeaveCalendar({ approved, emails, existing, calendarId, actingEmail, today }) {
  const want = new Map();
  const keep = new Set(approved.map(l => l.id));
  for (const leave of approved) {
    if (leave.endOn < today) continue;
    const add = (calendar, acting, shared) => {
      const body = leaveEventBody(leave, shared);
      want.set(`${leave.id}|${calendar}`, { leaveId: leave.id, calendarId: calendar, actingEmail: acting, body, fingerprint: eventFingerprint(body) });
    };
    add(calendarId, actingEmail, true);
    const own = emails.get(leave.userKey);
    if (own) add(own, own, false);
  }
  const have = new Map(existing.map(e => [`${e.leaveId}|${e.calendarId}`, e]));
  const upserts = [...want.entries()].filter(([k, w]) => have.get(k)?.fingerprint !== w.fingerprint).map(([, w]) => w);
  // 연차가 없어졌거나, 공용 캘린더를 다른 것으로 바꿨으면 예전 일정을 지웁니다(지난 연차는 예전 캘린더에 그대로).
  const removes = existing.filter(e => !keep.has(e.leaveId) || (e.calendarId.endsWith('@group.calendar.google.com') && e.calendarId !== calendarId && want.has(`${e.leaveId}|${calendarId}`)));
  return { upserts, removes };
}

/** Google 오류 → 대표가 할 일 */
export function calendarErrorText(status, data) {
  const code = typeof data?.error === 'string' ? data.error : '';
  const text = `${data?.error?.message || ''}`;
  if (code === 'unauthorized_client' || code === 'access_denied') return 'Google 관리 콘솔에서 캘린더 권한을 아직 허용하지 않았어요. 방금 허용했다면 적용까지 시간이 걸릴 수 있어요.';
  if (code === 'invalid_grant') return '정지되었거나 없는 회사 Google 계정이 있어요.';
  if (/has not been used in project|is disabled/i.test(text)) return 'Google Cloud에서 Google Calendar API가 아직 켜져 있지 않아요.';
  if (status === 404) return '공용 캘린더를 찾을 수 없어요. 캘린더 ID와, 대표 회사 계정에 편집 권한이 있는지 확인해 주세요.';
  if (status === 403) return '캘린더에 일정을 넣을 권한이 없어요. 대표 회사 계정에 편집 권한이 있는지 확인해 주세요.';
  return `Google 캘린더 연결에 문제가 있어요(${status}). 잠시 후 자동으로 다시 시도해요.`;
}

/**
 * 계획대로 실행합니다(일정·할 일도 lib/workCalendar.mjs의 계획으로 같이 씁니다). 한 건이 실패해도 나머지는 계속하고, 성공한 것만 표에 남겨 다음에 다시 시도합니다.
 * call(actingEmail, method, url, body) → { status, data }
 */
export async function runLeaveCalendarPlan({ upserts, removes }, { call, saveEvent, deleteEvent }) {
  const result = { saved: 0, removed: 0, failed: 0, error: null };
  const url = (calendar, id) => `${CALENDAR_BASE}/${encodeURIComponent(calendar)}/events${id ? `/${id}` : ''}?sendUpdates=none`;
  const attempt = async work => {
    try { await work(); } catch (error) { result.failed += 1; result.error ??= error?.calendar || '일정을 맞추는 중 오류가 났어요.'; }
  };
  const check = r => { if (r.status < 200 || r.status >= 300) throw Object.assign(new Error('calendar'), { calendar: calendarErrorText(r.status, r.data) }); };
  for (const e of removes) await attempt(async () => {
    const r = await call(e.actingEmail, 'DELETE', url(e.calendarId, e.eventId || leaveEventId(e.leaveId)));
    if (r.status !== 404 && r.status !== 410) check(r); // 이미 지워진 일정이면 끝난 것으로 봅니다.
    await deleteEvent(e); result.removed += 1;
  });
  for (const e of upserts) await attempt(async () => {
    const id = e.eventId || leaveEventId(e.leaveId);
    let r = await call(e.actingEmail, 'POST', url(e.calendarId), { id, ...e.body });
    if (r.status === 409) r = await call(e.actingEmail, 'PUT', url(e.calendarId, id), e.body); // 이미 있으면 고칩니다(지웠던 것도 되살아남).
    check(r);
    await saveEvent(e); result.saved += 1;
  });
  return result;
}
