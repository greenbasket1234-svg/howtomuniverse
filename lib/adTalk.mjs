/**
 * 광고 소통방 (2027-01-02, 예전 '광고 캘린더'를 넓힌 것)
 * ------------------------------------------------------------------
 * 광고주와 담당 매니저가 소재 제작·컨펌·제안·예산 조정을 요청하고, 요청마다 글을 주고받는 곳입니다.
 * - 광고주 계정은 자기 광고주 것만, 직원은 담당하는 광고주 것만 봅니다(canAccessAdvertiser).
 * - 상태·내용을 바꾸거나 휴지통에 넣고 되살리면 대화에도 한 줄 남습니다.
 * - 지우면 먼저 휴지통으로 갑니다. 완전히 지우기는 직원만 휴지통에서 할 수 있습니다.
 * - 예산 조정은 요청만 남깁니다. 실제 광고 예산은 바꾸지 않아요.
 * server.mjs가 DB·알림·권한 함수를 넘겨줍니다(createAdTalkApi).
 */
import { normalizeAttachments } from './hr.mjs';

export const AD_TALK_PATH = '/operations-calendar/talk';
export const TALK_KIND_LABEL = { creative: '소재 제작', confirm: '컨펌', proposal: '제안', budget: '예산 조정', etc: '기타 문의' };
export const TALK_STATUS_LABEL = { requested: '요청됨', in_progress: '진행 중', review: '광고주 확인', done: '완료', on_hold: '보류', cancelled: '취소' };
export const TALK_PLATFORMS = ['meta', 'naver', 'google', 'karrot', 'kakao', 'tiktok', 'youtube', 'instagram', 'blog'];
export const TALK_TITLE_MAX = 120;
export const TALK_BODY_MAX = 4000;
export const TALK_LIST_LIMIT = 500;

export const AD_TALK_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS ad_talk_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  platform TEXT,
  due_on DATE,
  budget_type TEXT,
  budget_amount BIGINT,
  status TEXT NOT NULL DEFAULT 'requested',
  from_advertiser BOOLEAN NOT NULL,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  last_from_advertiser BOOLEAN NOT NULL,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ad_talk_requests_adv ON ad_talk_requests(tenant_id, advertiser_id, last_message_at DESC);
