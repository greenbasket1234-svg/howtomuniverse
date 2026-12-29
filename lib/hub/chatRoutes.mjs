/**
 * lib/hub/chatRoutes.mjs – 사내 직원 채팅 1차 API·실시간 연결·알림
 *
 * 설계: "유니버스 사내 채팅 설계안"(2026-12-26 승인). 규칙은 lib/hub/chat.mjs.
 *  - 켜기 스위치: CHAT_ENABLED(꺼져 있으면 /api/chat/* 은 { enabled:false } 또는 404)
 *  - 실시간: SSE(/api/chat/stream). 보낸 메시지는 DB에 먼저 저장하고 Postgres NOTIFY('hub_chat')로 알린 뒤,
 *    듣고 있는 서버가 그 방 사람들의 연결로 보냅니다. 연결은 10분마다 끊고 브라우저가 다시 붙습니다(그때 로그인 다시 확인).
 *  - 알림: 방을 보고 있지 않은 사람에게만 웹 푸시(지금 쓰는 알림 구독). 한 방은 1분에 한 번으로 묶습니다.
 *  - 정리(5분마다): 부서방 맞추기, 쓸 수 없게 된 사람(퇴사·사용 중지·광고주 계정·대표가 끈 계정) 방에서 빼기,
 *    메시지에 붙지 않은 파일(하루 지난 것) 지우기.
 * 주소: /api/chat/{me,notice-ack,people,unread,rooms,rooms/:id(/messages|/read|/mute|/members|/members/:key|/archive|/join|/files|/search),
 *        messages/:id, files/:id, stream, presence, admin/(access|groups|audit/rooms|audit/rooms/:id/messages)}
 */
import crypto from 'node:crypto';
import {
  ACCESS_MESSAGE, CHAT_GROUP_MAX_MEMBERS, CHAT_MAX_FILES_PER_MESSAGE, CHAT_PAGE_SIZE, CHAT_PUSH_WINDOW_MS,
  alertBody, canDeleteMessage, canEditMessage, chatAccess, chatEnabled, dmKeyOf, fileDownloadHeaders, isMuted, isUserKey, messageFromRow,
  muteUntilFrom, normalizeAuditReason, normalizeBody, normalizeChatFile, normalizeClientId, normalizeRoomName, normalizeUserKeys,
  pushMessageFor, roomTitle, searchPattern, userKeyOf,
  normalizeAlertLink, extractMentions, mentionsUser,
} from './chat.mjs';
import { writeAudit } from './audit.mjs';
import { taskCardFromRow } from './tasks.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTIFY_CHANNEL = 'hub_chat';
const STREAM_MAX_MS = 10 * 60 * 1000;
const STREAM_PING_MS = 25 * 1000;
const MAINTENANCE_MS = 5 * 60 * 1000;
/** 경영지원방: 대표님 포함 최대 인원, 처음 만들 때 자동으로 넣을 이분의 이름(대표님 요청 2026-12-26) */
const MGMT_MAX_MEMBERS = 2;
const MGMT_SEED_NAME = '조한나';
const ALERT_ROOM_NAME = '업무 알림방';
const ALERT_SENDER_NAME = '유니버스 알림';

/** 채팅을 쓸 수 있는 회사 직원(대표 제외). 광고주 일부만 맡은 계정은 대표가 켜 준 경우만. */
const ELIGIBLE_STAFF_SQL = `
  SELECT u.id::text AS key, u.name, u.email, u.title, p.department_id::text AS department_id, d.name AS department_name,
         (m.advertiser_ids IS NULL) AS full_scope, COALESCE(s.owner_enabled, false) AS owner_enabled
    FROM public.app_users u
    JOIN public.app_memberships m ON m.user_id = u.id
    LEFT JOIN hub.staff_profiles p ON p.user_id = u.id
    LEFT JOIN hub.departments d ON d.id = p.department_id AND d.archived_at IS NULL
    LEFT JOIN hub.chat_user_settings s ON s.user_key = u.id::text
   WHERE u.status = 'active' AND u.is_advertiser_account = false AND to_jsonb(u)->>'rentcar_partner_id' IS NULL
     AND COALESCE(p.employment_status, 'active') <> 'left'
     AND (m.advertiser_ids IS NULL OR COALESCE(s.owner_enabled, false))`;

/** 드라이브 연결 확인 실패를 대표가 할 일로 바꿔 말합니다. */
/** 메시지에 붙일 수 있는 표시. 늘릴 때는 hub.chat_reactions 의 kind CHECK 도 새 번호로 함께 늘려요. */
export const REACTION_KINDS = ['check', 'ok', 'best', 'heart'];
const emptyReactions = () => Object.fromEntries(REACTION_KINDS.map(k => [k, []]));

export function driveProblemText(check) {
  const st = Number(check?.status);
  const reason = String(check?.reason || '');
  if (st === 403 && /has not been used|disabled|not been enabled/i.test(reason)) return 'Google Cloud에서 Google Drive API가 꺼져 있어요. 켜 주세요.';
  if (st === 404 || st === 403) return '공유 드라이브를 열 수 없어요. 드라이브 주소가 맞는지, 서비스 계정이 콘텐츠 관리자로 들어가 있는지 확인해 주세요.';
  if (/GOOGLE_SERVICE_ACCOUNT_JSON|서비스 계정/.test(reason)) return '구글 서비스 계정이 서버에 설정되지 않았어요.';
  return `드라이브 연결 확인 실패: ${reason.slice(0, 120)}`;
}

