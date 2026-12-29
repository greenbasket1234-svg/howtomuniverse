/**
 * lib/hub/taskRoutes.mjs – 일정·할 일 API와 마감 당일 알림
 *
 * 설계: "통합 대시보드 캘린더 + 채팅에서 담당자 지정 할 일"(2026-12-28 승인). 규칙은 lib/hub/tasks.mjs.
 *  - 쓰는 사람: 사내 채팅과 같은 기준의 회사 직원(대표 + 전체 광고주 담당 직원, 대표가 켜 준 일부 담당 직원).
 *    채팅이 꺼져 있어도 캘린더는 열려요. 채팅방에서 올리기만 채팅이 켜져 있어야 해요.
 *  - 표: hub.tasks, hub.task_events(기록), hub.calendar_events(회사 일정). 연차는 public.leave_requests(승인된 것만) 읽기만.
 *  - 알림: 맡기면 담당자에게 웹 푸시(방을 보고 있으면 생략), 끝내면 만든 사람에게, 마감 당일 오전 9시(한국)에 안 끝난 할 일만 한 번.
 * 주소: /api/calendar/{me, items, my-tasks, tasks, tasks/:id, events, events/:id}
 */
import {
  assignPush, calendarRange, canCompleteTask, canDeleteTask, canEditEvent, canEditTask, canSeeEvent, canSeeTask, dayText, donePush,
  eventFromRow, kstDate, normalizeAssignees, normalizeEventInput, normalizeTaskInput, reminderPush, reminderTime, taskBuckets,
  taskCardBody, taskChanges, taskFromRow, isUserKey,
} from './tasks.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REMIND_EVERY_MS = 5 * 60 * 1000;
const LEAVE_KIND_LABEL = { full: '연차', am: '오전 반차', pm: '오후 반차' };