CREATE TABLE IF NOT EXISTS ad_talk_messages (
  id BIGSERIAL PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES ad_talk_requests(id) ON DELETE CASCADE,
  from_advertiser BOOLEAN NOT NULL,
  author_key TEXT NOT NULL,
  author_name TEXT,
  body TEXT NOT NULL DEFAULT '',
  status_to TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ad_talk_messages_request ON ad_talk_messages(request_id, id);
CREATE TABLE IF NOT EXISTS ad_talk_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id BIGINT NOT NULL REFERENCES ad_talk_messages(id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES ad_talk_requests(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ad_talk_files_request ON ad_talk_files(request_id);
CREATE TABLE IF NOT EXISTS ad_talk_reads (
  request_id UUID NOT NULL REFERENCES ad_talk_requests(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, user_key)
);
ALTER TABLE ad_talk_requests ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE ad_talk_requests ADD COLUMN IF NOT EXISTS deleted_by_name TEXT;
ALTER TABLE ad_talk_requests ADD COLUMN IF NOT EXISTS deleted_from_advertiser BOOLEAN;
ALTER TABLE ad_talk_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
`;

const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const multiLine = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function validDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** 새 요청 입력 검사. { error } 또는 { value } */
export function parseTalkCreate(body) {
  const b = body || {};
  const advertiserId = oneLine(b.advertiserId, 60);
  if (!advertiserId) return { error: '광고주를 골라 주세요.' };
  const kind = String(b.kind || '');
  if (!has(TALK_KIND_LABEL, kind)) return { error: '무엇을 요청할지 골라 주세요.' };
  const title = oneLine(b.title, TALK_TITLE_MAX);
  if (!title) return { error: '제목을 입력해 주세요.' };
  const dueOn = oneLine(b.dueOn, 10);
  if (dueOn && !validDay(dueOn)) return { error: '희망 날짜를 다시 확인해 주세요.' };
  const platform = TALK_PLATFORMS.includes(b.platform) ? b.platform : null;
  let budgetType = null;
  let budgetAmount = null;
  if (kind === 'budget') {
    budgetType = b.budgetType === 'monthly' ? 'monthly' : 'daily';
    const n = Number(String(b.budgetAmount ?? '').replace(/[,\s원]/g, ''));
    if (!Number.isFinite(n) || n <= 0 || n > 100_000_000_000) return { error: '바꾸고 싶은 예산을 숫자로 입력해 주세요.' };
    budgetAmount = Math.round(n);
  }
  return { value: { advertiserId, kind, title, platform, dueOn: dueOn || null, budgetType, budgetAmount, body: multiLine(b.body, TALK_BODY_MAX) } };
}

/** 직원이 만들면 광고주가 확인할 차례, 광고주가 만들면 직원이 받을 차례 */
export const initialStatus = isAdvertiser => (isAdvertiser ? 'requested' : 'review');

/**
 * 상태 바꾸기 검사. 광고주는 확인 차례일 때 승인(done)·수정 요청(in_progress), 아직 시작 전인 자기 쪽 요청 취소만 할 수 있습니다.
 * 직원은 '요청됨'으로 되돌리는 것만 빼고 모두 바꿀 수 있습니다.
 */
export function checkStatusChange({ isAdvertiser, current, next, fromAdvertiser, note }) {
  if (!has(TALK_STATUS_LABEL, next) || next === 'requested') return { error: '바꿀 상태가 올바르지 않아요.' };
  if (next === current) return { error: '이미 처리된 요청이에요. 화면을 새로 고쳐 주세요.', conflict: true };
  if (!isAdvertiser) return { ok: true };
  if (next === 'cancelled') {
    return fromAdvertiser && current === 'requested' ? { ok: true } : { error: '이미 시작한 요청은 취소할 수 없어요. 글로 알려 주세요.', conflict: true };
  }
  if (current !== 'review') return { error: '지금은 확인할 차례가 아니에요. 화면을 새로 고쳐 주세요.', conflict: true };
  if (next === 'done') return { ok: true };
  if (next === 'in_progress') return note ? { ok: true } : { error: '어떤 점을 고치면 좋을지 적어 주세요.' };
  return { error: '승인하거나 수정을 요청해 주세요.' };
}

const isClosed = status => status === 'done' || status === 'cancelled';
/** 내용 수정: 요청을 만든 쪽만, 끝나기 전까지. 승인한 뒤에 내용이 달라지지 않게 합니다. */
export const canEditTalk = (item, isAdvertiser) => !item.deletedAt && item.fromAdvertiser === isAdvertiser && !isClosed(item.status);
/** 휴지통에 넣기: 직원은 모두, 광고주는 자기 쪽 요청 중 시작 전이거나 취소한 것만 */
export const canTrashTalk = (item, isAdvertiser) => !item.deletedAt && (!isAdvertiser || (item.fromAdvertiser && ['requested', 'cancelled'].includes(item.status)));

const iso = v => (v ? new Date(v).toISOString() : null);
export function talkRow(r) {
  return {
    id: String(r.id), advertiserId: String(r.advertiser_id), advertiserName: r.advertiser_name || '',
    kind: r.kind, title: r.title, platform: r.platform || '', dueOn: r.due_on_text || '',
    budgetType: r.budget_type || '', budgetAmount: r.budget_amount == null ? null : Number(r.budget_amount),
    status: r.status, fromAdvertiser: r.from_advertiser, createdByName: r.created_by_name || '',
    lastMessageAt: iso(r.last_message_at), createdAt: iso(r.created_at), unread: Boolean(r.unread) && !r.deleted_at,
    deletedAt: iso(r.deleted_at), deletedByName: r.deleted_by_name || '', deletedFromAdvertiser: Boolean(r.deleted_from_advertiser),
  };
}

const UUID = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}';
const ITEM_RE = new RegExp(`^/api/ad-talk/(${UUID})(?:/(messages|files|trash|restore)(?:/(${UUID}|\\d{1,18}))?)?$`);
// 상대 쪽이 마지막으로 남겼고 내가 그 뒤로 열어 보지 않았으면 새 글. 같은 편이 먼저 답하면 사라집니다.
const UNREAD = '(r.deleted_at IS NULL AND r.last_from_advertiser <> $2 AND (d.read_at IS NULL OR d.read_at < r.last_message_at))';
const SELECT = `SELECT r.*, to_char(r.due_on, 'YYYY-MM-DD') AS due_on_text, a.name AS advertiser_name, ${UNREAD} AS unread
  FROM ad_talk_requests r JOIN advertisers a ON a.id = r.advertiser_id
  LEFT JOIN ad_talk_reads d ON d.request_id = r.id AND d.user_key = $3
  WHERE r.tenant_id = $1`;

/**
 * deps: pool(), tenantId(), sendJson, readJson, securityHeaders, canAccess(user, advertiserId), scopeOf(user) → null | id[],
 *       userKey(user), userName(user), addLog(entry), notifyStaff({...}), notifyAdvertiser({...})
 */
export function createAdTalkApi(deps) {
  let ready = null;
  const ensure = () => (ready ||= deps.pool().query(AD_TALK_TABLES_SQL).catch(err => { ready = null; throw err; }));

  async function tx(fn) {
    const client = await deps.pool().connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (err) { await client.query('ROLLBACK').catch(() => {}); throw err; } finally { client.release(); }
  }
  async function insertMessage(client, requestId, who, { body = '', statusTo = null, files = [] }) {
    const m = await client.query(
      'INSERT INTO ad_talk_messages (request_id, from_advertiser, author_key, author_name, body, status_to) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [requestId, who.isAdvertiser, who.key, who.name || null, body, statusTo]);
    for (const f of files) {
      await client.query('INSERT INTO ad_talk_files (message_id, request_id, name, mime, size, data) VALUES ($1,$2,$3,$4,$5,$6)',
        [m.rows[0].id, requestId, f.name, f.mime, f.buffer.length, f.buffer]);
    }
    return String(m.rows[0].id);
  }
  const touch = (client, id, who) => client.query('UPDATE ad_talk_requests SET last_from_advertiser = $2, last_message_at = clock_timestamp() WHERE id = $1', [id, who.isAdvertiser]);
  const markRead = (id, who) => deps.pool().query(
    'INSERT INTO ad_talk_reads (request_id, user_key) VALUES ($1,$2) ON CONFLICT (request_id, user_key) DO UPDATE SET read_at = now()', [id, who.key]);

  /** 상대 쪽에 알림. 실패해도 저장은 그대로예요. */
  function announce(item, who, { title, body, messageId, isNew = false, mail = false }) {
    const message = { title, body: oneLine([item.title, body].filter(Boolean).join(' · '), 160), url: `${AD_TALK_PATH}?open=${item.id}` };
    const args = { item, kindLabel: TALK_KIND_LABEL[item.kind], message, actorKey: who.key, actorName: who.name, isNew, mail, messageId, note: body || '' };
    Promise.resolve(who.isAdvertiser ? deps.notifyStaff(args) : deps.notifyAdvertiser({ ...args, requester: who.user }))
      .catch(err => console.warn('[소통방] 알림 실패:', err?.message || err));
  }

  return {
    async handle(req, res, pathname, user) {
      const send = (status, body) => { deps.sendJson(res, status, body); return true; };
      if (!user) return send(401, { error: '인증이 필요합니다.' });
      if (user.status && user.status !== 'active') return send(403, { error: '비활성 계정입니다.' });
      await ensure();
      const tenantId = await deps.tenantId();
      const who = { user, key: deps.userKey(user), name: deps.userName(user) || '', isAdvertiser: Boolean(user.isAdvertiserAccount) };
      const base = [tenantId, who.isAdvertiser, who.key];
      const view = item => ({ ...item, canEdit: canEditTalk(item, who.isAdvertiser), canTrash: canTrashTalk(item, who.isAdvertiser) });
      const load = async id => {
        const r = await deps.pool().query(`${SELECT} AND r.id = $4`, [...base, id]);
        const row = r.rows[0];
        // 볼 수 없는 광고주의 요청은 있는지도 알려 주지 않습니다.
        // 직원이 지운 요청은 광고주에게 없는 것으로 보입니다.
        if (!row || !deps.canAccess(user, String(row.advertiser_id)) || (who.isAdvertiser && row.deleted_at && !row.deleted_from_advertiser)) return null;
        return view(talkRow(row));
      };

      if (pathname === '/api/ad-talk' && req.method === 'GET') {
        const params = new URL(req.url, 'http://x').searchParams;
        const only = oneLine(params.get('advertiserId'), 60);
        const trash = params.get('trash') === '1' ? `AND r.deleted_at IS NOT NULL ${who.isAdvertiser ? 'AND r.deleted_from_advertiser' : ''}` : 'AND r.deleted_at IS NULL';
        if (only && !deps.canAccess(user, only)) return send(403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const ids = only ? [only] : deps.scopeOf(user);
        const r = await deps.pool().query(
          `${SELECT} ${trash} ${ids === null ? '' : 'AND r.advertiser_id::text = ANY($4::text[])'}
           ORDER BY (r.status IN ('done','cancelled')), r.last_message_at DESC LIMIT ${TALK_LIST_LIMIT}`, ids === null ? base : [...base, ids.map(String)]);
        return send(200, { items: r.rows.map(row => view(talkRow(row))) });
      }
      if (pathname === '/api/ad-talk/unread' && req.method === 'GET') {
        const ids = deps.scopeOf(user);
        const r = await deps.pool().query(
          `SELECT COUNT(*)::int AS n FROM ad_talk_requests r LEFT JOIN ad_talk_reads d ON d.request_id = r.id AND d.user_key = $3
            WHERE r.tenant_id = $1 AND ${UNREAD} ${ids === null ? '' : 'AND r.advertiser_id::text = ANY($4::text[])'}`, ids === null ? base : [...base, ids.map(String)]);
        return send(200, { unread: r.rows[0].n });
      }
      if (pathname === '/api/ad-talk' && req.method === 'POST') {
        const body = await deps.readJson(req);
        const { value, error } = parseTalkCreate(body);
        if (error) return send(400, { error });
        if (!deps.canAccess(user, value.advertiserId)) return send(403, { error: '이 광고주에 접근할 권한이 없습니다.' });
        const files = normalizeAttachments(body.attachments);
        if (files.error) return send(400, { error: files.error });
        const adv = await deps.pool().query('SELECT id FROM advertisers WHERE id::text = $1 AND tenant_id = $2', [value.advertiserId, tenantId]);
        if (!adv.rows[0]) return send(404, { error: '광고주를 찾을 수 없습니다.' });
        const made = await tx(async client => {
          const ins = await client.query(
            `INSERT INTO ad_talk_requests (tenant_id, advertiser_id, kind, title, platform, due_on, budget_type, budget_amount, status, from_advertiser, created_by, created_by_name, last_from_advertiser)
             VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,$10) RETURNING id`,
            [tenantId, value.advertiserId, value.kind, value.title, value.platform, value.dueOn, value.budgetType, value.budgetAmount, initialStatus(who.isAdvertiser), who.isAdvertiser, who.key, who.name || null]);
          const id = String(ins.rows[0].id);
          return { id, messageId: await insertMessage(client, id, who, { body: value.body, files: files.value }) };
        });
        const item = await load(made.id);
        await deps.addLog({ action: 'ad_talk_created', advertiserId: item.advertiserId, requestId: item.id, title: item.title, kindLabel: TALK_KIND_LABEL[item.kind], actorId: user.id, actorName: who.name, byAdvertiser: who.isAdvertiser });
        announce(item, who, {
          title: who.isAdvertiser ? `${item.advertiserName} · ${TALK_KIND_LABEL[item.kind]} 요청` : `담당자가 ${TALK_KIND_LABEL[item.kind]} 확인을 요청했어요`,
          body: value.body, messageId: made.messageId, isNew: true, mail: true });
        return send(201, { item });
      }

      const m = pathname.match(ITEM_RE);
      if (!m) return send(404, { error: '없는 주소입니다.' });
      const [, id, part, fileId] = m;
      const item = await load(id);
      if (!item) return send(404, { error: '요청을 찾을 수 없어요.' });

      if (!part && req.method === 'GET') {
        // 먼저 읽음으로 표시한 뒤 글을 읽습니다. 반대로 하면 그 사이에 온 글이 안 보인 채 읽음이 될 수 있어요.
        await markRead(id, who);
        const [msgs, files] = await Promise.all([
          deps.pool().query('SELECT * FROM ad_talk_messages WHERE request_id = $1 ORDER BY id', [id]),
          deps.pool().query('SELECT id, message_id, name, mime, size FROM ad_talk_files WHERE request_id = $1 ORDER BY name', [id]),
        ]);
        return send(200, {
          item: { ...item, unread: false },
          messages: msgs.rows.map(x => ({
            id: String(x.id), fromAdvertiser: x.from_advertiser, mine: x.author_key === who.key, authorName: x.author_name || '', body: x.body, statusTo: x.status_to || '', createdAt: iso(x.created_at),
            edited: Boolean(x.edited_at), files: files.rows.filter(f => String(f.message_id) === String(x.id)).map(f => ({ id: String(f.id), name: f.name, mime: f.mime, size: f.size })),
          })),
        });
      }
      if (part === 'restore' && !fileId && req.method === 'POST') {
        if (!item.deletedAt) return send(409, { error: '이미 되살린 요청이에요.' });
        await tx(async client => {
          const upd = await client.query('UPDATE ad_talk_requests SET deleted_at = NULL, deleted_by_name = NULL, deleted_from_advertiser = NULL WHERE id = $1 AND deleted_at IS NOT NULL', [id]);
          if (upd.rowCount) await insertMessage(client, id, who, { statusTo: 'restored' });
        });
        await deps.addLog({ action: 'ad_talk_status', advertiserId: item.advertiserId, requestId: id, title: item.title, statusLabel: '되살림', actorId: user.id, actorName: who.name, byAdvertiser: who.isAdvertiser });
        return send(200, { item: await load(id) });
      }
      if (!part && req.method === 'DELETE') {
        if (who.isAdvertiser) return send(403, { error: '완전히 지우는 것은 담당자만 할 수 있어요.' });
        // 휴지통에 있는 것만 지웁니다. 그 사이 되살렸으면 지우지 않아요.
        const del = await deps.pool().query('DELETE FROM ad_talk_requests WHERE id = $1 AND deleted_at IS NOT NULL', [id]);
        if (!del.rowCount) return send(409, { error: '휴지통에 있는 요청만 완전히 지울 수 있어요.' });
        await deps.addLog({ action: 'ad_talk_status', advertiserId: item.advertiserId, requestId: id, title: item.title, statusLabel: '완전히 삭제', actorId: user.id, actorName: who.name, byAdvertiser: false });
        return send(200, { ok: true });
      }
      if (item.deletedAt && req.method !== 'GET') return send(409, { error: '휴지통에 있는 요청이에요. 먼저 되살려 주세요.' });
      if (part === 'trash' && !fileId && req.method === 'POST') {
        if (!item.canTrash) return send(403, { error: '이미 시작한 요청은 지울 수 없어요. 담당자에게 글로 알려 주세요.' });
        const messageId = await tx(async client => {
          const upd = await client.query('UPDATE ad_talk_requests SET deleted_at = now(), deleted_by_name = $2, deleted_from_advertiser = $3 WHERE id = $1 AND deleted_at IS NULL AND status = $4', [id, who.name || null, who.isAdvertiser, item.status]);
          return upd.rowCount ? insertMessage(client, id, who, { statusTo: 'trashed' }) : null;
        });
        if (!messageId) return send(409, { error: '그 사이 요청이 바뀌었어요. 화면을 새로 고쳐 주세요.' });
        await deps.addLog({ action: 'ad_talk_status', advertiserId: item.advertiserId, requestId: id, title: item.title, statusLabel: '휴지통', actorId: user.id, actorName: who.name, byAdvertiser: who.isAdvertiser });
        // 아직 처리 전인 요청을 광고주가 지우면 담당자가 기다리지 않게 알려요.
        if (who.isAdvertiser && item.status === 'requested') announce(item, who, { title: `${item.advertiserName}에서 요청을 지웠어요`, messageId });
        return send(200, { ok: true });
      }
      if (!part && req.method === 'PUT') {
        if (!item.canEdit) return send(403, { error: isClosed(item.status) ? '끝난 요청은 고칠 수 없어요. 새 요청을 남겨 주세요.' : '요청을 만든 쪽에서만 고칠 수 있어요.' });
        const { value, error } = parseTalkCreate({ ...(await deps.readJson(req)), advertiserId: item.advertiserId });
        if (error) return send(400, { error });
        const messageId = await tx(async client => {
          const upd = await client.query(
            `UPDATE ad_talk_requests SET kind = $2, title = $3, platform = $4, due_on = $5::date, budget_type = $6, budget_amount = $7
              WHERE id = $1 AND status = $8 AND deleted_at IS NULL`,
            [id, value.kind, value.title, value.platform, value.dueOn, value.budgetType, value.budgetAmount, item.status]);
          if (!upd.rowCount) return null;
          // 요청의 첫 글이 '내용' 칸입니다.
          await client.query('UPDATE ad_talk_messages SET body = $2, edited_at = now() WHERE id = (SELECT min(id) FROM ad_talk_messages WHERE request_id = $1) AND body <> $2', [id, value.body]);
          const mid = await insertMessage(client, id, who, { statusTo: 'edited' });
          await touch(client, id, who);
          return mid;
        });
        if (!messageId) return send(409, { error: '그 사이 요청이 바뀌었어요. 화면을 새로 고쳐 주세요.' });
        const next = await load(id);
        announce(next, who, { title: who.isAdvertiser ? `${item.advertiserName}에서 요청 내용을 고쳤어요` : '담당자가 요청 내용을 고쳤어요', messageId });
        return send(200, { item: next });
      }
      if (part === 'messages' && fileId && req.method === 'PATCH') {
        if (!/^\d+$/.test(fileId)) return send(404, { error: '글을 찾을 수 없어요.' });
        if (isClosed(item.status)) return send(409, { error: '끝난 요청의 글은 고칠 수 없어요.' });
        const text = multiLine((await deps.readJson(req))?.body, TALK_BODY_MAX);
        if (!text) return send(400, { error: '내용을 입력해 주세요.' });
        const upd = await deps.pool().query("UPDATE ad_talk_messages SET body = $4, edited_at = now() WHERE id = $1::bigint AND request_id = $2 AND author_key = $3 AND body <> ''", [fileId, id, who.key, text]);
        return upd.rowCount ? send(200, { ok: true }) : send(403, { error: '내가 쓴 글만 고칠 수 있어요.' });
      }
      if (part === 'messages' && !fileId && req.method === 'POST') {
        const body = await deps.readJson(req);
        const text = multiLine(body?.body, TALK_BODY_MAX);
        const files = normalizeAttachments(body?.attachments);
        if (files.error) return send(400, { error: files.error });
        if (!text && !files.value.length) return send(400, { error: '내용을 입력해 주세요.' });
        const messageId = await tx(async client => {
          const mid = await insertMessage(client, id, who, { body: text, files: files.value });
          await touch(client, id, who);
          return mid;
        });
        announce(item, who, { title: who.isAdvertiser ? `${item.advertiserName}에서 글을 남겼어요` : '담당자가 글을 남겼어요', body: text || '파일을 보냈어요', messageId });
        return send(201, { ok: true });
      }
      if (!part && req.method === 'PATCH') {
        const body = await deps.readJson(req);
        const next = String(body?.status || '');
        const note = multiLine(body?.note, TALK_BODY_MAX);
        const check = checkStatusChange({ isAdvertiser: who.isAdvertiser, current: item.status, next, fromAdvertiser: item.fromAdvertiser, note });
        if (check.error) return send(check.conflict ? 409 : 400, { error: check.error });
        const messageId = await tx(async client => {
          // 읽은 뒤 상태가 그대로일 때만 바꿔서, 두 사람이 동시에 눌러도 한 번만 처리됩니다.
          const upd = await client.query('UPDATE ad_talk_requests SET status = $2 WHERE id = $1 AND status = $3 AND deleted_at IS NULL RETURNING id', [id, next, item.status]);
          if (!upd.rows[0]) return null;
          const mid = await insertMessage(client, id, who, { body: note, statusTo: next });
          await touch(client, id, who);
          return mid;
        });
        if (!messageId) return send(409, { error: '이미 처리된 요청이에요. 화면을 새로 고쳐 주세요.' });
        await deps.addLog({ action: 'ad_talk_status', advertiserId: item.advertiserId, requestId: id, title: item.title, statusLabel: TALK_STATUS_LABEL[next], note: note.slice(0, 300), actorId: user.id, actorName: who.name, byAdvertiser: who.isAdvertiser });
        const title = who.isAdvertiser
          ? `${item.advertiserName} · ${next === 'done' ? '승인했어요' : next === 'cancelled' ? '요청을 취소했어요' : '수정을 요청했어요'}`
          : next === 'review' ? '확인해 주세요' : `요청이 '${TALK_STATUS_LABEL[next]}'(으)로 바뀌었어요`;
        announce(item, who, { title, body: note, messageId, mail: next === 'review' });
        return send(200, { item: await load(id) });
      }
      if (part === 'files' && fileId?.includes('-') && req.method === 'GET') {
        const f = (await deps.pool().query('SELECT name, data FROM ad_talk_files WHERE id = $1 AND request_id = $2', [fileId, id])).rows[0];
        if (!f) return send(404, { error: '파일을 찾을 수 없어요.' });
        res.writeHead(200, { ...deps.securityHeaders, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name)}` });
        res.end(f.data);
        return true;
      }
      return send(405, { error: '지원하지 않는 요청입니다.' });
    },
  };
}