export function createChatApi(deps) {
  const { sendJson, readJson, log = console, securityHeaders = {} } = deps;
  const pool = () => deps.pool;
  const isReady = () => Boolean(deps.isReady?.());
  const enabled = () => (deps.isEnabled ? deps.isEnabled() : chatEnabled());
  const ownerName = () => deps.ownerProfile?.()?.name || '대표';
  /** 첨부 보관함(구글 공유 드라이브). 없거나 꺼져 있으면 DB에 저장합니다. */
  const chatDrive = () => deps.drive || null;

  // ── 실시간 연결 ───────────────────────────────────────────────
  /** connId → { res, userKey, roomId, visible, timers } */
  const conns = new Map();
  /** userKey → Set(connId) */
  const byUser = new Map();
  let listener = null;
  let listenerReady = false;
  let listenerRetry = null;
  let maintenanceTimer = null;
  let alertRoomId = null;
  let lastMaintenance = 0;
  const pushState = new Map(); // `${userKey}|${roomId}` → { at, extra, timer, last }

  function writeEvent(conn, event, data) {
    try {
      conn.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      return true;
    } catch { return false; }
  }
  function closeConn(id) {
    const c = conns.get(id);
    if (!c) return;
    conns.delete(id);
    clearInterval(c.ping); clearTimeout(c.cap);
    const set = byUser.get(c.userKey);
    if (set) { set.delete(id); if (!set.size) byUser.delete(c.userKey); }
    try { c.res.end(); } catch { /* 이미 닫힘 */ }
  }
  function closeUser(userKey) {
    for (const id of [...(byUser.get(userKey) || [])]) {
      const c = conns.get(id);
      if (c) writeEvent(c, 'bye', { reason: 'access' });
      closeConn(id);
    }
  }
  function sendToKeys(keys, event, data) {
    for (const k of keys) {
      for (const id of byUser.get(k) || []) {
        const c = conns.get(id);
        if (c && !writeEvent(c, event, data)) closeConn(id);
      }
    }
  }
  /** 이 사람이 지금 이 방을 화면에 띄워 보고 있나(이 서버에 붙은 연결 기준) */
  function isViewing(userKey, roomId) {
    for (const id of byUser.get(userKey) || []) {
      const c = conns.get(id);
      if (c && c.visible && c.roomId === roomId) return true;
    }
    return false;
  }

  let listenerStarting = false;
  async function startListener() {
    if (listener || listenerStarting || !pool()) return;
    listenerStarting = true;
    try {
      // 듣기 연결은 풀(5개)을 차지하지 않게 따로 맺어요(deps.listenClient). 없으면 풀에서 하나 빌려요.
      const own = typeof deps.listenClient === 'function';
      const client = own ? await deps.listenClient() : await pool().connect();
      const releaseClient = () => { try { if (own) client.end().catch(() => {}); else client.release(true); } catch { /* 무시 */ } };
      client.__chatRelease = releaseClient;
      listener = client;
      client.on('notification', msg => {
        if (msg.channel !== NOTIFY_CHANNEL) return;
        let ev = null;
        try { ev = JSON.parse(msg.payload || '{}'); } catch { return; }
        dispatch(ev).catch(err => log.warn?.('[채팅] 실시간 전달 실패:', err?.message || err));
      });
      const onBroken = err => {
        log.warn?.('[채팅] 실시간 듣기 연결이 끊겼어요. 다시 붙어요:', err?.message || err || '');
        listenerReady = false;
        if (listener !== client) return; // 이미 정리한 연결
        listener = null;
        releaseClient();
        clearTimeout(listenerRetry);
        listenerRetry = setTimeout(() => { startListener(); }, 5000);
        listenerRetry.unref?.();
      };
      client.on('error', onBroken);
      client.on('end', () => onBroken(null));
      await client.query(`LISTEN ${NOTIFY_CHANNEL}`);
      listenerReady = true;
    } catch (err) {
      log.warn?.('[채팅] 실시간 듣기 시작 실패(20초 확인으로 대신해요):', err?.message || err);
      listener = null; listenerReady = false;
      clearTimeout(listenerRetry);
      listenerRetry = setTimeout(() => { startListener(); }, 15000);
      listenerRetry.unref?.();
    } finally {
      listenerStarting = false;
    }
  }

  /** 알리기: 듣기 연결이 있으면 NOTIFY(트랜잭션 안이면 커밋 때 나감), 없으면 이 서버 안에서 바로 */
  async function publish(q, ev) {
    if (listenerReady) {
      await q.query('SELECT pg_notify($1, $2)', [NOTIFY_CHANNEL, JSON.stringify(ev)]);
      return;
    }
    setTimeout(() => { dispatch(ev).catch(err => log.warn?.('[채팅] 실시간 전달 실패:', err?.message || err)); }, 300);
  }

  /** 이 방 사람(보낸 사람 빼고) 이름으로 글 속 @멘션 찾기. 1:1에는 @전체가 없어요. */
  async function mentionsFor(roomId, roomKind, senderKey, body, q = pool()) {
    if (!String(body || '').includes('@')) return [];
    const keys = (await activeMemberKeys(roomId, q)).filter(k => k !== senderKey);
    const names = await namesFor(keys, q);
    return extractMentions(body, keys.map(k => ({ key: k, name: names.get(k)?.name || '' })), { allowAll: roomKind !== 'dm' });
  }
  async function activeMemberKeys(roomId, q = pool()) {
    const r = await q.query('SELECT user_key FROM hub.chat_members WHERE room_id = $1::uuid AND left_at IS NULL', [roomId]);
    return r.rows.map(x => x.user_key);
  }

  // 지금 채팅을 쓸 수 있는 사람(15초 캐시). 실시간으로 보내기 전에 한 번 더 걸러서, 퇴사·사용 중지된 사람의 열린 연결로는 보내지 않아요.
  let eligibleCache = { at: 0, keys: null };
  async function eligibleKeySet(fresh = false) {
    if (!fresh && eligibleCache.keys && Date.now() - eligibleCache.at < 15_000) return eligibleCache.keys;
    const keys = new Set(['owner', ...(await eligibleStaff()).map(s => s.key)]);
    eligibleCache = { at: Date.now(), keys };
    return keys;
  }
  async function liveKeys(keys) {
    const ok = await eligibleKeySet();
    const out = [];
    for (const k of keys) { if (ok.has(k)) out.push(k); else closeUser(k); }
    return out;
  }

  async function dispatch(ev) {
    if (!ev || !UUID_RE.test(String(ev.roomId || ''))) return;
    if (!conns.size) return;
    if (ev.t === 'message' || ev.t === 'update') {
      const msg = await loadMessages(`m.id = $1`, [ev.id]);
      if (!msg.length) return;
      sendToKeys(await liveKeys(await activeMemberKeys(ev.roomId)), ev.t, { roomId: ev.roomId, message: msg[0] });
    } else if (ev.t === 'read') {
      sendToKeys(await liveKeys(await activeMemberKeys(ev.roomId)), 'read', { roomId: ev.roomId, userKey: ev.userKey, lastReadId: String(ev.lastReadId || '0') });
    } else if (ev.t === 'room') {
      const keys = new Set([...(await activeMemberKeys(ev.roomId)), ...(Array.isArray(ev.keys) ? ev.keys : [])]);
      sendToKeys(await liveKeys([...keys]), 'room', { roomId: ev.roomId });
    }
  }

  // ── 사람·이름 ─────────────────────────────────────────────────
  async function eligibleStaff(q = pool()) {
    return (await q.query(ELIGIBLE_STAFF_SQL)).rows;
  }
  async function namesFor(keys, q = pool()) {
    const map = new Map();
    const ids = [...new Set(keys)].filter(k => UUID_RE.test(k));
    if (keys.includes('owner')) map.set('owner', { name: ownerName(), title: '대표' });
    if (ids.length) {
      const r = await q.query('SELECT u.id::text AS key, u.name, u.title, u.status, COALESCE(p.employment_status, \'active\') AS employment_status FROM public.app_users u LEFT JOIN hub.staff_profiles p ON p.user_id = u.id WHERE u.id = ANY($1::uuid[])', [ids]);
      for (const row of r.rows) map.set(row.key, { name: row.name || '이름 없음', title: row.title || '', gone: row.status !== 'active' || row.employment_status === 'left' });
    }
    return map;
  }
  async function settingsFor(user, q = pool()) {
    const key = userKeyOf(user);
    const s = (await q.query('SELECT notice_acked_at, owner_enabled FROM hub.chat_user_settings WHERE user_key = $1', [key])).rows[0];
    let employmentStatus = 'active';
    if (UUID_RE.test(key)) {
      const p = (await q.query('SELECT employment_status FROM hub.staff_profiles WHERE user_id = $1::uuid', [key])).rows[0];
      employmentStatus = p?.employment_status || 'active';
    }
    return { noticeAckedAt: s?.notice_acked_at || null, ownerEnabled: Boolean(s?.owner_enabled), employmentStatus };
  }

  // ── 방·메시지 읽기 ─────────────────────────────────────────────
  async function loadMessages(where, params, { order = 'ASC', limit = 200 } = {}) {
    const r = await pool().query(
      `SELECT m.* FROM hub.chat_messages m WHERE ${where} ORDER BY m.id ${order === 'DESC' ? 'DESC' : 'ASC'} LIMIT ${Math.max(1, Math.min(500, limit))}`, params);
    const rows = order === 'DESC' ? r.rows.reverse() : r.rows;
    if (!rows.length) return [];
    const files = await pool().query('SELECT id, message_id, name, mime, size FROM hub.chat_files WHERE message_id = ANY($1::bigint[]) ORDER BY created_at', [rows.map(x => x.id)]);
    const byMsg = new Map();
    for (const f of files.rows) { const k = String(f.message_id); if (!byMsg.has(k)) byMsg.set(k, []); byMsg.get(k).push(f); }
    // 할 일 카드: 그 할 일의 지금 상태(완료·마감·담당자)를 붙여요.
    const taskIds = [...new Set(rows.filter(x => x.kind === 'task' && x.task_id).map(x => String(x.task_id)))];
    const tasks = new Map();
    if (taskIds.length) {
      const tr = await pool().query('SELECT * FROM hub.tasks WHERE id = ANY($1::uuid[])', [taskIds]);
      for (const t of tr.rows) tasks.set(String(t.id), taskCardFromRow(t));
    }
    // 체크·OK 표시와 답장한 원래 메시지(보낸 사람·앞부분)
    const ids = rows.map(x => x.id);
    const reacts = await pool().query('SELECT message_id, kind, user_key FROM hub.chat_reactions WHERE message_id = ANY($1::bigint[]) ORDER BY created_at', [ids]);
    const reactBy = new Map();
    for (const x of reacts.rows) {
      const k = String(x.message_id);
      if (!reactBy.has(k)) reactBy.set(k, emptyReactions());
      reactBy.get(k)[x.kind]?.push(x.user_key);
    }
    const replyIds = [...new Set(rows.filter(x => x.reply_to).map(x => String(x.reply_to)))];
    const replies = new Map();
    if (replyIds.length) {
      const rr = await pool().query('SELECT id, room_id, sender_name, body, kind, deleted_at, (SELECT count(*)::int FROM hub.chat_files f WHERE f.message_id = m.id) AS file_count FROM hub.chat_messages m WHERE id = ANY($1::bigint[])', [replyIds]);
      for (const x of rr.rows) replies.set(String(x.id), x);
    }
    // 이 메시지로 만든 할 일이 있나(지운 것도 포함: 다시 "등록할까요?"를 묻지 않게)
    const made = await pool().query('SELECT DISTINCT source_message_id FROM hub.tasks WHERE source_message_id = ANY($1::bigint[])', [ids]);
    const madeIds = new Set(made.rows.map(x => String(x.source_message_id)));
    return rows.map(row => {
      const msg = messageFromRow(row, byMsg.get(String(row.id)) || [], row.task_id ? tasks.get(String(row.task_id)) || null : null);
      const rc = reactBy.get(String(row.id)) || emptyReactions();
      msg.reactions = msg.deleted ? emptyReactions() : rc;
      const parent = row.reply_to ? replies.get(String(row.reply_to)) : null;
      msg.hasTask = madeIds.has(String(row.id));
      msg.replyTo = row.reply_to && !msg.deleted ? (parent && String(parent.room_id) === String(row.room_id)
        ? { id: String(parent.id), senderName: parent.sender_name || '', deleted: Boolean(parent.deleted_at),
            preview: parent.deleted_at ? '' : (String(parent.body || '').replace(/\s+/g, ' ').slice(0, 80) || (parent.file_count ? '파일' : '')) }
        : { id: String(row.reply_to), senderName: '', deleted: true, preview: '' }) : null;
      return msg;
    });
  }

  async function membership(roomId, userKey, q = pool()) {
    return (await q.query(
      `SELECT r.id::text AS id, r.kind, r.name, r.system_key, r.department_id::text AS department_id, r.archived_at, r.last_message_id, r.dm_key,
              m.role, m.left_at, m.last_read_id, m.muted_until
         FROM hub.chat_rooms r JOIN hub.chat_members m ON m.room_id = r.id AND m.user_key = $2
        WHERE r.id = $1::uuid`, [roomId, userKey])).rows[0] || null;
  }
  const isActiveMember = mem => Boolean(mem && !mem.left_at && !mem.archived_at);

  async function roomMembers(roomIds, q = pool()) {
    if (!roomIds.length) return new Map();
    const r = await q.query('SELECT room_id::text AS room_id, user_key, role, left_at, last_read_id FROM hub.chat_members WHERE room_id = ANY($1::uuid[]) ORDER BY joined_at', [roomIds]);
    const names = await namesFor(r.rows.map(x => x.user_key), q);
    const out = new Map();
    for (const row of r.rows) {
      if (!out.has(row.room_id)) out.set(row.room_id, []);
      const n = names.get(row.user_key) || { name: '알 수 없음', title: '' };
      out.get(row.room_id).push({ key: row.user_key, name: n.name, title: n.title || '', role: row.role, left: Boolean(row.left_at), gone: Boolean(n.gone), lastReadId: String(row.last_read_id || 0) });
    }
    return out;
  }

  async function listRooms(meKey) {
    const r = await pool().query(
      `SELECT r.id::text AS id, r.kind, r.name, r.system_key, r.department_id::text AS department_id, r.last_message_id, r.last_message_at, r.created_at,
              m.role, m.last_read_id, m.muted_until,
              (SELECT count(*)::int FROM hub.chat_messages x WHERE x.room_id = r.id AND x.id > m.last_read_id AND x.sender_key <> $1 AND x.deleted_at IS NULL AND x.kind <> 'system') AS unread,
              EXISTS (SELECT 1 FROM hub.chat_messages x WHERE x.room_id = r.id AND x.id > m.last_read_id AND x.sender_key <> $1 AND x.deleted_at IS NULL AND ($1 = ANY(x.mentions) OR 'all' = ANY(x.mentions))) AS mentioned,
              lm.body AS last_body, lm.sender_name AS last_sender, lm.kind AS last_kind, lm.deleted_at AS last_deleted
         FROM hub.chat_members m
         JOIN hub.chat_rooms r ON r.id = m.room_id
         LEFT JOIN hub.chat_messages lm ON lm.id = r.last_message_id
        WHERE m.user_key = $1 AND m.left_at IS NULL AND r.archived_at IS NULL
          AND (m.hidden_at IS NULL OR r.last_message_at > m.hidden_at)
        ORDER BY (r.system_key IS NOT NULL) DESC, CASE r.system_key WHEN 'all' THEN 0 WHEN 'mgmt' THEN 1 WHEN 'alerts' THEN 2 ELSE 3 END, COALESCE(r.last_message_at, r.created_at) DESC
        LIMIT 300`, [meKey]);
    const members = await roomMembers(r.rows.map(x => x.id));
    return r.rows.map(row => roomView(row, members.get(row.id) || [], meKey));
  }

  function roomView(row, members, meKey) {
    const other = row.kind === 'dm' ? members.find(m => m.key !== meKey) : null;
    let preview = '';
    if (row.last_deleted) preview = '삭제된 메시지';
    else if (row.last_kind === 'file') preview = row.last_body ? row.last_body : '파일';
    else preview = row.last_body || '';
    return {
      id: row.id,
      kind: row.kind,
      systemKey: row.system_key || null,
      title: roomTitle(row, members, meKey),
      name: row.name || '',
      departmentId: row.department_id || null,
      myRole: row.role,
      muted: isMuted(row.muted_until),
      mutedUntil: row.muted_until ? new Date(row.muted_until).toISOString() : null,
      unread: Number(row.unread || 0),
      mentioned: Boolean(row.mentioned),
      lastReadId: String(row.last_read_id || 0),
      lastMessageId: row.last_message_id ? String(row.last_message_id) : null,
      lastMessageAt: row.last_message_at ? new Date(row.last_message_at).toISOString() : null,
      lastPreview: String(preview).replace(/\s+/g, ' ').slice(0, 80),
      lastSender: row.last_kind === 'system' ? '' : (row.last_sender || ''),
      readOnly: row.kind === 'dm' ? Boolean(!other || other.left || other.gone) : false,
      members: members.filter(m => !m.left).map(m => ({ key: m.key, name: m.name, title: m.title, role: m.role, lastReadId: m.lastReadId })),
    };
  }

  async function roomForUser(roomId, meKey) {
    const r = await pool().query(
      `SELECT r.id::text AS id, r.kind, r.name, r.system_key, r.department_id::text AS department_id, r.last_message_id, r.last_message_at, r.created_at,
              m.role, m.last_read_id, m.muted_until,
              (SELECT count(*)::int FROM hub.chat_messages x WHERE x.room_id = r.id AND x.id > m.last_read_id AND x.sender_key <> $2 AND x.deleted_at IS NULL AND x.kind <> 'system') AS unread,
              EXISTS (SELECT 1 FROM hub.chat_messages x WHERE x.room_id = r.id AND x.id > m.last_read_id AND x.sender_key <> $2 AND x.deleted_at IS NULL AND ($2 = ANY(x.mentions) OR 'all' = ANY(x.mentions))) AS mentioned,
              lm.body AS last_body, lm.sender_name AS last_sender, lm.kind AS last_kind, lm.deleted_at AS last_deleted
         FROM hub.chat_members m JOIN hub.chat_rooms r ON r.id = m.room_id LEFT JOIN hub.chat_messages lm ON lm.id = r.last_message_id
        WHERE r.id = $1::uuid AND m.user_key = $2`, [roomId, meKey]);
    if (!r.rows[0]) return null;
    const members = await roomMembers([roomId]);
    return roomView(r.rows[0], members.get(roomId) || [], meKey);
  }

  async function unreadTotal(meKey) {
    const r = await pool().query(
      `SELECT COALESCE(sum((SELECT count(*) FROM hub.chat_messages x WHERE x.room_id = m.room_id AND x.id > m.last_read_id AND x.sender_key <> $1 AND x.deleted_at IS NULL AND x.kind <> 'system'
                AND (m.muted_until IS NULL OR m.muted_until <= now() OR $1 = ANY(x.mentions)))), 0)::int AS n
         FROM hub.chat_members m JOIN hub.chat_rooms r ON r.id = m.room_id
        WHERE m.user_key = $1 AND m.left_at IS NULL AND r.archived_at IS NULL`, [meKey]);
    return Number(r.rows[0]?.n || 0);
  }

  // ── 쓰기 도우미 ───────────────────────────────────────────────
  async function insertMessage(q, { roomId, senderKey, senderName, kind = 'text', body = '', clientId = null, mentions = [], replyTo = null }) {
    const ins = await q.query(
      `INSERT INTO hub.chat_messages (room_id, sender_key, sender_name, kind, body, client_id, mentions, reply_to) VALUES ($1::uuid,$2,$3,$4,$5,$6,$7::text[],$8)
       ON CONFLICT (room_id, sender_key, client_id) WHERE client_id IS NOT NULL DO NOTHING
       RETURNING id, created_at`, [roomId, senderKey, senderName, kind, body, clientId, mentions, replyTo]);
    if (!ins.rows[0]) return null; // 같은 clientId로 두 번 보냄(재전송) → 처음 것만
    await q.query('UPDATE hub.chat_rooms SET last_message_id = $2, last_message_at = $3, updated_at = now() WHERE id = $1::uuid', [roomId, ins.rows[0].id, ins.rows[0].created_at]);
    return ins.rows[0];
  }
  async function systemMessage(q, roomId, text) {
    const row = await insertMessage(q, { roomId, senderKey: 'system', senderName: '', kind: 'system', body: text.slice(0, 500) });
    if (row) await publish(q, { t: 'message', roomId, id: String(row.id) });
    return row;
  }
  async function addMembers(q, roomId, keys, role = 'member') {
    const added = [];
    for (const k of keys) {
      const r = await q.query(
        `INSERT INTO hub.chat_members (room_id, user_key, role) VALUES ($1::uuid,$2,$3)
         ON CONFLICT (room_id, user_key) DO UPDATE SET left_at = NULL, left_reason = NULL, joined_at = CASE WHEN hub.chat_members.left_at IS NULL THEN hub.chat_members.joined_at ELSE now() END,
           last_read_id = CASE WHEN hub.chat_members.left_at IS NULL THEN hub.chat_members.last_read_id ELSE COALESCE((SELECT last_message_id FROM hub.chat_rooms WHERE id = $1::uuid), 0) END
         WHERE hub.chat_members.left_at IS NOT NULL
         RETURNING user_key`, [roomId, k, role]);
      if (r.rows[0]) added.push(k);
    }
    // 새로 들어온 사람은 들어오기 전 메시지를 '안 읽음'으로 세지 않아요.
    if (added.length) await q.query(`UPDATE hub.chat_members m SET last_read_id = COALESCE(r.last_message_id, 0) FROM hub.chat_rooms r WHERE r.id = m.room_id AND m.room_id = $1::uuid AND m.user_key = ANY($2::text[]) AND m.last_read_id = 0`, [roomId, added]);
    return added;
  }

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

  // ── 알림(웹 푸시) ─────────────────────────────────────────────
  async function pushNewMessage({ room, senderKey, senderName, body, fileCount, skipKeys = [], mentions = [] }) {
    if (!deps.notifyUsers) return;
    const skip = new Set(skipKeys);
    const rows = (await pool().query('SELECT user_key, muted_until FROM hub.chat_members WHERE room_id = $1::uuid AND left_at IS NULL AND user_key <> $2', [room.id, senderKey])).rows;
    for (const row of rows) {
      if (skip.has(row.user_key) || isViewing(row.user_key, room.id)) continue;
      // 이름으로 불린 사람: 방 알림을 꺼 뒀어도, 1분 묶음 없이 바로 보내요. @전체는 알림을 끈 사람에게는 보내지 않아요.
      const direct = mentions.includes(row.user_key);
      if (direct || (mentionsUser(mentions, row.user_key) && !isMuted(row.muted_until))) {
        const base = pushMessageFor({ room, senderName, body, fileCount });
        deps.notifyUsers([row.user_key], { ...base, title: `${senderName || '직원'}님이 나를 불렀어요${room?.kind !== 'dm' && room?.name ? ` · ${room.name}` : ''}`.slice(0, 80) }).catch(() => {});
        continue;
      }
      if (isMuted(row.muted_until)) continue;
      const key = `${row.user_key}|${room.id}`;
      const st = pushState.get(key);
      const now = Date.now();
      if (st && now - st.at < CHAT_PUSH_WINDOW_MS) {
        st.extra += 1; st.last = { senderName, body, fileCount };
        if (!st.timer) {
          st.timer = setTimeout(() => {
            const s = pushState.get(key);
            if (!s) return;
            s.timer = null;
            if (s.extra > 0 && !isViewing(row.user_key, room.id)) {
              const extra = s.extra - 1;
              s.extra = 0; s.at = Date.now();
              deps.notifyUsers([row.user_key], pushMessageFor({ room, ...s.last, extra })).catch(() => {});
            }
          }, CHAT_PUSH_WINDOW_MS - (now - st.at));
          st.timer.unref?.();
        }
        continue;
      }
      pushState.set(key, { at: now, extra: 0, timer: null, last: null });
      deps.notifyUsers([row.user_key], pushMessageFor({ room, senderName, body, fileCount })).catch(() => {});
    }
  }

  // ── 정리 작업 ─────────────────────────────────────────────────
  async function syncDepartments(q = pool()) {
    const depts = (await q.query('SELECT id::text AS id, name, head_user_id::text AS head_user_id, archived_at FROM hub.departments')).rows;
    const staff = await eligibleStaff(q);
    const eligible = new Set(staff.map(s => s.key));
    for (const d of depts) {
      const room = (await q.query(`SELECT id::text AS id, name, archived_at FROM hub.chat_rooms WHERE kind = 'dept' AND department_id = $1::uuid`, [d.id])).rows[0];
      if (d.archived_at) {
        if (room && !room.archived_at) await q.query('UPDATE hub.chat_rooms SET archived_at = now(), updated_at = now() WHERE id = $1::uuid', [room.id]);
        continue;
      }
      const want = new Set(staff.filter(s => s.department_id === d.id).map(s => s.key));
      if (d.head_user_id && eligible.has(d.head_user_id)) want.add(d.head_user_id);
      let roomId = room?.id;
      const name = String(d.name || '부서').slice(0, 54);
      if (!roomId) {
        if (!want.size) continue; // 사람이 없는 부서는 방을 만들지 않아요
        roomId = (await q.query(`INSERT INTO hub.chat_rooms (kind, name, department_id, created_by) VALUES ('dept', $1, $2::uuid, 'system') ON CONFLICT DO NOTHING RETURNING id::text AS id`, [name, d.id])).rows[0]?.id;
        if (!roomId) continue;
      } else if (room.archived_at || room.name !== name) {
        await q.query('UPDATE hub.chat_rooms SET name = $2, archived_at = NULL, updated_at = now() WHERE id = $1::uuid', [roomId, name]);
      }
      const current = (await q.query('SELECT user_key, left_at FROM hub.chat_members WHERE room_id = $1::uuid', [roomId])).rows;
      const active = new Set(current.filter(m => !m.left_at).map(m => m.user_key));
      const toAdd = [...want].filter(k => !active.has(k));
      // 대표가 직접 들어온 경우(owner)는 부서 정보와 상관없이 그대로 둡니다.
      const toRemove = [...active].filter(k => k !== 'owner' && !want.has(k));
      if (toAdd.length) await addMembers(q, roomId, toAdd);
      if (toRemove.length) await q.query(`UPDATE hub.chat_members SET left_at = now(), left_reason = 'dept_changed' WHERE room_id = $1::uuid AND user_key = ANY($2::text[]) AND left_at IS NULL`, [roomId, toRemove]);
      if (toAdd.length || toRemove.length) await publish(q, { t: 'room', roomId, keys: toRemove });
    }
  }

  /**
   * 고정 방 맞추기(2026-12-26 대표님 요청).
   *  - 전체방: 대표님 + 채팅을 쓸 수 있는 직원 전원. 새 직원은 자동으로 들어오고, 쓸 수 없게 되면(퇴사 등) 빠져요.
   *  - 경영지원방: 대표님과, 이름이 정확히 '조한나'인 직원이 한 명뿐이면 그분을 넣어요(대표님 말고 아무도 들어온 적이 없을 때만). 그 뒤로는 대표님이 정해요(두 명까지).
   */
  async function syncFixedRooms(q = pool()) {
    const staff = await eligibleStaff(q);
    const ensure = async (key, name) => {
      let row = (await q.query('SELECT id::text AS id, archived_at FROM hub.chat_rooms WHERE system_key = $1', [key])).rows[0];
      let created = false;
      if (!row) {
        row = (await q.query(`INSERT INTO hub.chat_rooms (kind, name, system_key, created_by) VALUES ('group', $1, $2, 'system') ON CONFLICT DO NOTHING RETURNING id::text AS id, archived_at`, [name, key])).rows[0];
        if (!row) row = (await q.query('SELECT id::text AS id, archived_at FROM hub.chat_rooms WHERE system_key = $1', [key])).rows[0];
        else created = true;
      }
      if (row?.archived_at) await q.query('UPDATE hub.chat_rooms SET archived_at = NULL, updated_at = now() WHERE id = $1::uuid', [row.id]);
      return { id: row.id, created };
    };
    // 전체방
    const all = await ensure('all', '전체방');
    const want = new Set(['owner', ...staff.map(s => s.key)]);
    const current = (await q.query('SELECT user_key, role, left_at FROM hub.chat_members WHERE room_id = $1::uuid', [all.id])).rows;
    const active = new Set(current.filter(m => !m.left_at).map(m => m.user_key));
    const toAdd = [...want].filter(k => !active.has(k));
    const toRemove = [...active].filter(k => !want.has(k));
    if (toAdd.length) await addMembers(q, all.id, toAdd);
    if (toRemove.length) await q.query(`UPDATE hub.chat_members SET left_at = now(), left_reason = 'access_removed' WHERE room_id = $1::uuid AND user_key = ANY($2::text[]) AND left_at IS NULL`, [all.id, toRemove]);
    await q.query(`UPDATE hub.chat_members SET role = CASE WHEN user_key = 'owner' THEN 'admin' ELSE 'member' END WHERE room_id = $1::uuid AND role <> CASE WHEN user_key = 'owner' THEN 'admin' ELSE 'member' END`, [all.id]);
    if (toAdd.length || toRemove.length) await publish(q, { t: 'room', roomId: all.id, keys: [...toAdd, ...toRemove] });
    // 경영지원방
    const mgmt = await ensure('mgmt', '경영지원방');
    const added = await addMembers(q, mgmt.id, ['owner'], 'admin');
    // 대표님 말고 한 번도 사람이 들어온 적이 없을 때만 자동으로 넣어요(그 뒤로는 대표님이 정한 대로 둬요).
    const everOthers = (await q.query(`SELECT 1 FROM hub.chat_members WHERE room_id = $1::uuid AND user_key <> 'owner' LIMIT 1`, [mgmt.id])).rowCount;
    if (!everOthers) {
      const jo = staff.filter(s => String(s.name || '').replace(/\s+/g, '') === MGMT_SEED_NAME);
      if (jo.length === 1) added.push(...await addMembers(q, mgmt.id, [jo[0].key]));
      else if (mgmt.created) log.warn?.(`[채팅] 경영지원방: 이름이 '${MGMT_SEED_NAME}'인 직원을 ${jo.length}명 찾아서 자동으로 넣지 않았어요. 대표님이 방 설정에서 초대해 주세요.`);
    }
    if (added.length) await publish(q, { t: 'room', roomId: mgmt.id, keys: added });
    // 업무 알림방: 대표님 + 알림을 받는 역할(서버가 정함, 지금은 인사 담당)이 있고 사내 채팅을 쓸 수 있는 직원. 역할이 빠지면 자동으로 빠져요.
    const alerts = await ensure('alerts', ALERT_ROOM_NAME);
    const alertKeys = new Set(deps.alertRoomKeys ? (await deps.alertRoomKeys().catch(err => { log.warn?.('[채팅] 업무 알림방 사람 확인 실패:', err?.message || err); return null; })) || [] : []);
    const wantAlerts = new Set(['owner', ...staff.map(x => x.key).filter(k => alertKeys.has(k))]);
    const curAlerts = (await q.query('SELECT user_key, left_at FROM hub.chat_members WHERE room_id = $1::uuid', [alerts.id])).rows;
    const activeAlerts = new Set(curAlerts.filter(m => !m.left_at).map(m => m.user_key));
    const addAlerts = [...wantAlerts].filter(k => !activeAlerts.has(k));
    const dropAlerts = [...activeAlerts].filter(k => !wantAlerts.has(k));
    if (addAlerts.length) await addMembers(q, alerts.id, addAlerts);
    if (dropAlerts.length) await q.query(`UPDATE hub.chat_members SET left_at = now(), left_reason = 'access_removed' WHERE room_id = $1::uuid AND user_key = ANY($2::text[]) AND left_at IS NULL`, [alerts.id, dropAlerts]);
    await q.query(`UPDATE hub.chat_members SET role = CASE WHEN user_key = 'owner' THEN 'admin' ELSE 'member' END WHERE room_id = $1::uuid AND role <> CASE WHEN user_key = 'owner' THEN 'admin' ELSE 'member' END`, [alerts.id]);
    if (addAlerts.length || dropAlerts.length) await publish(q, { t: 'room', roomId: alerts.id, keys: [...addAlerts, ...dropAlerts] });
    alertRoomId = alerts.id;
    return { allId: all.id, mgmtId: mgmt.id, alertsId: alerts.id };
  }

  /** 쓸 수 없게 된 사람을 모든 방에서 빼고 실시간 연결도 끊어요. */
  async function removeIneligible(q = pool()) {
    const staff = await eligibleStaff(q);
    const eligible = new Set(staff.map(s => s.key));
    eligibleCache = { at: Date.now(), keys: new Set(['owner', ...eligible]) };
    for (const k of [...byUser.keys()]) if (!eligibleCache.keys.has(k)) closeUser(k);
    const active = (await q.query(`SELECT DISTINCT user_key FROM hub.chat_members WHERE left_at IS NULL AND user_key <> 'owner'`)).rows.map(r => r.user_key);
    const gone = active.filter(k => !eligible.has(k));
    if (!gone.length) return [];
    const rooms = (await q.query(`UPDATE hub.chat_members SET left_at = now(), left_reason = 'access_removed' WHERE left_at IS NULL AND user_key = ANY($1::text[]) RETURNING room_id::text AS room_id`, [gone])).rows;
    for (const roomId of new Set(rooms.map(r => r.room_id))) await publish(q, { t: 'room', roomId, keys: gone });
    for (const k of gone) closeUser(k);
    return gone;
  }

  async function maintenance() {
    if (!pool() || !isReady() || !enabled()) return;
    lastMaintenance = Date.now();
    try {
      await syncDepartments();
      await syncFixedRooms().catch(err => log.warn?.('[채팅] 고정 방 맞추기 실패:', err?.message || err));
      if (driveCheck && !driveCheck.ok && Date.now() - driveCheck.at > 10 * 60 * 1000) checkDrive();
      await removeIneligible();
      const gone = await pool().query(`DELETE FROM hub.chat_files WHERE message_id IS NULL AND created_at < now() - interval '1 day' RETURNING drive_file_id`);
      const drive = chatDrive();
      for (const r of gone.rows) if (r.drive_file_id && drive?.enabled) await drive.trash(r.drive_file_id).catch(err => log.warn?.('[채팅] 보내지 않은 첨부를 드라이브 휴지통에 넣지 못함:', err?.message || err));
      for (const [k, s] of pushState) if (Date.now() - s.at > 10 * 60 * 1000 && !s.timer) pushState.delete(k);
    } catch (err) {
      log.warn?.('[채팅] 정리 작업 실패:', err?.message || err);
    }
  }

  // ── 첨부 보관함 상태 ─────────────────────────────────────────
  let driveCheck = null; // { ok, name, reason, at }
  async function checkDrive() {
    const drive = chatDrive();
    if (!drive?.enabled) { driveCheck = null; return; }
    const r = await drive.check().catch(err => ({ ok: false, reason: err?.message || String(err) }));
    driveCheck = { ...r, at: Date.now() };
    if (r.ok) log.info?.(`[채팅] 첨부는 구글 공유 드라이브 '${r.name}'에 저장해요.`);
    else log.warn?.('[채팅] 구글 공유 드라이브에 연결하지 못해 첨부를 DB에 저장해요:', r.reason);
  }
  /** 대표 관리 화면에 보여 줄 첨부 보관 위치 */
  function storageStatus() {
    const drive = chatDrive();
    if (!drive?.enabled) return { mode: 'db' };
    if (driveCheck && !driveCheck.ok) return { mode: 'drive', problem: driveProblemText(driveCheck) };
    return { mode: 'drive', driveName: driveCheck?.name || '' };
  }

  function start() {
    if (maintenanceTimer) return;
    setTimeout(() => { checkDrive(); }, 5000).unref?.();
    const kick = () => {
      if (!pool() || !isReady() || !enabled()) return;
      startListener();
      maintenance();
    };
    setTimeout(kick, 3000).unref?.();
    maintenanceTimer = setInterval(kick, MAINTENANCE_MS);
    maintenanceTimer.unref?.();
  }
  function stop() {
    clearInterval(maintenanceTimer); maintenanceTimer = null;
    clearTimeout(listenerRetry);
    for (const id of [...conns.keys()]) closeConn(id);
    if (listener) { const l = listener; listener = null; listenerReady = false; l.__chatRelease?.(); }
  }

  // ── 요청 처리 ─────────────────────────────────────────────────
  async function handle(req, res, pathname, requester) {
    if (pathname !== '/api/chat' && !pathname.startsWith('/api/chat/')) return false;
    const send = (status, body) => { sendJson(res, status, body); return true; };
    if (!enabled()) {
      if (pathname === '/api/chat/me') return send(200, { enabled: false });
      return send(404, { error: '사내 채팅이 아직 켜져 있지 않아요.', code: 'CHAT_DISABLED' });
    }
    if (!pool()) return send(400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
    if (!requester) return send(401, { error: '로그인이 필요합니다.' });
    // 광고주·업체 계정은 DB를 보기 전에 막아요.
    const pre = chatAccess(requester, {});
    if (!pre.allowed && pre.reason !== 'scope') return pathname === '/api/chat/me' ? send(200, { enabled: true, allowed: false, reason: pre.reason }) : send(403, { error: ACCESS_MESSAGE[pre.reason] || '쓸 수 없어요.', code: 'CHAT_FORBIDDEN' });
    if (!isReady()) return send(503, { error: '허브가 아직 준비되지 않았어요(마이그레이션 확인 필요).' });
    const settings = await settingsFor(requester);
    const access = chatAccess(requester, settings);
    if (!access.allowed) return pathname === '/api/chat/me' ? send(200, { enabled: true, allowed: false, reason: access.reason }) : send(403, { error: ACCESS_MESSAGE[access.reason] || '쓸 수 없어요.', code: 'CHAT_FORBIDDEN' });
    const me = userKeyOf(requester);
    const myName = requester.isOwner ? ownerName() : String(requester.name || requester.email || '직원').slice(0, 100);
    const audit = ev => writeAudit(pool(), { actorKey: me, actorName: myName, ...ev }, log);
    const url = new URL(req.url, 'http://local');
    if (!listener && !listenerRetry) startListener();
    if (Date.now() - lastMaintenance > 60_000) maintenance();

    try {
      return await route();
    } catch (err) {
      log.error?.('[채팅] 요청 처리 실패:', err?.message || err);
      return send(500, { error: '사내 채팅 처리 중 오류가 났어요. 잠시 뒤 다시 해 주세요.' });
    }

    async function route() {
      const m = (re) => pathname.match(re);

      if (req.method === 'GET' && pathname === '/api/chat/me') {
        return send(200, { enabled: true, allowed: true, userKey: me, name: myName, isOwner: Boolean(access.isOwner), noticeAcked: Boolean(settings.noticeAckedAt), live: listenerReady });
      }
      if (req.method === 'POST' && pathname === '/api/chat/notice-ack') {
        await pool().query(`INSERT INTO hub.chat_user_settings (user_key, notice_acked_at) VALUES ($1, now()) ON CONFLICT (user_key) DO UPDATE SET notice_acked_at = COALESCE(hub.chat_user_settings.notice_acked_at, now()), updated_at = now()`, [me]);
        await audit({ action: 'chat_notice_acked', targetType: 'chat_user', targetId: me });
        return send(200, { ok: true });
      }
      if (req.method === 'GET' && pathname === '/api/chat/people') {
        const staff = await eligibleStaff();
        const people = [{ key: 'owner', name: ownerName(), title: '대표', department: '' }, ...staff.map(s => ({ key: s.key, name: s.name || s.email, title: s.title || '', department: s.department_name || '' }))]
          .filter(p => p.key !== me);
        return send(200, { items: people });
      }
      if (req.method === 'GET' && pathname === '/api/chat/unread') return send(200, { total: await unreadTotal(me) });

      if (req.method === 'GET' && pathname === '/api/chat/rooms') return send(200, { items: await listRooms(me), total: await unreadTotal(me), live: listenerReady });

      if (req.method === 'POST' && pathname === '/api/chat/rooms') {
        const body = await readJson(req);
        if (body?.kind === 'dm') {
          const other = String(body.userKey || '').toLowerCase();
          if (!isUserKey(other) || other === me) return send(400, { error: '대화할 사람을 다시 골라 주세요.' });
          const staff = await eligibleStaff();
          if (other !== 'owner' && !staff.some(s => s.key === other)) return send(404, { error: '사내 채팅을 쓸 수 있는 직원이 아니에요.' });
          const dmKey = dmKeyOf(me, other);
          const roomId = await withTx(async q => {
            let id = (await q.query('SELECT id::text AS id FROM hub.chat_rooms WHERE dm_key = $1', [dmKey])).rows[0]?.id;
            if (!id) {
              id = (await q.query(`INSERT INTO hub.chat_rooms (kind, dm_key, created_by) VALUES ('dm', $1, $2) ON CONFLICT (dm_key) WHERE dm_key IS NOT NULL DO NOTHING RETURNING id::text AS id`, [dmKey, me])).rows[0]?.id
                || (await q.query('SELECT id::text AS id FROM hub.chat_rooms WHERE dm_key = $1', [dmKey])).rows[0]?.id;
            }
            await q.query('UPDATE hub.chat_rooms SET archived_at = NULL WHERE id = $1::uuid AND archived_at IS NOT NULL', [id]);
            // 내가 숨겼던 1:1이면 다시 열면서 내 목록에 다시 보여요
            await q.query('UPDATE hub.chat_members SET hidden_at = NULL WHERE room_id = $1::uuid AND user_key = $2 AND hidden_at IS NOT NULL', [id, me]);
            const added = await addMembers(q, id, [me, other]);
            if (added.length) await publish(q, { t: 'room', roomId: id, keys: added });
            return id;
          });
          return send(200, { room: await roomForUser(roomId, me) });
        }
        if (body?.kind === 'group') {
          const name = normalizeRoomName(body.name);
          if (name.error) return send(400, { error: name.error });
          const keys = normalizeUserKeys(body.members, CHAT_GROUP_MAX_MEMBERS - 1);
          if (keys.error) return send(400, { error: keys.error });
          const staff = await eligibleStaff();
          const allowed = new Set(['owner', ...staff.map(s => s.key)]);
          const invite = keys.value.filter(k => k !== me && allowed.has(k));
          if (!invite.length) return send(400, { error: '함께 대화할 직원을 한 명 이상 골라 주세요.' });
          const roomId = await withTx(async q => {
            const id = (await q.query(`INSERT INTO hub.chat_rooms (kind, name, created_by) VALUES ('group', $1, $2) RETURNING id::text AS id`, [name.value, me])).rows[0].id;
            await addMembers(q, id, [me], 'admin');
            await addMembers(q, id, invite);
            const names = await namesFor(invite, q);
            await systemMessage(q, id, `${myName}님이 방을 만들고 ${invite.map(k => names.get(k)?.name || '직원').join(', ')}님을 초대했어요.`);
            await publish(q, { t: 'room', roomId: id, keys: [me, ...invite] });
            return id;
          });
          await audit({ action: 'chat_room_created', targetType: 'chat_room', targetId: roomId, after: { kind: 'group', name: name.value, members: [me, ...invite] } });
          return send(200, { room: await roomForUser(roomId, me) });
        }
        return send(400, { error: '방 종류를 다시 골라 주세요.' });
      }

      const roomMatch = m(/^\/api\/chat\/rooms\/([0-9a-f-]{36})(?:\/([a-z]+)(?:\/([A-Za-z0-9-]+))?)?$/i);
      if (roomMatch) {
        const roomId = roomMatch[1].toLowerCase();
        const sub = roomMatch[2] || '';
        const subKey = roomMatch[3] || '';
        // 대표가 그룹·부서방에 직접 들어가기(방 사람들에게 안내가 남아요)
        if (sub === 'join' && req.method === 'POST') {
          if (!access.isOwner) return send(403, { error: '대표님만 쓸 수 있어요.' });
          const room = (await pool().query('SELECT id::text AS id, kind, name, archived_at FROM hub.chat_rooms WHERE id = $1::uuid', [roomId])).rows[0];
          if (!room || room.kind === 'dm' || room.archived_at) return send(404, { error: '들어갈 수 있는 그룹·부서방이 아니에요.' });
          await withTx(async q => {
            const added = await addMembers(q, roomId, [me]);
            if (added.length) { await systemMessage(q, roomId, `${myName}님이 들어왔어요.`); await publish(q, { t: 'room', roomId, keys: [me] }); }
          });
          await audit({ action: 'chat_room_joined', targetType: 'chat_room', targetId: roomId });
          return send(200, { room: await roomForUser(roomId, me) });
        }
        const mem = await membership(roomId, me);
        if (!isActiveMember(mem)) return send(404, { error: '이 대화방에 들어 있지 않아요.' });
        const room = { id: roomId, kind: mem.kind, name: mem.name };
        // 고정 방(전체방·경영지원방)은 대표님만 관리해요. 전체방 사람은 서버가 자동으로 맞추고, 경영지원방은 대표님 포함 두 명까지예요.
        const fixed = mem.system_key || null;
        const canManage = fixed ? Boolean(access.isOwner) : (mem.kind === 'group' && (mem.role === 'admin' || access.isOwner));

        if (!sub && req.method === 'GET') return send(200, { room: await roomForUser(roomId, me) });

        if (!sub && req.method === 'PATCH') {
          if (!canManage) return send(403, { error: fixed ? '고정 방은 대표님만 이름을 바꿀 수 있어요.' : '방을 만든 사람만 이름을 바꿀 수 있어요.' });
          const body = await readJson(req);
          const name = normalizeRoomName(body?.name);
          if (name.error) return send(400, { error: name.error });
          await withTx(async q => {
            await q.query('UPDATE hub.chat_rooms SET name = $2, updated_at = now() WHERE id = $1::uuid', [roomId, name.value]);
            await systemMessage(q, roomId, `${myName}님이 방 이름을 '${name.value}'(으)로 바꿨어요.`);
            await publish(q, { t: 'room', roomId });
          });
          await audit({ action: 'chat_room_renamed', targetType: 'chat_room', targetId: roomId, before: { name: mem.name }, after: { name: name.value } });
          return send(200, { room: await roomForUser(roomId, me) });
        }

        if (sub === 'messages' && req.method === 'GET') {
          const before = url.searchParams.get('before');
          const after = url.searchParams.get('after');
          const around = url.searchParams.get('around');
          const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || CHAT_PAGE_SIZE));
          let items;
          if (after && /^\d+$/.test(after)) items = await loadMessages('m.room_id = $1::uuid AND m.id > $2', [roomId, after], { order: 'ASC', limit: 300 });
          else if (around && /^\d+$/.test(around)) {
            const older = await loadMessages('m.room_id = $1::uuid AND m.id < $2', [roomId, around], { order: 'DESC', limit: 25 });
            const newer = await loadMessages('m.room_id = $1::uuid AND m.id >= $2', [roomId, around], { order: 'ASC', limit: 26 });
            items = [...older, ...newer];
          } else if (before && /^\d+$/.test(before)) items = await loadMessages('m.room_id = $1::uuid AND m.id < $2', [roomId, before], { order: 'DESC', limit });
          else items = await loadMessages('m.room_id = $1::uuid', [roomId], { order: 'DESC', limit });
          return send(200, { items, hasMore: !after && items.length >= (around ? 25 : limit) });
        }

        if (sub === 'messages' && req.method === 'POST') {
          if (mem.kind === 'dm') {
            const other = (await pool().query(`SELECT user_key, left_at FROM hub.chat_members WHERE room_id = $1::uuid AND user_key <> $2`, [roomId, me])).rows[0];
            if (!other || other.left_at || !(await eligibleKeySet(true)).has(other.user_key)) return send(403, { error: '상대가 퇴사했거나 채팅을 쓸 수 없어서 보낼 수 없어요.' });
          }
          const body = await readJson(req);
          const fileIds = Array.isArray(body?.fileIds) ? [...new Set(body.fileIds.map(String))].filter(id => UUID_RE.test(id)) : [];
          if (fileIds.length > CHAT_MAX_FILES_PER_MESSAGE) return send(400, { error: `파일은 한 번에 ${CHAT_MAX_FILES_PER_MESSAGE}개까지 보낼 수 있어요.` });
          const text = normalizeBody(body?.body, { allowEmpty: fileIds.length > 0 });
          if (text.error) return send(400, { error: text.error });
          const clientId = normalizeClientId(body?.clientId);
          const mentions = await mentionsFor(roomId, mem.kind, me, text.value);
          // 답장: 같은 방의 메시지(안내 글 제외)에만 달 수 있어요
          let replyTo = null;
          if (body?.replyTo !== undefined && body?.replyTo !== null && body?.replyTo !== '') {
            if (!/^\d+$/.test(String(body.replyTo))) return send(400, { error: '답장할 메시지를 다시 골라 주세요.' });
            const parent = (await pool().query('SELECT id, room_id, kind FROM hub.chat_messages WHERE id = $1', [String(body.replyTo)])).rows[0];
            if (!parent || String(parent.room_id) !== roomId || parent.kind === 'system') return send(400, { error: '이 방의 메시지에만 답장할 수 있어요.' });
            replyTo = parent.id;
          }
          const result = await withTx(async q => {
            const row = await insertMessage(q, { roomId, senderKey: me, senderName: myName, kind: fileIds.length ? 'file' : 'text', body: text.value, clientId, mentions, replyTo });
            if (!row) {
              const existing = (await q.query('SELECT id FROM hub.chat_messages WHERE room_id = $1::uuid AND sender_key = $2 AND client_id = $3', [roomId, me, clientId])).rows[0];
              return { id: existing?.id, duplicate: true };
            }
            if (fileIds.length) {
              const att = await q.query(`UPDATE hub.chat_files SET message_id = $1 WHERE id = ANY($2::uuid[]) AND room_id = $3::uuid AND uploader_key = $4 AND message_id IS NULL RETURNING id`, [row.id, fileIds, roomId, me]);
              if (att.rowCount !== fileIds.length) throw Object.assign(new Error('files'), { userMessage: '올린 파일을 찾지 못했어요. 다시 올려 주세요.' });
            }
            await q.query('UPDATE hub.chat_members SET last_read_id = GREATEST(last_read_id, $3) WHERE room_id = $1::uuid AND user_key = $2', [roomId, me, row.id]);
            await publish(q, { t: 'message', roomId, id: String(row.id) });
            return { id: row.id, duplicate: false };
          }).catch(err => { if (err.userMessage) return { error: err.userMessage }; throw err; });
          if (result.error) return send(400, { error: result.error });
          const [message] = await loadMessages('m.id = $1', [result.id]);
          if (!result.duplicate) pushNewMessage({ room, senderKey: me, senderName: myName, body: text.value, fileCount: fileIds.length, mentions }).catch(err => log.warn?.('[채팅] 알림 실패:', err?.message || err));
          return send(200, { message });
        }

        if (sub === 'files' && req.method === 'POST') {
          const body = await readJson(req);
          const file = normalizeChatFile(body);
          if (file.error) return send(400, { error: file.error });
          // 구글 공유 드라이브가 설정돼 있으면 거기에, 아니거나 잠깐 안 되면 예전처럼 DB에 저장합니다.
          let driveFileId = null;
          const drive = chatDrive();
          if (drive?.enabled) {
            try {
              driveFileId = await drive.upload({ name: file.value.name, mime: file.value.mime, buffer: file.value.buffer, tag: crypto.randomBytes(3).toString('hex') });
              if (driveCheck && !driveCheck.ok) checkDrive();
            } catch (err) {
              log.warn?.('[채팅] 드라이브에 올리지 못해 DB에 저장:', err?.message || err);
            }
          }
          let row;
          try {
            row = (await pool().query(`INSERT INTO hub.chat_files (room_id, uploader_key, name, mime, size, data, drive_file_id) VALUES ($1::uuid,$2,$3,$4,$5,$6,$7) RETURNING id::text AS id`,
              [roomId, me, file.value.name, file.value.mime, file.value.buffer.length, driveFileId ? null : file.value.buffer, driveFileId])).rows[0];
          } catch (err) {
            if (driveFileId) drive.trash(driveFileId).catch(() => {});
            throw err;
          }
          return send(200, { file: { id: row.id, name: file.value.name, mime: file.value.mime, size: file.value.buffer.length } });
        }

        if (sub === 'read' && req.method === 'POST') {
          const body = await readJson(req);
          const lastId = /^\d+$/.test(String(body?.lastId || '')) ? String(body.lastId) : String(mem.last_message_id || 0);
          const r = await pool().query(
            `UPDATE hub.chat_members m SET last_read_id = LEAST(GREATEST(m.last_read_id, $3::bigint), COALESCE(r.last_message_id, 0))
               FROM hub.chat_rooms r WHERE r.id = m.room_id AND m.room_id = $1::uuid AND m.user_key = $2 RETURNING m.last_read_id`, [roomId, me, lastId]);
          const now = String(r.rows[0]?.last_read_id || 0);
          if (now !== String(mem.last_read_id || 0)) await publish(pool(), { t: 'read', roomId, userKey: me, lastReadId: now });
          return send(200, { lastReadId: now, total: await unreadTotal(me) });
        }

        if (sub === 'mute' && req.method === 'POST') {
          const body = await readJson(req);
          const until = muteUntilFrom(body?.until);
          if (until.error) return send(400, { error: until.error });
          await pool().query('UPDATE hub.chat_members SET muted_until = $3 WHERE room_id = $1::uuid AND user_key = $2', [roomId, me, until.value]);
          return send(200, { room: await roomForUser(roomId, me), total: await unreadTotal(me) });
        }

        if (sub === 'members' && req.method === 'POST' && !subKey) {
          if (fixed === 'all') return send(400, { error: '전체방은 직원이 자동으로 들어와요. 따로 초대할 수 없어요.' });
          if (fixed === 'alerts') return send(400, { error: '업무 알림방은 인사 담당 역할이 있는 직원이 자동으로 들어와요. 역할에서 바꿔 주세요.' });
          if (!canManage) return send(403, { error: fixed ? '고정 방은 대표님만 사람을 바꿀 수 있어요.' : '방을 만든 사람만 초대할 수 있어요.' });
          const body = await readJson(req);
          const keys = normalizeUserKeys(body?.userKeys);
          if (keys.error) return send(400, { error: keys.error });
          const staff = await eligibleStaff();
          const allowed = new Set(['owner', ...staff.map(s => s.key)]);
          const invite = keys.value.filter(k => allowed.has(k));
          const count = Number((await pool().query('SELECT count(*)::int AS n FROM hub.chat_members WHERE room_id = $1::uuid AND left_at IS NULL', [roomId])).rows[0]?.n || 0);
          if (count + invite.length > CHAT_GROUP_MAX_MEMBERS) return send(400, { error: `한 방에는 ${CHAT_GROUP_MAX_MEMBERS}명까지 들어갈 수 있어요.` });
          if (fixed === 'mgmt' && count + invite.length > MGMT_MAX_MEMBERS) return send(400, { error: '경영지원방은 대표님 포함 두 명만 들어갈 수 있어요. 먼저 한 명을 내보내 주세요.' });
          const added = await withTx(async q => {
            const a = await addMembers(q, roomId, invite);
            if (a.length) {
              const names = await namesFor(a, q);
              await systemMessage(q, roomId, `${myName}님이 ${a.map(k => names.get(k)?.name || '직원').join(', ')}님을 초대했어요.`);
              await publish(q, { t: 'room', roomId, keys: a });
            }
            return a;
          });
          if (added.length) await audit({ action: 'chat_members_added', targetType: 'chat_room', targetId: roomId, after: { added } });
          return send(200, { room: await roomForUser(roomId, me), added: added.length });
        }

        if (sub === 'members' && req.method === 'DELETE' && subKey) {
          const target = subKey.toLowerCase();
          if (!isUserKey(target)) return send(400, { error: '사람을 다시 골라 주세요.' });
          const self = target === me;
          if (mem.kind !== 'group') return send(400, { error: self ? '1:1·부서방은 나갈 수 없어요. 알림 끄기를 써 주세요.' : '그룹방에서만 내보낼 수 있어요.' });
          if (fixed === 'all') return send(400, { error: self ? '전체방은 나갈 수 없어요. 알림 끄기를 써 주세요.' : '전체방 사람은 자동으로 맞춰져요. 퇴사 처리하면 빠져요.' });
          if (fixed === 'mgmt' && (self || target === 'owner')) return send(400, { error: '경영지원방은 나갈 수 없어요. 알림 끄기를 써 주세요.' });
          if (fixed === 'alerts') return send(400, { error: self ? '업무 알림방은 나갈 수 없어요. 알림 끄기를 써 주세요.' : '업무 알림방 사람은 역할에 따라 자동으로 맞춰져요.' });
          if (!self && !canManage) return send(403, { error: fixed ? '고정 방은 대표님만 사람을 바꿀 수 있어요.' : '방을 만든 사람만 내보낼 수 있어요.' });
          const done = await withTx(async q => {
            const r = await q.query(`UPDATE hub.chat_members SET left_at = now(), left_reason = $3 WHERE room_id = $1::uuid AND user_key = $2 AND left_at IS NULL RETURNING user_key`, [roomId, target, self ? 'left' : 'removed']);
            if (!r.rowCount) return false;
            const names = await namesFor([target], q);
            await systemMessage(q, roomId, self ? `${myName}님이 나갔어요.` : `${myName}님이 ${names.get(target)?.name || '직원'}님을 내보냈어요.`);
            // 관리자가 모두 나가면 남은 사람 중 가장 먼저 들어온 사람이 관리자가 돼요.
            const admins = await q.query(`SELECT 1 FROM hub.chat_members WHERE room_id = $1::uuid AND left_at IS NULL AND role = 'admin' LIMIT 1`, [roomId]);
            if (!admins.rowCount) await q.query(`UPDATE hub.chat_members SET role = 'admin' WHERE (room_id, user_key) IN (SELECT room_id, user_key FROM hub.chat_members WHERE room_id = $1::uuid AND left_at IS NULL ORDER BY joined_at LIMIT 1)`, [roomId]);
            await publish(q, { t: 'room', roomId, keys: [target] });
            return true;
          });
          if (!done) return send(404, { error: '이 방에 없는 사람이에요.' });
          await audit({ action: self ? 'chat_room_left' : 'chat_member_removed', targetType: 'chat_room', targetId: roomId, after: { userKey: target } });
          return send(200, { ok: true });
        }

        // 내 목록에서 숨기기: 1:1과 그룹방만(고정 방·부서방 제외). 나한테만 숨겨지고, 새 메시지가 오면 다시 보여요.
        if (sub === 'hide' && req.method === 'POST') {
          if (fixed) return send(400, { error: '고정 방은 숨길 수 없어요. 알림 끄기를 써 주세요.' });
          if (mem.kind === 'dept') return send(400, { error: '부서방은 숨길 수 없어요. 알림 끄기를 써 주세요.' });
          await withTx(async q => {
            await q.query(`UPDATE hub.chat_members SET hidden_at = now(), last_read_id = GREATEST(last_read_id, COALESCE((SELECT last_message_id FROM hub.chat_rooms WHERE id = $1::uuid), 0))
                            WHERE room_id = $1::uuid AND user_key = $2`, [roomId, me]);
            await publish(q, { t: 'room', roomId, keys: [me] });
          });
          await audit({ action: 'chat_room_hidden', targetType: 'chat_room', targetId: roomId });
          return send(200, { ok: true, total: await unreadTotal(me) });
        }

        if (sub === 'archive' && req.method === 'POST') {
          if (fixed) return send(400, { error: '고정 방(전체방·경영지원방)은 닫을 수 없어요.' });
          if (!canManage) return send(403, { error: '방을 만든 사람만 방을 닫을 수 있어요.' });
          const keys = await activeMemberKeys(roomId);
          await withTx(async q => {
            await systemMessage(q, roomId, `${myName}님이 방을 닫았어요.`);
            await q.query('UPDATE hub.chat_rooms SET archived_at = now(), updated_at = now() WHERE id = $1::uuid', [roomId]);
            await publish(q, { t: 'room', roomId, keys });
          });
          await audit({ action: 'chat_room_archived', targetType: 'chat_room', targetId: roomId });
          return send(200, { ok: true });
        }

        if (sub === 'search' && req.method === 'GET') {
          const pat = searchPattern(url.searchParams.get('q'));
          if (pat.error) return send(400, { error: pat.error });
          const params = [roomId, pat.value];
          let where = `m.room_id = $1::uuid AND m.deleted_at IS NULL AND m.kind <> 'system' AND (m.body ILIKE $2 ESCAPE '\\' OR EXISTS (SELECT 1 FROM hub.chat_files f WHERE f.message_id = m.id AND f.name ILIKE $2 ESCAPE '\\'))`;
          const sender = String(url.searchParams.get('sender') || '').toLowerCase();
          if (isUserKey(sender)) { params.push(sender); where += ` AND m.sender_key = $${params.length}`; }
          const from = url.searchParams.get('from'); const to = url.searchParams.get('to');
          if (/^\d{4}-\d{2}-\d{2}$/.test(from || '')) { params.push(from); where += ` AND m.created_at >= ($${params.length}::date - interval '9 hours')`; }
          if (/^\d{4}-\d{2}-\d{2}$/.test(to || '')) { params.push(to); where += ` AND m.created_at < ($${params.length}::date + interval '15 hours')`; }
          const items = await loadMessages(where, params, { order: 'DESC', limit: 50 });
          return send(200, { items: items.reverse(), query: pat.text });
        }
        return send(404, { error: '없는 주소예요.' });
      }

      // 체크·OK·최고·하트 표시: 누르면 붙고 다시 누르면 빠져요. 휴대폰 알림은 보내지 않아요.
      const reactMatch = m(/^\/api\/chat\/messages\/(\d+)\/reactions$/);
      if (reactMatch && req.method === 'POST') {
        const body = await readJson(req);
        const kind = REACTION_KINDS.includes(body?.kind) ? body.kind : '';
        if (!kind) return send(400, { error: '표시를 다시 골라 주세요.' });
        const row = (await pool().query('SELECT id, room_id, kind, deleted_at FROM hub.chat_messages WHERE id = $1', [reactMatch[1]])).rows[0];
        if (!row) return send(404, { error: '메시지를 찾지 못했어요.' });
        const rmem = await membership(row.room_id, me);
        if (!isActiveMember(rmem)) return send(404, { error: '메시지를 찾지 못했어요.' });
        if (row.deleted_at || row.kind === 'system') return send(400, { error: '이 메시지에는 표시할 수 없어요.' });
        await withTx(async q => {
          const del = await q.query('DELETE FROM hub.chat_reactions WHERE message_id = $1 AND user_key = $2 AND kind = $3', [row.id, me, kind]);
          if (!del.rowCount) await q.query('INSERT INTO hub.chat_reactions (message_id, user_key, kind) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [row.id, me, kind]);
          await publish(q, { t: 'update', roomId: String(row.room_id), id: String(row.id) });
        });
        return send(200, { message: (await loadMessages('m.id = $1', [row.id]))[0] });
      }

      const msgMatch = m(/^\/api\/chat\/messages\/(\d+)$/);
      if (msgMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const row = (await pool().query('SELECT * FROM hub.chat_messages WHERE id = $1', [msgMatch[1]])).rows[0];
        if (!row) return send(404, { error: '메시지를 찾지 못했어요.' });
        const mem = await membership(row.room_id, me);
        if (!isActiveMember(mem)) return send(404, { error: '메시지를 찾지 못했어요.' });
        if (req.method === 'PATCH') {
          if (!canEditMessage(row, me)) return send(403, { error: '보낸 지 5분 안의 내 메시지만 고칠 수 있어요.' });
          const body = await readJson(req);
          const text = normalizeBody(body?.body, { allowEmpty: row.kind === 'file' });
          if (text.error) return send(400, { error: text.error });
          if (text.value === row.body) return send(200, { message: (await loadMessages('m.id = $1', [row.id]))[0] });
          await withTx(async q => {
            await q.query(`INSERT INTO hub.chat_message_revisions (message_id, room_id, action, old_body, changed_by) VALUES ($1,$2::uuid,'edit',$3,$4)`, [row.id, row.room_id, row.body, me]);
            const mentions = await mentionsFor(row.room_id, mem.kind, me, text.value, q);
            await q.query('UPDATE hub.chat_messages SET body = $2, edited_at = now(), mentions = $3::text[] WHERE id = $1', [row.id, text.value, mentions]);
            await publish(q, { t: 'update', roomId: String(row.room_id), id: String(row.id) });
          });
          return send(200, { message: (await loadMessages('m.id = $1', [row.id]))[0] });
        }
        if (!canDeleteMessage(row, me)) return send(403, { error: '내가 보낸 메시지만 지울 수 있어요.' });
        await withTx(async q => {
          await q.query(`INSERT INTO hub.chat_message_revisions (message_id, room_id, action, old_body, changed_by) VALUES ($1,$2::uuid,'delete',$3,$4)`, [row.id, row.room_id, row.body, me]);
          await q.query('UPDATE hub.chat_messages SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [row.id, me]);
          await publish(q, { t: 'update', roomId: String(row.room_id), id: String(row.id) });
        });
        return send(200, { message: (await loadMessages('m.id = $1', [row.id]))[0] });
      }

      const fileMatch = m(/^\/api\/chat\/files\/([0-9a-f-]{36})$/i);
      if (fileMatch && req.method === 'GET') {
        const f = (await pool().query('SELECT f.*, msg.deleted_at AS msg_deleted FROM hub.chat_files f LEFT JOIN hub.chat_messages msg ON msg.id = f.message_id WHERE f.id = $1::uuid', [fileMatch[1]])).rows[0];
        if (!f) return send(404, { error: '파일을 찾지 못했어요.' });
        const reasonText = url.searchParams.get('reason');
        let allowed = false;
        if (reasonText && access.isOwner) {
          const reason = normalizeAuditReason(reasonText);
          if (reason.error) return send(400, { error: reason.error });
          await audit({ action: 'chat_audit_file_downloaded', targetType: 'chat_file', targetId: String(f.id), meta: { reason: reason.value, roomId: String(f.room_id) } });
          allowed = true;
        } else {
          const mem = await membership(f.room_id, me);
          allowed = isActiveMember(mem) && (f.message_id ? !f.msg_deleted : f.uploader_key === me);
        }
        if (!allowed) return send(404, { error: '파일을 찾지 못했어요.' });
        let bytes = f.data;
        if (!bytes && f.drive_file_id) {
          const drive = chatDrive();
          if (!drive?.enabled) return send(503, { error: '파일 보관함(구글 드라이브) 연결이 꺼져 있어요. 잠시 뒤 다시 열어 주세요.' });
          try {
            bytes = await drive.download(f.drive_file_id);
          } catch (err) {
            log.warn?.('[채팅] 드라이브에서 파일을 가져오지 못함:', err?.message || err);
            return send(502, { error: '파일을 잠시 가져오지 못했어요. 잠시 뒤 다시 열어 주세요.' });
          }
        }
        if (!bytes) return send(404, { error: '파일을 찾지 못했어요.' });
        res.writeHead(200, { ...securityHeaders, ...fileDownloadHeaders(f, { inline: url.searchParams.get('inline') === '1' }), 'Content-Length': String(bytes.length) });
        res.end(bytes);
        return true;
      }

      if (req.method === 'GET' && pathname === '/api/chat/stream') {
        const connId = crypto.randomBytes(12).toString('base64url');
        res.writeHead(200, {
          ...securityHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders?.();
        req.socket?.setTimeout?.(0);
        req.socket?.setNoDelay?.(true);
        const conn = { res, userKey: me, roomId: null, visible: true, ping: null, cap: null };
        conns.set(connId, conn);
        if (!byUser.has(me)) byUser.set(me, new Set());
        byUser.get(me).add(connId);
        res.write('retry: 3000\n\n');
        writeEvent(conn, 'hello', { connId, live: listenerReady, total: await unreadTotal(me), maxMs: STREAM_MAX_MS });
        conn.ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { closeConn(connId); } }, STREAM_PING_MS);
        conn.ping.unref?.();
        conn.cap = setTimeout(() => { writeEvent(conn, 'bye', { reason: 'refresh' }); closeConn(connId); }, STREAM_MAX_MS);
        conn.cap.unref?.();
        req.on('close', () => closeConn(connId));
        return true;
      }

      if (req.method === 'POST' && pathname === '/api/chat/presence') {
        const body = await readJson(req);
        const c = conns.get(String(body?.connId || ''));
        if (!c || c.userKey !== me) return send(200, { ok: false });
        c.roomId = UUID_RE.test(String(body?.roomId || '')) ? String(body.roomId).toLowerCase() : null;
        c.visible = Boolean(body?.visible);
        return send(200, { ok: true });
      }

      // ── 대표 전용 ──
      if (pathname.startsWith('/api/chat/admin/')) {
        if (!access.isOwner) return send(403, { error: '대표님만 쓸 수 있어요.' });

        if (pathname === '/api/chat/admin/access' && req.method === 'GET') {
          const r = await pool().query(
            `SELECT u.id::text AS key, u.name, u.email, u.title, COALESCE(s.owner_enabled, false) AS owner_enabled
               FROM public.app_users u JOIN public.app_memberships m ON m.user_id = u.id
               LEFT JOIN hub.staff_profiles p ON p.user_id = u.id
               LEFT JOIN hub.chat_user_settings s ON s.user_key = u.id::text
              WHERE u.status = 'active' AND u.is_advertiser_account = false AND to_jsonb(u)->>'rentcar_partner_id' IS NULL
                AND COALESCE(p.employment_status, 'active') <> 'left' AND m.advertiser_ids IS NOT NULL
              ORDER BY u.name NULLS LAST, u.email`);
          return send(200, { items: r.rows.map(x => ({ key: x.key, name: x.name || x.email, title: x.title || '', enabled: x.owner_enabled })), storage: storageStatus() });
        }
        if (pathname === '/api/chat/admin/access' && req.method === 'POST') {
          const body = await readJson(req);
          const key = String(body?.userKey || '').toLowerCase();
          if (!UUID_RE.test(key)) return send(400, { error: '직원을 다시 골라 주세요.' });
          const on = Boolean(body?.enabled);
          await pool().query(`INSERT INTO hub.chat_user_settings (user_key, owner_enabled, enabled_by) VALUES ($1,$2,$3)
                              ON CONFLICT (user_key) DO UPDATE SET owner_enabled = $2, enabled_by = $3, updated_at = now()`, [key, on, me]);
          await audit({ action: on ? 'chat_access_enabled' : 'chat_access_disabled', targetType: 'chat_user', targetId: key });
          await removeIneligible();
          return send(200, { ok: true });
        }
        if (pathname === '/api/chat/admin/groups' && req.method === 'GET') {
          await syncDepartments().catch(err => log.warn?.('[채팅] 부서방 맞추기 실패:', err?.message || err));
          const r = await pool().query(
            `SELECT r.id::text AS id, r.kind, r.name, r.system_key, r.last_message_at,
                    (SELECT count(*)::int FROM hub.chat_members x WHERE x.room_id = r.id AND x.left_at IS NULL) AS member_count,
                    EXISTS (SELECT 1 FROM hub.chat_members x WHERE x.room_id = r.id AND x.user_key = 'owner' AND x.left_at IS NULL) AS joined
               FROM hub.chat_rooms r WHERE r.kind IN ('group','dept') AND r.archived_at IS NULL
              ORDER BY r.kind DESC, r.name`);
          return send(200, { items: r.rows.map(x => ({ id: x.id, kind: x.kind, name: x.name, systemKey: x.system_key || null, memberCount: x.member_count, joined: x.joined, lastMessageAt: x.last_message_at })) });
        }
        // 대표님이 방에 들어가지 않고 그룹방을 닫아요(대화는 그대로 보관, 감사 기록 남김). 고정 방·부서방·1:1은 안 돼요.
        const adminClose = m(/^\/api\/chat\/admin\/groups\/([0-9a-f-]{36})\/close$/i);
        if (adminClose && req.method === 'POST') {
          const roomId = adminClose[1].toLowerCase();
          const room = (await pool().query('SELECT id::text AS id, kind, name, system_key, archived_at FROM hub.chat_rooms WHERE id = $1::uuid', [roomId])).rows[0];
          if (!room || room.archived_at) return send(404, { error: '이미 닫혔거나 없는 방이에요.' });
          if (room.system_key) return send(400, { error: '고정 방(전체방·경영지원방·업무 알림방)은 닫을 수 없어요.' });
          if (room.kind !== 'group') return send(400, { error: '그룹방만 닫을 수 있어요. 부서방은 부서를 없애면 저절로 닫혀요.' });
          const keys = await activeMemberKeys(roomId);
          const closed = await withTx(async q => {
            const u = await q.query('UPDATE hub.chat_rooms SET archived_at = now(), updated_at = now() WHERE id = $1::uuid AND archived_at IS NULL', [roomId]);
            if (!u.rowCount) return false;
            await systemMessage(q, roomId, `${myName}님이 방을 닫았어요.`);
            await publish(q, { t: 'room', roomId, keys });
            return true;
          });
          if (!closed) return send(404, { error: '이미 닫혔거나 없는 방이에요.' });
          await audit({ action: 'chat_room_archived', targetType: 'chat_room', targetId: roomId, meta: { via: 'admin', name: room.name || '' } });
          return send(200, { ok: true });
        }
        if (pathname === '/api/chat/admin/audit/rooms' && req.method === 'GET') {
          const reason = normalizeAuditReason(url.searchParams.get('reason'));
          if (reason.error) return send(400, { error: reason.error });
          const r = await pool().query(
            `SELECT r.id::text AS id, r.kind, r.name, r.archived_at, r.last_message_at,
                    (SELECT count(*)::int FROM hub.chat_messages x WHERE x.room_id = r.id AND x.kind <> 'system') AS message_count
               FROM hub.chat_rooms r ORDER BY COALESCE(r.last_message_at, r.created_at) DESC LIMIT 500`);
          const members = await roomMembers(r.rows.map(x => x.id));
          await audit({ action: 'chat_audit_rooms_listed', targetType: 'chat', targetId: null, meta: { reason: reason.value } });
          return send(200, { items: r.rows.map(x => ({ id: x.id, kind: x.kind, name: x.name || '', archived: Boolean(x.archived_at), lastMessageAt: x.last_message_at, messageCount: x.message_count,
            members: (members.get(x.id) || []).map(mm => ({ key: mm.key, name: mm.name, left: mm.left })) })) });
        }
        const auditMsgs = m(/^\/api\/chat\/admin\/audit\/rooms\/([0-9a-f-]{36})\/messages$/i);
        if (auditMsgs && req.method === 'GET') {
          const reason = normalizeAuditReason(url.searchParams.get('reason'));
          if (reason.error) return send(400, { error: reason.error });
          const roomId = auditMsgs[1].toLowerCase();
          const before = url.searchParams.get('before');
          const params = [roomId];
          let where = 'm.room_id = $1::uuid';
          if (before && /^\d+$/.test(before)) { params.push(before); where += ` AND m.id < $2`; }
          const r = await pool().query(`SELECT m.* FROM hub.chat_messages m WHERE ${where} ORDER BY m.id DESC LIMIT 100`, params);
          const rows = r.rows.reverse();
          const ids = rows.map(x => x.id);
          const revs = ids.length ? (await pool().query('SELECT message_id, action, old_body, changed_by, changed_at FROM hub.chat_message_revisions WHERE message_id = ANY($1::bigint[]) ORDER BY id', [ids])).rows : [];
          const files = ids.length ? (await pool().query('SELECT id, message_id, name, mime, size FROM hub.chat_files WHERE message_id = ANY($1::bigint[])', [ids])).rows : [];
          await audit({ action: 'chat_audit_room_read', targetType: 'chat_room', targetId: roomId, meta: { reason: reason.value, before: before || null } });
          return send(200, {
            items: rows.map(row => ({
              id: String(row.id), senderKey: row.sender_key, senderName: row.sender_name || '', kind: row.kind, body: row.body,
              createdAt: row.created_at, editedAt: row.edited_at, deletedAt: row.deleted_at,
              files: files.filter(f => String(f.message_id) === String(row.id)).map(f => ({ id: String(f.id), name: f.name, mime: f.mime, size: Number(f.size) })),
              revisions: revs.filter(v => String(v.message_id) === String(row.id)).map(v => ({ action: v.action, oldBody: v.old_body, changedBy: v.changed_by, changedAt: v.changed_at })),
            })),
            hasMore: rows.length >= 100,
          });
        }
        return send(404, { error: '없는 주소예요.' });
      }

      return send(404, { error: '없는 주소예요.' });
    }
  }

  // ── 사이트 알림(업무 알림방·1:1) ───────────────────────────────
  /** 알림 한 건을 방에 남기고 실시간으로 보내요. 휴대폰 알림은 이미 따로 받은 사람(skipPushKeys)을 빼고 보내요. */
  async function insertAlert(roomId, { senderKey, senderName, title, lines, link, skipPushKeys = [] }) {
    const body = alertBody(title, lines);
    if (!body) return null;
    const href = normalizeAlertLink(link);
    const row = await withTx(async q => {
      const ins = await q.query(
        `INSERT INTO hub.chat_messages (room_id, sender_key, sender_name, kind, body, link) VALUES ($1::uuid,$2,$3,'alert',$4,$5) RETURNING id, created_at`,
        [roomId, senderKey, senderName, body, href]);
      await q.query('UPDATE hub.chat_rooms SET last_message_id = $2, last_message_at = $3, updated_at = now() WHERE id = $1::uuid', [roomId, ins.rows[0].id, ins.rows[0].created_at]);
      await publish(q, { t: 'message', roomId, id: String(ins.rows[0].id) });
      return ins.rows[0];
    });
    if (deps.notifyUsers) {
      const skip = new Set([senderKey, ...skipPushKeys]);
      const rows = (await pool().query('SELECT user_key, muted_until FROM hub.chat_members WHERE room_id = $1::uuid AND left_at IS NULL', [roomId])).rows;
      const keys = rows.filter(r => !skip.has(r.user_key) && !isMuted(r.muted_until) && !isViewing(r.user_key, roomId)).map(r => r.user_key);
      if (keys.length) deps.notifyUsers(keys, { title: String(title || ALERT_SENDER_NAME).slice(0, 80), body: lines.filter(Boolean).join(' · ').slice(0, 120), url: href || '/work/chat' }).catch(() => {});
    }
    return { id: String(row.id), roomId };
  }
  /** 업무 알림방에 알림 보내기. 채팅이 꺼져 있거나 준비 전이면 아무것도 안 해요. 실패해도 원래 일은 막지 않아요. */
  async function postAlert({ title, lines = [], link = null, skipPushKeys = [], room = 'alerts' }) {
    if (!enabled() || !isReady() || !pool()) return { skipped: true };
    try {
      // room: 'alerts'(업무 알림방, 기본) 또는 'mgmt'(경영지원방). 다른 값은 받지 않아요.
      let roomId = null;
      if (room === 'mgmt') {
        roomId = (await pool().query(`SELECT id::text AS id FROM hub.chat_rooms WHERE system_key = 'mgmt' AND archived_at IS NULL`)).rows[0]?.id || null;
        if (!roomId) { await syncFixedRooms(); roomId = (await pool().query(`SELECT id::text AS id FROM hub.chat_rooms WHERE system_key = 'mgmt'`)).rows[0]?.id || null; }
      } else {
        if (!alertRoomId) await syncFixedRooms();
        roomId = alertRoomId;
      }
      if (!roomId) return { skipped: true };
      return await insertAlert(roomId, { senderKey: 'system', senderName: ALERT_SENDER_NAME, title, lines, link, skipPushKeys });
    } catch (err) {
      log.warn?.('[채팅] 업무 알림 보내기 실패:', err?.message || err);
      return { error: true };
    }
  }
  /** 처리한 사람 → 신청한 사람 1:1에 결과 알림(신청한 사람만 봐요). 둘 다 사내 채팅을 쓸 수 있어야 보내요. */
  async function postDirectAlert({ fromKey, toKey, title, lines = [], link = null, skipPushKeys = [] }) {
    if (!enabled() || !isReady() || !pool()) return { skipped: true };
    const from = String(fromKey || '').toLowerCase(); const to = String(toKey || '').toLowerCase();
    if (!isUserKey(from) || !isUserKey(to) || from === to) return { skipped: true };
    try {
      const live = await eligibleKeySet();
      if (!live.has(from) || !live.has(to)) return { skipped: true };
      const dmKey = dmKeyOf(from, to);
      const roomId = await withTx(async q => {
        let id = (await q.query('SELECT id::text AS id FROM hub.chat_rooms WHERE dm_key = $1', [dmKey])).rows[0]?.id;
        if (!id) {
          id = (await q.query(`INSERT INTO hub.chat_rooms (kind, dm_key, created_by) VALUES ('dm', $1, $2) ON CONFLICT (dm_key) WHERE dm_key IS NOT NULL DO NOTHING RETURNING id::text AS id`, [dmKey, from])).rows[0]?.id
            || (await q.query('SELECT id::text AS id FROM hub.chat_rooms WHERE dm_key = $1', [dmKey])).rows[0]?.id;
        }
        await q.query('UPDATE hub.chat_rooms SET archived_at = NULL WHERE id = $1::uuid AND archived_at IS NOT NULL', [id]);
        const added = await addMembers(q, id, [from, to]);
        if (added.length) await publish(q, { t: 'room', roomId: id, keys: added });
        return id;
      });
      const names = await namesFor([from]);
      return await insertAlert(roomId, { senderKey: from, senderName: names.get(from)?.name || (from === 'owner' ? ownerName() : '직원'), title, lines, link, skipPushKeys });
    } catch (err) {
      log.warn?.('[채팅] 1:1 결과 알림 실패:', err?.message || err);
      return { error: true };
    }
  }

  // ── 일정·할 일(lib/hub/taskRoutes.mjs)이 쓰는 도우미 ─────────────────
  /** 이 사람이 사내 채팅 기준 회사 직원인가(채팅이 꺼져 있어도 같은 기준). 반환: { allowed, isOwner, reason, me, myName } */
  async function staffAccess(requester) {
    const pre = chatAccess(requester, {});
    if (!pre.allowed && pre.reason !== 'scope') return { allowed: false, reason: pre.reason };
    const settings = await settingsFor(requester);
    const access = chatAccess(requester, settings);
    if (!access.allowed) return { allowed: false, reason: access.reason };
    return { allowed: true, isOwner: Boolean(access.isOwner), me: userKeyOf(requester), myName: requester.isOwner ? ownerName() : String(requester.name || requester.email || '직원').slice(0, 100) };
  }
  /** 직원 목록(대표 포함): [{ key, name, title, department }] */
  async function staffPeople() {
    const staff = await eligibleStaff();
    return [{ key: 'owner', name: ownerName(), title: '대표', department: '' }, ...staff.map(x => ({ key: x.key, name: x.name || x.email, title: x.title || '', department: x.department_name || '' }))];
  }
  /** 방에 지금 들어 있는 사람 키(나간 방·닫힌 방은 빈 목록) */
  async function roomActiveKeys(roomId, q = pool()) {
    const r = await q.query(`SELECT m.user_key FROM hub.chat_members m JOIN hub.chat_rooms r ON r.id = m.room_id WHERE m.room_id = $1::uuid AND m.left_at IS NULL AND r.archived_at IS NULL`, [roomId]);
    return r.rows.map(x => x.user_key);
  }
  /** 여러 방의 지금 들어 있는 사람: Map(roomId → Set) */
  async function roomsActiveKeys(roomIds, q = pool()) {
    const out = new Map();
    const ids = [...new Set(roomIds.filter(id => UUID_RE.test(String(id || ''))))];
    if (!ids.length) return out;
    const r = await q.query(`SELECT m.room_id::text AS room_id, m.user_key FROM hub.chat_members m JOIN hub.chat_rooms r ON r.id = m.room_id WHERE m.room_id = ANY($1::uuid[]) AND m.left_at IS NULL AND r.archived_at IS NULL`, [ids]);
    for (const row of r.rows) { if (!out.has(row.room_id)) out.set(row.room_id, new Set()); out.get(row.room_id).add(row.user_key); }
    return out;
  }
  /** 방 이름(1:1은 상대 이름) */
  async function roomTitles(roomIds, meKey) {
    const ids = [...new Set(roomIds.filter(id => UUID_RE.test(String(id || ''))))];
    const out = new Map();
    if (!ids.length) return out;
    const rooms = (await pool().query('SELECT id::text AS id, kind, name FROM hub.chat_rooms WHERE id = ANY($1::uuid[])', [ids])).rows;
    const members = await roomMembers(ids);
    for (const r of rooms) out.set(r.id, roomTitle(r, members.get(r.id) || [], meKey));
    return out;
  }
  /** 방에 할 일 카드를 올려요(트랜잭션 q 안). 실시간 전달은 커밋 때 나가요. */
  async function insertTaskCard(q, { roomId, senderKey, senderName, taskId, body }) {
    const ins = await q.query(
      `INSERT INTO hub.chat_messages (room_id, sender_key, sender_name, kind, body, task_id) VALUES ($1::uuid,$2,$3,'task',$4,$5::uuid) RETURNING id, created_at`,
      [roomId, senderKey, senderName, String(body || '').slice(0, 4000), taskId]);
    await q.query('UPDATE hub.chat_rooms SET last_message_id = $2, last_message_at = $3, updated_at = now() WHERE id = $1::uuid', [roomId, ins.rows[0].id, ins.rows[0].created_at]);
    await q.query('UPDATE hub.chat_members SET last_read_id = GREATEST(last_read_id, $3) WHERE room_id = $1::uuid AND user_key = $2', [roomId, senderKey, ins.rows[0].id]);
    await publish(q, { t: 'message', roomId, id: String(ins.rows[0].id) });
    return String(ins.rows[0].id);
  }
  /** 할 일이 바뀌면 그 카드를 방 사람들 화면에서 새로 그려요. */
  async function refreshTaskCard(q, roomId, messageId) {
    if (!roomId || !messageId) return;
    await publish(q, { t: 'update', roomId: String(roomId), id: String(messageId) });
  }
  /** 할 일 카드를 올린 뒤 방 사람들에게 보통 채팅 알림(담당자처럼 따로 받은 사람은 빼고) */
  async function pushTaskCard({ roomId, senderKey, senderName, body, skipKeys = [] }) {
    const room = (await pool().query('SELECT id::text AS id, kind, name FROM hub.chat_rooms WHERE id = $1::uuid', [roomId])).rows[0];
    if (!room) return;
    await pushNewMessage({ room, senderKey, senderName, body, fileCount: 0, skipKeys });
  }
  /** 이 사람이 지금 그 방을 보고 있나(알림 생략용) */
  const viewing = (userKey, roomId) => isViewing(userKey, roomId);

  return {
    handle, start, stop, maintenance, syncDepartments, syncFixedRooms, removeIneligible, dispatch, postAlert, postDirectAlert,
    staffAccess, staffPeople, roomActiveKeys, roomsActiveKeys, roomTitles, insertTaskCard, refreshTaskCard, pushTaskCard, viewing, withTx, namesFor,
    enabled, _state: { conns, byUser, pushState, isViewing },
  };
}