export function createTaskApi(deps) {
  const { sendJson, readJson, chat, log = console } = deps;
  const pool = () => deps.pool;
  const isReady = () => Boolean(deps.isReady?.());
  let timer = null;

  async function withTx(fn) {
    const client = await pool().connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  const notify = (keys, msg) => { if (deps.notifyUsers && keys.length) deps.notifyUsers(keys, msg).catch(() => {}); };
  const addEvent = (q, taskId, action, me, myName, before = null, after = null) =>
    q.query('INSERT INTO hub.task_events (task_id, action, actor_key, actor_name, before, after) VALUES ($1::uuid,$2,$3,$4,$5,$6)',
      [taskId, action, me, myName, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]);

  /** 연차(승인된 것): [{ key, name, kind, kindLabel, startsOn, endsOn }] */
  async function leavesBetween(from, to) {
    if (!deps.tenantId) return [];
    const tenantId = await deps.tenantId();
    if (!tenantId) return [];
    const r = await pool().query(
      `SELECT id::text AS id, user_key, user_name, kind, start_on, end_on FROM public.leave_requests
        WHERE tenant_id = $1 AND status = 'approved' AND start_on <= $3::date AND end_on >= $2::date ORDER BY start_on, user_name`, [tenantId, from, to]).catch(err => {
      log.warn?.('[일정] 연차 읽기 실패:', err?.message || err);
      return { rows: [] };
    });
    return r.rows.map(x => ({ id: x.id, key: x.user_key || null, name: x.user_name || '', kind: x.kind, kindLabel: LEAVE_KIND_LABEL[x.kind] || '연차', startsOn: dayText(x.start_on), endsOn: dayText(x.end_on) }));
  }

  /** 할 일 줄들을 이 사람이 볼 수 있는 것만 화면용으로 */
  async function visibleTasks(rows, ctx) {
    const roomIds = rows.map(r => r.room_id).filter(Boolean).map(String);
    const roomKeys = await chat.roomsActiveKeys(roomIds);
    const titles = await chat.roomTitles(roomIds, ctx.me);
    const today = kstDate();
    return rows
      .filter(r => canSeeTask(r, { ...ctx, roomKeys: r.room_id ? roomKeys.get(String(r.room_id)) || new Set() : null }))
      .map(r => taskFromRow(r, { ...ctx, today, roomKeys: r.room_id ? roomKeys.get(String(r.room_id)) || new Set() : null, roomName: r.room_id ? titles.get(String(r.room_id)) || null : null }));
  }

  /** 할 일 한 건(지운 것 포함) + 보는 권한 */
  async function loadTask(id, ctx, q = pool()) {
    if (!UUID_RE.test(String(id || ''))) return null;
    const row = (await q.query('SELECT * FROM hub.tasks WHERE id = $1::uuid', [id])).rows[0];
    if (!row) return null;
    const roomKeys = row.room_id ? new Set(await chat.roomActiveKeys(String(row.room_id), q)) : null;
    if (!canSeeTask(row, { ...ctx, roomKeys })) return null;
    return { row, roomKeys };
  }

  // ── 마감 당일 오전 9시 알림 ───────────────────────────────────
  async function remind(now = new Date()) {
    if (!pool() || !isReady() || !reminderTime(now)) return 0;
    const today = kstDate(now);
    try {
      // 먼저 표시하고(여러 서버가 떠도 한 번만) 그 줄들로 보내요.
      const r = await pool().query(
        `UPDATE hub.tasks SET reminded_on = $1::date
          WHERE due_on = $1::date AND status = 'open' AND deleted_at IS NULL AND (reminded_on IS NULL OR reminded_on < $1::date)
          RETURNING id::text AS id, assignee_key, title, due_time`, [today]);
      const byUser = new Map();
      for (const t of r.rows) { if (!byUser.has(t.assignee_key)) byUser.set(t.assignee_key, []); byUser.get(t.assignee_key).push(t); }
      for (const [key, list] of byUser) notify([key], reminderPush(list.sort((a, b) => String(a.due_time || '99').localeCompare(String(b.due_time || '99')))));
      return r.rowCount;
    } catch (err) {
      log.warn?.('[일정] 마감 알림 실패:', err?.message || err);
      return 0;
    }
  }
  /** 오늘 마감인데 이미 9시가 지났으면 따로 알림 보내지 않게 표시해 둘 날짜 */
  const remindedOnFor = (dueOn, now = new Date()) => (dueOn && dueOn === kstDate(now) && reminderTime(now) ? dueOn : null);

  function start() {
    if (timer) return;
    const tick = () => { remind().catch(() => {}); };
    setTimeout(tick, 10_000).unref?.();
    timer = setInterval(tick, REMIND_EVERY_MS);
    timer.unref?.();
  }
  function stop() { clearInterval(timer); timer = null; }

  // ── 요청 처리 ─────────────────────────────────────────────────
  async function handle(req, res, pathname, requester) {
    if (pathname !== '/api/calendar' && !pathname.startsWith('/api/calendar/')) return false;
    const send = (status, body) => { sendJson(res, status, body); return true; };
    if (!pool()) return send(400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
    if (!requester) return send(401, { error: '로그인이 필요합니다.' });
    if (requester.isAdvertiserAccount || requester.rentcarPartnerId) {
      return pathname === '/api/calendar/me' ? send(200, { allowed: false, reason: 'advertiser' }) : send(403, { error: '일정·할 일은 회사 직원만 쓸 수 있어요.', code: 'CALENDAR_FORBIDDEN' });
    }
    if (!isReady()) return send(503, { error: '허브가 아직 준비되지 않았어요(마이그레이션 확인 필요).' });
    let access;
    try { access = await chat.staffAccess(requester); } catch (err) {
      log.error?.('[일정] 권한 확인 실패:', err?.message || err);
      return send(500, { error: '일정·할 일을 여는 중 오류가 났어요. 잠시 뒤 다시 해 주세요.' });
    }
    if (!access.allowed) {
      return pathname === '/api/calendar/me' ? send(200, { allowed: false, reason: access.reason }) : send(403, { error: '일정·할 일은 회사 직원만 쓸 수 있어요.', code: 'CALENDAR_FORBIDDEN' });
    }
    const { me, myName, isOwner } = access;
    const ctx = { me, isOwner };
    const url = new URL(req.url, 'http://local');
    try {
      return await route();
    } catch (err) {
      if (err?.userMessage) return send(err.status || 400, { error: err.userMessage });
      log.error?.('[일정] 요청 처리 실패:', err?.message || err);
      return send(500, { error: '일정·할 일 처리 중 오류가 났어요. 잠시 뒤 다시 해 주세요.' });
    }

    async function route() {
      if (req.method === 'GET' && pathname === '/api/calendar/me') {
        return send(200, { allowed: true, userKey: me, name: myName, isOwner, chatEnabled: Boolean(chat.enabled?.()), today: kstDate(), people: await chat.staffPeople() });
      }

      // 캘린더 칸: 할 일 마감일 · 회사 일정 · 승인된 연차
      if (req.method === 'GET' && pathname === '/api/calendar/items') {
        const range = calendarRange(url.searchParams.get('from'), url.searchParams.get('to'));
        if (range.error) return send(400, { error: range.error });
        const { from, to } = range.value;
        const scope = url.searchParams.get('scope') === 'team' ? 'team' : 'mine';
        const taskRows = scope === 'mine'
          ? (await pool().query(`SELECT * FROM hub.tasks WHERE deleted_at IS NULL AND due_on BETWEEN $1::date AND $2::date AND assignee_key = $3 ORDER BY due_on, due_time NULLS LAST, created_at`, [from, to, me])).rows
          : (await pool().query(`SELECT * FROM hub.tasks WHERE deleted_at IS NULL AND due_on BETWEEN $1::date AND $2::date ORDER BY due_on, due_time NULLS LAST, created_at LIMIT 2000`, [from, to])).rows;
        const evRows = (await pool().query(`SELECT * FROM hub.calendar_events WHERE deleted_at IS NULL AND starts_on <= $2::date AND ends_on >= $1::date ORDER BY starts_on, start_time NULLS FIRST, created_at LIMIT 1000`, [from, to])).rows
          .filter(e => canSeeEvent(e, ctx))
          .filter(e => scope === 'team' || !(e.attendees || []).length || e.created_by === me || (e.attendees || []).includes(me));
        const names = await chat.namesFor(evRows.flatMap(e => e.attendees || []));
        let leaves = await leavesBetween(from, to);
        if (scope === 'mine') leaves = leaves.filter(l => l.key === me);
        return send(200, {
          range: { from, to }, scope, today: kstDate(),
          tasks: await visibleTasks(taskRows, ctx),
          events: evRows.map(e => eventFromRow(e, { ...ctx, names })),
          leaves,
        });
      }

      // 내 할 일 목록(옆 칸): 내가 맡은 일 + 내가 맡긴 일
      if (req.method === 'GET' && pathname === '/api/calendar/my-tasks') {
        const mine = (await pool().query(
          `SELECT * FROM hub.tasks WHERE deleted_at IS NULL AND assignee_key = $1 AND (status = 'open' OR done_at > now() - interval '14 days')
            ORDER BY due_on NULLS LAST, due_time NULLS LAST, created_at LIMIT 500`, [me])).rows;
        const delegated = (await pool().query(
          `SELECT * FROM hub.tasks WHERE deleted_at IS NULL AND created_by = $1 AND assignee_key <> $1 AND (status = 'open' OR done_at > now() - interval '7 days')
            ORDER BY (status = 'done'), due_on NULLS LAST, created_at LIMIT 300`, [me])).rows;
        const today = kstDate();
        return send(200, { today, buckets: taskBuckets(await visibleTasks(mine, ctx), today), delegated: await visibleTasks(delegated, ctx) });
      }

      if (req.method === 'POST' && pathname === '/api/calendar/tasks') return createTasks(await readJson(req));

      const taskMatch = pathname.match(/^\/api\/calendar\/tasks\/([0-9a-f-]{36})$/i);
      if (taskMatch) {
        const id = taskMatch[1].toLowerCase();
        if (req.method === 'GET') {
          const found = await loadTask(id, ctx);
          if (!found) return send(404, { error: '할 일을 찾지 못했어요.' });
          const titles = found.row.room_id ? await chat.roomTitles([String(found.row.room_id)], me) : new Map();
          const history = (await pool().query('SELECT action, actor_name, before, after, at FROM hub.task_events WHERE task_id = $1::uuid ORDER BY id', [id])).rows
            .map(h => ({ action: h.action, actorName: h.actor_name || '', before: h.before, after: h.after, at: new Date(h.at).toISOString() }));
          return send(200, { task: taskFromRow(found.row, { ...ctx, roomKeys: found.roomKeys, roomName: found.row.room_id ? titles.get(String(found.row.room_id)) || null : null }), history });
        }
        if (req.method === 'PATCH') return updateTask(id, await readJson(req));
        if (req.method === 'DELETE') return deleteTask(id);
      }

      if (req.method === 'POST' && pathname === '/api/calendar/events') {
        const v = normalizeEventInput(await readJson(req));
        if (v.error) return send(400, { error: v.error });
        const allowed = new Set((await chat.staffPeople()).map(p => p.key));
        const attendees = v.value.attendees.filter(k => allowed.has(k));
        const row = (await pool().query(
          `INSERT INTO hub.calendar_events (title, note, starts_on, ends_on, start_time, end_time, attendees, created_by, created_by_name)
           VALUES ($1,$2,$3::date,$4::date,$5::time,$6::time,$7::text[],$8,$9) RETURNING *`,
          [v.value.title, v.value.note, v.value.startsOn, v.value.endsOn, v.value.startTime, v.value.endTime, attendees, me, myName])).rows[0];
        const names = await chat.namesFor(attendees);
        return send(200, { event: eventFromRow(row, { ...ctx, names }) });
      }
      const evMatch = pathname.match(/^\/api\/calendar\/events\/([0-9a-f-]{36})$/i);
      if (evMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const ev = (await pool().query('SELECT * FROM hub.calendar_events WHERE id = $1::uuid AND deleted_at IS NULL', [evMatch[1]])).rows[0];
        if (!ev || !canSeeEvent(ev, ctx)) return send(404, { error: '일정을 찾지 못했어요.' });
        if (!canEditEvent(ev, ctx)) return send(403, { error: '일정을 만든 사람과 대표님만 바꿀 수 있어요.' });
        if (req.method === 'DELETE') {
          await pool().query('UPDATE hub.calendar_events SET deleted_at = now(), deleted_by = $2, updated_at = now() WHERE id = $1::uuid', [ev.id, me]);
          return send(200, { ok: true });
        }
        const v = normalizeEventInput(await readJson(req));
        if (v.error) return send(400, { error: v.error });
        const allowed = new Set((await chat.staffPeople()).map(p => p.key));
        const attendees = v.value.attendees.filter(k => allowed.has(k));
        const row = (await pool().query(
          `UPDATE hub.calendar_events SET title = $2, note = $3, starts_on = $4::date, ends_on = $5::date, start_time = $6::time, end_time = $7::time, attendees = $8::text[], updated_at = now()
            WHERE id = $1::uuid RETURNING *`,
          [ev.id, v.value.title, v.value.note, v.value.startsOn, v.value.endsOn, v.value.startTime, v.value.endTime, attendees])).rows[0];
        const names = await chat.namesFor(attendees);
        return send(200, { event: eventFromRow(row, { ...ctx, names }) });
      }

      return send(404, { error: '없는 주소예요.' });
    }

    // 할 일 만들기: 담당자마다 한 건. roomId가 있으면 그 방 사람 중에서만 고르고, 방에 카드를 올려요.
    async function createTasks(body) {
      const input = normalizeTaskInput(body);
      if (input.error) return send(400, { error: input.error });
      const assignees = normalizeAssignees(body?.assignees ?? body?.assigneeKeys ?? body?.assigneeKey);
      if (assignees.error) return send(400, { error: assignees.error });
      const people = await chat.staffPeople();
      const nameOf = new Map(people.map(p => [p.key, p.name]));
      let roomId = null; let sourceMessageId = null;
      if (body?.roomId) {
        roomId = String(body.roomId).toLowerCase();
        if (!UUID_RE.test(roomId)) return send(400, { error: '대화방을 다시 골라 주세요.' });
        if (!chat.enabled?.()) return send(400, { error: '사내 채팅이 꺼져 있어서 방에 올릴 수 없어요.' });
        const roomKeys = new Set(await chat.roomActiveKeys(roomId));
        if (!roomKeys.has(me)) return send(404, { error: '이 대화방에 들어 있지 않아요.' });
        const outside = assignees.value.filter(k => !roomKeys.has(k) || !nameOf.has(k));
        if (outside.length) return send(400, { error: '담당자는 이 방에 있는 사람 중에서 골라 주세요.' });
        if (body?.sourceMessageId !== undefined && body?.sourceMessageId !== null && body?.sourceMessageId !== '') {
          if (!/^\d+$/.test(String(body.sourceMessageId))) return send(400, { error: '메시지를 다시 골라 주세요.' });
          const src = (await pool().query('SELECT id, room_id, deleted_at FROM hub.chat_messages WHERE id = $1', [String(body.sourceMessageId)])).rows[0];
          if (!src || String(src.room_id) !== roomId || src.deleted_at) return send(400, { error: '할 일로 만들 메시지를 찾지 못했어요.' });
          sourceMessageId = String(src.id);
        }
      } else {
        const unknown = assignees.value.filter(k => !nameOf.has(k));
        if (unknown.length) return send(400, { error: '일정·할 일을 쓸 수 있는 직원 중에서 담당자를 골라 주세요.' });
      }
      const { title, note, dueOn, dueTime } = input.value;
      const created = await withTx(async q => {
        const out = [];
        for (const key of assignees.value) {
          const row = (await q.query(
            `INSERT INTO hub.tasks (title, note, assignee_key, assignee_name, created_by, created_by_name, room_id, source_message_id, due_on, due_time, reminded_on)
             VALUES ($1,$2,$3,$4,$5,$6,$7::uuid,$8,$9::date,$10::time,$11::date) RETURNING *`,
            [title, note, key, nameOf.get(key) || '', me, myName, roomId, sourceMessageId, dueOn, dueTime, remindedOnFor(dueOn)])).rows[0];
          await addEvent(q, row.id, 'created', me, myName, null, { title, assigneeKey: key, dueOn, dueTime, roomId });
          if (roomId) {
            const messageId = await chat.insertTaskCard(q, { roomId, senderKey: me, senderName: myName, taskId: row.id, body: taskCardBody(title) });
            row.message_id = messageId;
            await q.query('UPDATE hub.tasks SET message_id = $2 WHERE id = $1::uuid', [row.id, messageId]);
          }
          out.push(row);
        }
        // 원래 메시지의 '할 일로 등록할까요?' 카드가 모든 화면에서 사라지게 새로 그려요.
        if (sourceMessageId) await chat.refreshTaskCard(q, roomId, sourceMessageId);
        return out;
      });
      // 알림: 담당자(나 말고)는 '할 일을 맡겼어요', 방의 다른 사람은 보통 채팅 알림
      for (const row of created) {
        if (row.assignee_key !== me && !(roomId && chat.viewing(row.assignee_key, roomId))) {
          notify([row.assignee_key], assignPush({ creatorName: myName, title, dueOn, dueTime, roomId, taskId: String(row.id) }));
        }
      }
      if (roomId) chat.pushTaskCard({ roomId, senderKey: me, senderName: myName, body: taskCardBody(title), skipKeys: assignees.value }).catch(err => log.warn?.('[일정] 채팅 알림 실패:', err?.message || err));
      const roomKeys = roomId ? new Set(await chat.roomActiveKeys(roomId)) : null;
      const titles = roomId ? await chat.roomTitles([roomId], me) : new Map();
      return send(200, { tasks: created.map(r => taskFromRow(r, { ...ctx, roomKeys, roomName: roomId ? titles.get(roomId) || null : null })) });
    }

    async function updateTask(id, body) {
      const found = await loadTask(id, ctx);
      if (!found || found.row.deleted_at) return send(404, { error: '할 일을 찾지 못했어요.' });
      const row = found.row;
      // 완료·다시 열기
      if (body && typeof body.done === 'boolean' && Object.keys(body).filter(k => k !== 'done').length === 0) {
        if (!canCompleteTask(row, ctx)) return send(403, { error: '담당자, 맡긴 사람, 대표님만 완료할 수 있어요.' });
        const want = body.done ? 'done' : 'open';
        if (row.status === want) return send(200, { task: taskFromRow(row, { ...ctx, roomKeys: found.roomKeys }) });
        const after = await withTx(async q => {
          const r = (await q.query(
            body.done
              ? `UPDATE hub.tasks SET status = 'done', done_at = now(), done_by = $2, done_by_name = $3, updated_at = now() WHERE id = $1::uuid AND deleted_at IS NULL RETURNING *`
              : `UPDATE hub.tasks SET status = 'open', done_at = NULL, done_by = NULL, done_by_name = NULL, updated_at = now() WHERE id = $1::uuid AND deleted_at IS NULL RETURNING *`,
            body.done ? [id, me, myName] : [id])).rows[0];
          await addEvent(q, id, body.done ? 'done' : 'reopened', me, myName);
          if (r.room_id && r.message_id) await chat.refreshTaskCard(q, r.room_id, r.message_id);
          return r;
        });
        if (body.done && after.created_by !== me) notify([after.created_by], donePush({ doerName: myName, title: after.title, taskId: id }));
        return send(200, { task: taskFromRow(after, { ...ctx, roomKeys: found.roomKeys }) });
      }
      if (!canEditTask(row, ctx)) return send(403, { error: '맡긴 사람과 담당자만 바꿀 수 있어요.' });
      const input = normalizeTaskInput(body || {}, { partial: true });
      if (input.error) return send(400, { error: input.error });
      const next = { ...input.value };
      let newAssignee = null;
      if (body?.assigneeKey !== undefined) {
        const key = String(body.assigneeKey || '').toLowerCase();
        if (!isUserKey(key)) return send(400, { error: '담당자를 다시 골라 주세요.' });
        if (key !== row.assignee_key) {
          const people = await chat.staffPeople();
          const person = people.find(p => p.key === key);
          if (!person) return send(400, { error: '일정·할 일을 쓸 수 있는 직원 중에서 담당자를 골라 주세요.' });
          if (row.room_id && !(found.roomKeys || new Set()).has(key)) return send(400, { error: '채팅방에서 올린 할 일은 그 방에 있는 사람에게만 맡길 수 있어요.' });
          newAssignee = person;
          next.assigneeKey = key;
        }
      }
      const before = { title: row.title, note: row.note, dueOn: dayText(row.due_on), dueTime: row.due_time ? String(row.due_time).slice(0, 5) : null, assigneeKey: row.assignee_key };
      const change = taskChanges(before, next);
      if (!change) return send(200, { task: taskFromRow(row, { ...ctx, roomKeys: found.roomKeys }) });
      const dueChanged = next.dueOn !== undefined && (next.dueOn !== before.dueOn || next.dueTime !== before.dueTime);
      const after = await withTx(async q => {
        const sets = []; const params = [id];
        const put = (col, val, cast = '') => { params.push(val); sets.push(`${col} = $${params.length}${cast}`); };
        if (next.title !== undefined) put('title', next.title);
        if (next.note !== undefined) put('note', next.note);
        if (next.dueOn !== undefined) { put('due_on', next.dueOn, '::date'); put('due_time', next.dueTime, '::time'); }
        if (dueChanged) put('reminded_on', remindedOnFor(next.dueOn), '::date');
        if (newAssignee) { put('assignee_key', newAssignee.key); put('assignee_name', newAssignee.name); }
        const r = (await q.query(`UPDATE hub.tasks SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid AND deleted_at IS NULL RETURNING *`, params)).rows[0];
        if (next.title !== undefined && r.message_id) await q.query(`UPDATE hub.chat_messages SET body = $2 WHERE id = $1 AND kind = 'task'`, [r.message_id, taskCardBody(r.title)]);
        await addEvent(q, id, 'edited', me, myName, change.before, change.after);
        if (r.room_id && r.message_id) await chat.refreshTaskCard(q, r.room_id, r.message_id);
        return r;
      });
      if (newAssignee && newAssignee.key !== me && !(after.room_id && chat.viewing(newAssignee.key, String(after.room_id)))) {
        notify([newAssignee.key], assignPush({ creatorName: myName, title: after.title, dueOn: dayText(after.due_on), dueTime: after.due_time ? String(after.due_time).slice(0, 5) : null, roomId: after.room_id ? String(after.room_id) : null, taskId: id }));
      }
      return send(200, { task: taskFromRow(after, { ...ctx, roomKeys: found.roomKeys }) });
    }

    async function deleteTask(id) {
      const found = await loadTask(id, ctx);
      if (!found || found.row.deleted_at) return send(404, { error: '할 일을 찾지 못했어요.' });
      if (!canDeleteTask(found.row, ctx)) return send(403, { error: '할 일을 맡긴 사람과 대표님만 지울 수 있어요.' });
      await withTx(async q => {
        const r = (await q.query('UPDATE hub.tasks SET deleted_at = now(), deleted_by = $2, updated_at = now() WHERE id = $1::uuid AND deleted_at IS NULL RETURNING *', [id, me])).rows[0];
        if (!r) return;
        await addEvent(q, id, 'deleted', me, myName);
        if (r.room_id && r.message_id) await chat.refreshTaskCard(q, r.room_id, r.message_id);
      });
      return send(200, { ok: true });
    }
  }

  return { handle, start, stop, remind };
}
