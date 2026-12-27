/**
 * lib/hub/routes.mjs – 허브(1단계: 통합 로그인·조직·사업 권한) API
 *
 * server.mjs 는 이 파일의 createHubApi() 를 한 번 만들고 두 곳에서 부릅니다.
 *  - handlePublic: 로그인 없이 서비스 서버가 부르는 주소(비밀값으로 확인) /api/hub/sso/token, /api/hub/sso/introspect
 *  - handle: 유니버스에 로그인한 사람이 부르는 주소(/api/hub/me, /api/hub/sso/code, /api/hub/org…, /api/hub/members…, /api/hub/audit)
 * hub 표가 아직 없으면(마이그레이션 전·실패) ready=false 이고, 사업 권한 확인은 예전 동작(허용)으로 둡니다.
 */
import { AUDIT_PAGE_SIZE, buildAuditQuery, writeAudit } from './audit.mjs';
import {
  SSO_CODE_SECONDS, checkCodeRequest, clientSecretMatches, pkceMatches, randomToken, redirectWithCode, sha256Hex, ssoUserPayload, isAllowedRedirectUri,
} from './sso.mjs';

const UNIT_ROLES = ['admin', 'member', 'viewer'];
const EMPLOYMENT = ['active', 'leave', 'left'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v, max) => String(v ?? '').trim().slice(0, max);

/** 사업 권한을 바꾼 요청을 정리합니다(순수 함수). 같은 사업을 두 번 쓰면 마지막 것을 씁니다. */
export function normalizeUnitGrants(input, knownUnits) {
  if (!Array.isArray(input)) return { error: '사업 권한 목록이 필요해요.' };
  const out = new Map();
  for (const g of input.slice(0, 50)) {
    const code = clean(g?.code, 40);
    const role = clean(g?.role || 'member', 20);
    if (!knownUnits.includes(code)) return { error: `없는 사업이에요: ${code || '(빈 값)'}` };
    if (!UNIT_ROLES.includes(role)) return { error: `사업 역할은 ${UNIT_ROLES.join(', ')} 중 하나예요.` };
    out.set(code, role);
  }
  return { grants: [...out].map(([code, role]) => ({ code, role })).sort((a, b) => a.code.localeCompare(b.code)) };
}

/** 사업 권한 변경 전·후 차이(감사 기록용, 순수 함수) */
export function diffUnitGrants(before, after) {
  const b = new Map(before.map(g => [g.code, g.role])); const a = new Map(after.map(g => [g.code, g.role]));
  const added = after.filter(g => !b.has(g.code));
  const removed = before.filter(g => !a.has(g.code));
  const changed = after.filter(g => b.has(g.code) && b.get(g.code) !== g.role).map(g => ({ code: g.code, from: b.get(g.code), to: g.role }));
  return { added, removed, changed, same: !added.length && !removed.length && !changed.length };
}

export function createHubApi(deps) {
  const { pool, resolveUserFromClaims, ownerUser, sendJson, readJson, getClientIp, hasPermission, addLog = () => {}, log = console, clients = [] } = deps;
  const state = { ready: false, error: null };
  const clientDefs = new Map(clients.map(c => [c.clientId, c]));

  const isStaff = user => Boolean(user && !user.isAdvertiserAccount && !user.rentcarPartnerId);
  const canManageMembers = user => hasPermission(user, 'admin.users.manage');
  const canSeeAudit = user => Boolean(user?.isOwner) || hasPermission(user, 'admin.system.manage');
  const actorOf = user => ({ actorKey: user?.isOwner ? 'owner' : String(user?.id || ''), actorName: String(user?.name || user?.email || '').slice(0, 100) || null });
  const audit = ev => writeAudit(pool, ev, log);

  /** 서비스 등록(환경변수 → hub.service_clients). 서버 시작 때 한 번 부릅니다. */
  async function syncServiceClients() {
    for (const c of clients) {
      await pool.query(
        `INSERT INTO hub.service_clients (client_id, unit_code, name, secret_hash, redirect_uris, disabled_at)
         VALUES ($1,$2,$3,$4,$5, CASE WHEN $6 THEN NULL ELSE now() END)
         ON CONFLICT (client_id) DO UPDATE SET unit_code = EXCLUDED.unit_code, name = EXCLUDED.name, secret_hash = EXCLUDED.secret_hash,
           redirect_uris = EXCLUDED.redirect_uris, updated_at = now(),
           disabled_at = CASE WHEN $6 THEN NULL ELSE COALESCE(hub.service_clients.disabled_at, now()) END`,
        [c.clientId, c.unit, c.name, c.secretHash, c.redirectUris, c.enabled]);
      if (!c.enabled) log.log?.(`[hub] ${c.name} 유니버스 로그인 준비 안 됨: ${c.problems.join(', ')}`);
    }
  }

  // ── 로그아웃한 로그인(sid) ───────────────────────────────────────
  // 유니버스·서비스가 요청마다 묻기 때문에 잠깐(15초) 기억합니다. 로그아웃을 누른 이 서버에서는 바로 반영됩니다.
  const endedCache = new Map();
  const ENDED_CACHE_MS = 15_000;
  async function sessionEnded(sid) {
    if (!state.ready || typeof sid !== 'string' || !sid || sid.length > 100) return false;
    const hit = endedCache.get(sid);
    if (hit && Date.now() - hit.at < ENDED_CACHE_MS) return hit.ended;
    try {
      const ended = (await pool.query('SELECT 1 FROM hub.ended_sessions WHERE sid = $1', [sid])).rows.length > 0;
      if (endedCache.size > 5000) endedCache.clear();
      endedCache.set(sid, { ended, at: Date.now() });
      return ended;
    } catch (error) {
      log.warn?.('[hub] 로그아웃 확인 실패:', error?.message || error);
      return false;
    }
  }
  async function endSession(sid, userKey) {
    if (!state.ready || typeof sid !== 'string' || !sid || sid.length > 100) return false;
    await pool.query(`INSERT INTO hub.ended_sessions (sid, user_key) VALUES ($1, $2) ON CONFLICT (sid) DO NOTHING`, [sid, String(userKey || '').slice(0, 64)]);
    endedCache.set(sid, { ended: true, at: Date.now() });
    // 최대 로그인 기간(7일)이 지난 줄은 더 필요 없습니다.
    pool.query(`DELETE FROM hub.ended_sessions WHERE ended_at < now() - interval '8 days'`).catch(() => {});
    return true;
  }

  async function markReady() {
    state.ready = true; state.error = null;
    await syncServiceClients();
  }
  function markFailed(error) { state.ready = false; state.error = String(error?.message || error).slice(0, 300); }

  /** 이 사람이 쓸 수 있는 사업 목록. 대표 비상 계정은 닫히지 않은 사업 모두(관리자). */
  async function unitsFor(user) {
    if (!state.ready || !user) return [];
    if (user.isOwner) {
      const r = await pool.query(`SELECT code, name, status, service_url FROM hub.business_units WHERE status <> 'closed' ORDER BY sort_order, code`);
      return r.rows.map(u => ({ code: u.code, name: u.name, status: u.status, serviceUrl: u.service_url, role: 'admin' }));
    }
    if (!isStaff(user)) return [];
    const r = await pool.query(
      `SELECT b.code, b.name, b.status, b.service_url, m.role FROM hub.unit_memberships m JOIN hub.business_units b ON b.code = m.unit_code
        WHERE m.user_id = $1::uuid AND b.status <> 'closed' ORDER BY b.sort_order, b.code`, [String(user.id)]);
    return r.rows.map(u => ({ code: u.code, name: u.name, status: u.status, serviceUrl: u.service_url, role: u.role }));
  }

  /**
   * 유니버스 안의 사업 화면(하우투카·HOWTO PLAY)을 열어도 되는지. hub가 준비되지 않았으면 예전처럼 허용합니다(null).
   * 반환: true(허용) | false(권한 없음)
   */
  async function hasUnit(user, unitCode) {
    if (!state.ready) return true;
    if (user?.isOwner) return true;
    if (!isStaff(user)) return false;
    const r = await pool.query(
      `SELECT 1 FROM hub.unit_memberships m JOIN hub.business_units b ON b.code = m.unit_code
        WHERE m.user_id = $1::uuid AND m.unit_code = $2 AND b.status <> 'closed'`, [String(user.id), unitCode]).catch(() => ({ rows: [{}] }));
    return r.rows.length > 0;
  }

  async function loadClient(clientId) {
    if (!/^[a-z][a-z0-9_-]{1,40}$/.test(String(clientId || ''))) return null;
    return (await pool.query('SELECT client_id, unit_code, name, secret_hash, redirect_uris, disabled_at FROM hub.service_clients WHERE client_id = $1', [clientId])).rows[0] || null;
  }

  // 서비스 서버가 부르는 주소의 시도 횟수 제한(1분 60회, IP별)
  const hits = new Map();
  function allowHit(key, max = 60) {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt < now) hits.delete(k);
    const e = hits.get(key) || { count: 0, resetAt: now + 60_000 };
    e.count += 1; hits.set(key, e);
    return e.count <= max;
  }

  /** 서비스 서버 확인: client_id + client_secret */
  async function authClient(body) {
    const client = await loadClient(clean(body?.client_id, 41));
    if (!client || client.disabled_at || !clientSecretMatches(String(body?.client_secret || ''), client.secret_hash)) return null;
    return client;
  }

  /** sub(app_users id 또는 'owner')로 지금 계정 상태를 읽습니다. iat 이후에 '로그아웃시키기·사용 중지'가 있었으면 null. */
  async function currentUser(sub, iat) {
    if (sub === 'owner') {
      if (!ownerUser?.configured) return null;
      return { id: 'owner', isOwner: true, email: ownerUser.email, name: ownerUser.name, isAdvertiserAccount: false };
    }
    if (!UUID_RE.test(String(sub || ''))) return null;
    return resolveUserFromClaims({ sub: String(sub), iat: Number(iat) || 0 });
  }
  /** 광고주 계정이 이 서비스에 들어갈 수 있는지(광고주에게 연 서비스만). 하우투카 업체 계정은 제외합니다. */
  const advertiserAllowed = (user, clientId) => Boolean(user?.isAdvertiserAccount && !user.rentcarPartnerId && clientDefs.get(clientId)?.advertisers);
  async function serviceRole(user, client) {
    if (!advertiserAllowed(user, client.client_id)) return unitRole(user, client.unit_code);
    const u = (await pool.query(`SELECT code, name, status, service_url FROM hub.business_units WHERE code = $1 AND status = 'active'`, [client.unit_code])).rows[0];
    return u ? { code: u.code, name: u.name, status: u.status, serviceUrl: u.service_url, role: 'member' } : null;
  }
  async function unitRole(user, unitCode) {
    const units = await unitsFor(user);
    const u = units.find(x => x.code === unitCode);
    return u && u.status === 'active' ? u : null;
  }

  async function handlePublic(req, res, pathname) {
    if (pathname !== '/api/hub/sso/token' && pathname !== '/api/hub/sso/introspect') return false;
    const send = (status, body) => { sendJson(res, status, body); return true; };
    if (req.method !== 'POST') return send(405, { error: 'POST만 받아요.' });
    if (!state.ready) return send(503, { error: 'hub_not_ready' });
    const ip = getClientIp(req);
    if (!allowHit(`ip:${ip}`)) return send(429, { error: 'too_many_requests' });
    let body;
    try { body = await readJson(req); } catch { return send(400, { error: 'invalid_request' }); }
    const client = await authClient(body);
    if (!client) {
      await audit({ action: 'sso_client_auth_failed', unitCode: null, targetType: 'service_client', targetId: clean(body?.client_id, 41) || null, ip, meta: { path: pathname } });
      return send(401, { error: 'invalid_client' });
    }
    pool.query('UPDATE hub.service_clients SET last_used_at = now() WHERE client_id = $1', [client.client_id]).catch(() => {});

    if (pathname === '/api/hub/sso/token') {
      const code = String(body?.code || '');
      const redirectUri = String(body?.redirect_uri || '');
      if (!code || code.length > 200) return send(400, { error: 'invalid_grant' });
      const hash = sha256Hex(code);
      // 1회용: used_at 이 비어 있을 때만 한 번 '사용'으로 바꿉니다(동시에 두 번 와도 하나만 성공).
      const row = (await pool.query(
        `UPDATE hub.sso_codes SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()
         RETURNING client_id, user_key, redirect_uri, code_challenge, created_at, hub_sid, client_ip`, [hash])).rows[0];
      if (!row) {
        const reused = (await pool.query('SELECT user_key FROM hub.sso_codes WHERE code_hash = $1 AND used_at IS NOT NULL', [hash])).rows[0];
        if (reused) await audit({ action: 'sso_code_reused', unitCode: client.unit_code, targetType: 'user', targetId: reused.user_key, ip, meta: { client: client.client_id } });
        return send(400, { error: 'invalid_grant' });
      }
      if (row.client_id !== client.client_id || row.redirect_uri !== redirectUri || !pkceMatches(String(body?.code_verifier || ''), row.code_challenge)) {
        return send(400, { error: 'invalid_grant' });
      }
      const issuedAt = Math.floor(new Date(row.created_at).getTime() / 1000);
      // 사람이 로그인 넘김을 요청한 IP(코드를 만든 때). 지금 연결은 서비스 서버라 그 주소는 meta 에 따로 둡니다.
      const personIp = row.client_ip || ip;
      if (row.hub_sid && await sessionEnded(row.hub_sid)) {
        await audit({ action: 'sso_login_denied', unitCode: client.unit_code, targetType: 'user', targetId: row.user_key, ip: personIp, meta: { client: client.client_id, reason: 'logged_out', server_ip: ip } });
        return send(403, { error: 'access_denied' });
      }
      const user = await currentUser(row.user_key, issuedAt);
      const unit = user ? await serviceRole(user, client) : null;
      if (!user || !unit) {
        await audit({ action: 'sso_login_denied', unitCode: client.unit_code, targetType: 'user', targetId: row.user_key, ip: personIp, meta: { client: client.client_id, reason: user ? 'no_unit' : 'inactive', server_ip: ip } });
        return send(403, { error: 'access_denied' });
      }
      const payload = ssoUserPayload(user, unit);
      if (row.hub_sid) payload.sid = row.hub_sid;
      await audit({ action: 'sso_login', unitCode: client.unit_code, ...actorOf(user), targetType: 'user', targetId: payload.sub, ip: personIp, meta: { client: client.client_id, role: unit.role, server_ip: ip, name: user.name || user.email || null } });
      return send(200, { user: payload });
    }

    // introspect: 서비스가 들고 있는 로그인(sub, auth_time)이 아직 유효한지
    const sub = clean(body?.sub, 64);
    const authTime = Number(body?.auth_time) || 0;
    if (body?.sid && await sessionEnded(String(body.sid))) return send(200, { active: false, reason: 'logged_out' });
    const user = await currentUser(sub, authTime);
    const unit = user ? await serviceRole(user, client) : null;
    if (!user || !unit) return send(200, { active: false });
    return send(200, { active: true, sub, role: unit.role, name: user.name || null, email: user.email || null });
  }

  async function handle(req, res, pathname) {
    if (!pathname.startsWith('/api/hub/')) return false;
    const send = (status, body) => { sendJson(res, status, body); return true; };
    const user = req.requester;
    if (!user) return send(401, { error: '로그인이 필요합니다.' });
    const ip = getClientIp(req);

    if (pathname === '/api/hub/me' && req.method === 'GET') {
      const units = await unitsFor(user);
      const services = units.map(u => {
        const def = [...clientDefs.values()].find(c => c.unit === u.code);
        return { ...u, launchUrl: def?.enabled && u.serviceUrl && u.status === 'active' ? `${u.serviceUrl.replace(/\/+$/, '')}${def.launchPath}` : null };
      });
      return send(200, { ready: state.ready, units: services });
    }

    if (!state.ready) return send(503, { error: '통합 권한 기능이 아직 준비되지 않았어요(DB 준비 중). 잠시 후 다시 시도해 주세요.', code: 'HUB_NOT_READY' });

    if (pathname === '/api/hub/sso/code' && req.method === 'POST') {
      const body = await readJson(req).catch(() => ({}));
      const client = await loadClient(clean(body?.client_id, 41));
      if (!isStaff(user) && !user.isOwner && !advertiserAllowed(user, client?.client_id)) return send(403, { error: '이 계정으로는 들어갈 수 없는 서비스예요. 담당자에게 문의해 주세요.' });
      const checked = checkCodeRequest(body, client);
      if (checked.error) return send(400, { error: checked.error });
      const unit = await serviceRole(user, client);
      if (!unit) {
        await audit({ action: 'sso_login_denied', unitCode: client.unit_code, ...actorOf(user), targetType: 'user', targetId: actorOf(user).actorKey, ip, meta: { client: client.client_id, reason: 'no_unit' } });
        return send(403, { error: `${client.name} 사용 권한이 없어요. 관리자에게 설정 > 회사·팀원·권한 > 조직·사업 권한에서 열어 달라고 요청해 주세요.`, code: 'NO_UNIT' });
      }
      const code = randomToken(32);
      await pool.query('DELETE FROM hub.sso_codes WHERE expires_at < now() - interval \'1 day\'').catch(() => {});
      await pool.query(
        `INSERT INTO hub.sso_codes (code_hash, client_id, user_key, redirect_uri, code_challenge, expires_at, hub_sid, client_ip) VALUES ($1,$2,$3,$4,$5, now() + $6 * interval '1 second', $7, $8)`,
        [sha256Hex(code), client.client_id, user.isOwner ? 'owner' : String(user.id), checked.redirectUri, checked.challenge, SSO_CODE_SECONDS,
          typeof user.sessionId === 'string' ? user.sessionId.slice(0, 100) : null, ip ? String(ip).slice(0, 64) : null]);
      return send(200, { redirect: redirectWithCode(checked.redirectUri, { code, state: checked.state }), service: client.name });
    }

    // ── 조직(법인·사업·부서) ─────────────────────────────────────────
    if (pathname === '/api/hub/org' && req.method === 'GET') {
      if (!canManageMembers(user)) return send(403, { error: '팀원 관리 권한이 필요해요.' });
      const [entities, units, departments, clientRows] = await Promise.all([
        pool.query('SELECT id::text AS id, code, name, biz_no, ceo_name FROM hub.legal_entities ORDER BY code'),
        pool.query(`SELECT b.code, b.name, b.legal_entity_id::text AS legal_entity_id, b.status, b.service_url, b.sort_order,
                      (SELECT count(*)::int FROM hub.unit_memberships m WHERE m.unit_code = b.code) AS member_count
                      FROM hub.business_units b ORDER BY b.sort_order, b.code`),
        pool.query(`SELECT d.id::text AS id, d.name, d.parent_id::text AS parent_id, d.head_user_id::text AS head_user_id, d.sort_order, d.archived_at,
                      (SELECT count(*)::int FROM hub.staff_profiles p WHERE p.department_id = d.id) AS member_count
                      FROM hub.departments d ORDER BY d.archived_at NULLS FIRST, d.sort_order, d.name`),
        pool.query('SELECT client_id, unit_code, name, redirect_uris, disabled_at, last_used_at FROM hub.service_clients ORDER BY client_id'),
      ]);
      const services = clientRows.rows.map(c => ({ ...c, problems: clientDefs.get(c.client_id)?.problems || [] }));
      return send(200, { entities: entities.rows, units: units.rows, departments: departments.rows, services, canEditStructure: Boolean(user.isOwner) });
    }

    const entityMatch = pathname.match(/^\/api\/hub\/org\/entities\/([0-9a-f-]{36})$/i);
    if (entityMatch && req.method === 'PATCH') {
      if (!user.isOwner) return send(403, { error: '법인 정보는 대표 계정만 바꿀 수 있어요.' });
      const body = await readJson(req).catch(() => ({}));
      const before = (await pool.query('SELECT name, biz_no, ceo_name FROM hub.legal_entities WHERE id = $1::uuid', [entityMatch[1]])).rows[0];
      if (!before) return send(404, { error: '법인을 찾을 수 없어요.' });
      const next = {
        name: body.name !== undefined ? clean(body.name, 100) : before.name,
        biz_no: body.bizNo !== undefined ? (clean(body.bizNo, 20).replace(/[^0-9-]/g, '') || null) : before.biz_no,
        ceo_name: body.ceoName !== undefined ? (clean(body.ceoName, 50) || null) : before.ceo_name,
      };
      if (!next.name) return send(400, { error: '법인 이름을 입력하세요.' });
      await pool.query('UPDATE hub.legal_entities SET name=$2, biz_no=$3, ceo_name=$4, updated_at=now() WHERE id=$1::uuid', [entityMatch[1], next.name, next.biz_no, next.ceo_name]);
      await audit({ action: 'org_entity_updated', ...actorOf(user), targetType: 'legal_entity', targetId: entityMatch[1], before, after: next, ip });
      return send(200, { ok: true });
    }

    const unitMatch = pathname.match(/^\/api\/hub\/org\/units\/([a-z][a-z0-9_]{1,30})$/);
    if (unitMatch && req.method === 'PATCH') {
      if (!user.isOwner) return send(403, { error: '사업 설정은 대표 계정만 바꿀 수 있어요.' });
      const body = await readJson(req).catch(() => ({}));
      const before = (await pool.query('SELECT name, legal_entity_id::text AS legal_entity_id, status, service_url FROM hub.business_units WHERE code = $1', [unitMatch[1]])).rows[0];
      if (!before) return send(404, { error: '사업을 찾을 수 없어요.' });
      const next = { ...before };
      if (body.name !== undefined) next.name = clean(body.name, 100);
      if (body.legalEntityId !== undefined) next.legal_entity_id = body.legalEntityId ? clean(body.legalEntityId, 36) : null;
      if (body.status !== undefined) next.status = clean(body.status, 10);
      if (body.serviceUrl !== undefined) next.service_url = body.serviceUrl ? clean(body.serviceUrl, 300) : null;
      if (!next.name) return send(400, { error: '사업 이름을 입력하세요.' });
      if (!['active', 'paused', 'closed'].includes(next.status)) return send(400, { error: '상태는 운영 중·중지·종료 중 하나예요.' });
      if (next.legal_entity_id && !UUID_RE.test(next.legal_entity_id)) return send(400, { error: '법인을 다시 골라 주세요.' });
      if (next.service_url && !isAllowedRedirectUri(next.service_url)) return send(400, { error: '서비스 주소는 https:// 로 시작해야 해요.' });
      if (unitMatch[1] === 'ad' && next.status !== 'active') return send(400, { error: 'HOWTOM AD(유니버스 본체)는 중지할 수 없어요.' });
      await pool.query('UPDATE hub.business_units SET name=$2, legal_entity_id=$3::uuid, status=$4, service_url=$5, updated_at=now() WHERE code=$1',
        [unitMatch[1], next.name, next.legal_entity_id, next.status, next.service_url]);
      await audit({ action: 'org_unit_updated', unitCode: unitMatch[1], ...actorOf(user), targetType: 'business_unit', targetId: unitMatch[1], before, after: next, ip });
      return send(200, { ok: true });
    }

    if (pathname === '/api/hub/org/departments' && req.method === 'POST') {
      if (!canManageMembers(user)) return send(403, { error: '팀원 관리 권한이 필요해요.' });
      const body = await readJson(req).catch(() => ({}));
      const name = clean(body.name, 100);
      if (!name) return send(400, { error: '부서 이름을 입력하세요.' });
      const parentId = body.parentId ? clean(body.parentId, 36) : null;
      if (parentId && !UUID_RE.test(parentId)) return send(400, { error: '상위 부서를 다시 골라 주세요.' });
      const row = (await pool.query('INSERT INTO hub.departments (name, parent_id, sort_order) VALUES ($1, $2::uuid, $3) RETURNING id::text AS id',
        [name, parentId, Number.isFinite(Number(body.sortOrder)) ? Math.trunc(Number(body.sortOrder)) : 0])).rows[0];
      await audit({ action: 'org_department_created', ...actorOf(user), targetType: 'department', targetId: row.id, after: { name, parent_id: parentId }, ip, meta: { name } });
      return send(201, { id: row.id });
    }
    const deptMatch = pathname.match(/^\/api\/hub\/org\/departments\/([0-9a-f-]{36})$/i);
    if (deptMatch && req.method === 'PATCH') {
      if (!canManageMembers(user)) return send(403, { error: '팀원 관리 권한이 필요해요.' });
      const body = await readJson(req).catch(() => ({}));
      const before = (await pool.query('SELECT name, parent_id::text AS parent_id, head_user_id::text AS head_user_id, sort_order, archived_at FROM hub.departments WHERE id = $1::uuid', [deptMatch[1]])).rows[0];
      if (!before) return send(404, { error: '부서를 찾을 수 없어요.' });
      const next = { ...before };
      if (body.name !== undefined) next.name = clean(body.name, 100);
      if (body.parentId !== undefined) next.parent_id = body.parentId ? clean(body.parentId, 36) : null;
      if (body.headUserId !== undefined) next.head_user_id = body.headUserId ? clean(body.headUserId, 36) : null;
      if (body.sortOrder !== undefined) next.sort_order = Math.trunc(Number(body.sortOrder) || 0);
      if (body.archived !== undefined) next.archived_at = body.archived ? (before.archived_at || new Date().toISOString()) : null;
      if (!next.name) return send(400, { error: '부서 이름을 입력하세요.' });
      if ((next.parent_id && !UUID_RE.test(next.parent_id)) || (next.head_user_id && !UUID_RE.test(next.head_user_id))) return send(400, { error: '고른 값이 올바르지 않아요.' });
      if (next.parent_id === deptMatch[1]) return send(400, { error: '자기 자신을 상위 부서로 고를 수 없어요.' });
      if (next.parent_id) {
        // 하위 부서를 상위로 고르면 고리가 생깁니다.
        const loop = await pool.query(`WITH RECURSIVE up AS (SELECT id, parent_id FROM hub.departments WHERE id = $1::uuid
                                          UNION ALL SELECT d.id, d.parent_id FROM hub.departments d JOIN up ON d.id = up.parent_id)
                                        SELECT 1 FROM up WHERE id = $2::uuid LIMIT 1`, [next.parent_id, deptMatch[1]]);
        if (loop.rows.length) return send(400, { error: '하위 부서를 상위 부서로 고를 수 없어요.' });
      }
      await pool.query('UPDATE hub.departments SET name=$2, parent_id=$3::uuid, head_user_id=$4::uuid, sort_order=$5, archived_at=$6, updated_at=now() WHERE id=$1::uuid',
        [deptMatch[1], next.name, next.parent_id, next.head_user_id, next.sort_order, next.archived_at]);
      await audit({ action: 'org_department_updated', ...actorOf(user), targetType: 'department', targetId: deptMatch[1], before, after: next, ip, meta: { name: next.name } });
      return send(200, { ok: true });
    }

    // ── 직원별 사업 권한·인사 정보 ────────────────────────────────────
    if (pathname === '/api/hub/members' && req.method === 'GET') {
      if (!canManageMembers(user)) return send(403, { error: '팀원 관리 권한이 필요해요.' });
      const rows = await pool.query(
        `SELECT u.id::text AS id, u.name, u.email, u.title, u.status,
                p.department_id::text AS department_id, p.employee_no, to_char(p.hired_on, 'YYYY-MM-DD') AS hired_on, COALESCE(p.employment_status, 'active') AS employment_status,
                COALESCE((SELECT json_agg(json_build_object('code', m.unit_code, 'role', m.role) ORDER BY m.unit_code) FROM hub.unit_memberships m WHERE m.user_id = u.id), '[]') AS units
           FROM public.app_users u LEFT JOIN hub.staff_profiles p ON p.user_id = u.id
          WHERE u.is_advertiser_account = false AND to_jsonb(u)->>'rentcar_partner_id' IS NULL
          ORDER BY (u.status = 'active') DESC, u.name NULLS LAST, u.email`);
      return send(200, { items: rows.rows });
    }

    const memberUnitsMatch = pathname.match(/^\/api\/hub\/members\/([0-9a-f-]{36})\/units$/i);
    if (memberUnitsMatch && req.method === 'PUT') {
      if (!canManageMembers(user)) return send(403, { error: '팀원 관리 권한이 필요해요.' });
      const targetId = memberUnitsMatch[1];
      const target = (await pool.query(`SELECT id, name, is_advertiser_account FROM public.app_users u WHERE u.id = $1::uuid AND to_jsonb(u)->>'rentcar_partner_id' IS NULL`, [targetId])).rows[0];
      if (!target || target.is_advertiser_account) return send(404, { error: '회사 직원 계정을 찾을 수 없어요.' });
      const known = (await pool.query('SELECT code FROM hub.business_units')).rows.map(r => r.code);
      const body = await readJson(req).catch(() => ({}));
      const norm = normalizeUnitGrants(body.units, known);
      if (norm.error) return send(400, { error: norm.error });
      const client = await pool.connect();
      let before;
      try {
        await client.query('BEGIN');
        before = (await client.query('SELECT unit_code AS code, role FROM hub.unit_memberships WHERE user_id = $1::uuid ORDER BY unit_code FOR UPDATE', [targetId])).rows;
        const diff = diffUnitGrants(before, norm.grants);
        if (!diff.same) {
          await client.query('DELETE FROM hub.unit_memberships WHERE user_id = $1::uuid AND NOT (unit_code = ANY($2::text[]))', [targetId, norm.grants.map(g => g.code)]);
          for (const g of norm.grants) {
            await client.query(
              `INSERT INTO hub.unit_memberships (user_id, unit_code, role, granted_by) VALUES ($1::uuid, $2, $3, $4)
               ON CONFLICT (user_id, unit_code) DO UPDATE SET role = EXCLUDED.role, granted_by = EXCLUDED.granted_by, updated_at = now()
               WHERE hub.unit_memberships.role IS DISTINCT FROM EXCLUDED.role`,
              [targetId, g.code, g.role, actorOf(user).actorKey]);
          }
        }
        await client.query('COMMIT');
        if (!diff.same) {
          await audit({ action: 'unit_access_changed', ...actorOf(user), targetType: 'user', targetId, before, after: norm.grants, ip, meta: { name: target.name, added: diff.added, removed: diff.removed, changed: diff.changed } });
          addLog({ action: 'unit_access_changed', targetUserId: targetId, targetName: target.name, actorId: actorOf(user).actorKey, actorName: actorOf(user).actorName, added: diff.added.map(g => g.code), removed: diff.removed.map(g => g.code) });
        }
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
      return send(200, { ok: true, units: norm.grants });
    }

    const memberProfileMatch = pathname.match(/^\/api\/hub\/members\/([0-9a-f-]{36})\/profile$/i);
    if (memberProfileMatch && req.method === 'PUT') {
      if (!canManageMembers(user)) return send(403, { error: '팀원 관리 권한이 필요해요.' });
      const targetId = memberProfileMatch[1];
      const target = (await pool.query('SELECT id, name, status, is_advertiser_account, is_owner FROM public.app_users WHERE id = $1::uuid', [targetId])).rows[0];
      if (!target || target.is_advertiser_account) return send(404, { error: '회사 직원 계정을 찾을 수 없어요.' });
      const body = await readJson(req).catch(() => ({}));
      const before = (await pool.query(`SELECT department_id::text AS department_id, employee_no, to_char(hired_on, 'YYYY-MM-DD') AS hired_on, employment_status FROM hub.staff_profiles WHERE user_id = $1::uuid`, [targetId])).rows[0]
        || { department_id: null, employee_no: null, hired_on: null, employment_status: 'active' };
      const next = { ...before };
      if (body.departmentId !== undefined) next.department_id = body.departmentId ? clean(body.departmentId, 36) : null;
      if (body.employeeNo !== undefined) next.employee_no = clean(body.employeeNo, 30) || null;
      if (body.hiredOn !== undefined) next.hired_on = body.hiredOn ? clean(body.hiredOn, 10) : null;
      if (body.employmentStatus !== undefined) next.employment_status = clean(body.employmentStatus, 10);
      if (next.department_id && !UUID_RE.test(next.department_id)) return send(400, { error: '부서를 다시 골라 주세요.' });
      if (next.hired_on && !/^\d{4}-\d{2}-\d{2}$/.test(next.hired_on)) return send(400, { error: '입사일은 YYYY-MM-DD 형식이에요.' });
      if (!EMPLOYMENT.includes(next.employment_status)) return send(400, { error: '재직 상태는 재직·휴직·퇴사 중 하나예요.' });
      const leaving = next.employment_status === 'left' && before.employment_status !== 'left';
      if (leaving && (String(user.id) === targetId || target.is_owner)) return send(400, { error: '이 계정은 여기서 퇴사 처리할 수 없어요.' });
      try {
        await pool.query(
          `INSERT INTO hub.staff_profiles (user_id, department_id, employee_no, hired_on, employment_status, updated_by) VALUES ($1::uuid,$2::uuid,$3,$4::date,$5,$6)
           ON CONFLICT (user_id) DO UPDATE SET department_id=EXCLUDED.department_id, employee_no=EXCLUDED.employee_no, hired_on=EXCLUDED.hired_on,
             employment_status=EXCLUDED.employment_status, updated_by=EXCLUDED.updated_by, updated_at=now()`,
          [targetId, next.department_id, next.employee_no, next.hired_on, next.employment_status, actorOf(user).actorKey]);
      } catch (error) {
        if (error?.code === '23505') return send(409, { error: '같은 사번을 쓰는 직원이 있어요.' });
        if (error?.code === '23503') return send(400, { error: '부서를 찾을 수 없어요.' });
        throw error;
      }
      // 퇴사 처리: 계정을 사용 중지하고 그 순간까지의 로그인을 모두 끊습니다(유니버스·콘텐츠제작소·자사몰 관리자 모두).
      if (leaving) {
        await pool.query(`UPDATE public.app_users SET status = 'disabled', session_revoked_at = now(), updated_at = now() WHERE id = $1::uuid AND is_owner = false`, [targetId]);
        addLog({ action: 'user_disabled', targetUserId: targetId, actorId: actorOf(user).actorKey, actorName: actorOf(user).actorName, via: 'employment_left' });
      }
      await audit({ action: 'staff_profile_updated', ...actorOf(user), targetType: 'user', targetId, before, after: next, ip, meta: { name: target.name, leaving } });
      return send(200, { ok: true, disabled: leaving });
    }

    if (pathname === '/api/hub/audit' && req.method === 'GET') {
      if (!canSeeAudit(user)) return send(403, { error: '감사 기록은 대표·시스템 관리자만 볼 수 있어요.' });
      const q = new URL(req.url, 'http://x').searchParams;
      const { sql, params } = buildAuditQuery({ beforeId: q.get('before'), action: q.get('action'), targetId: q.get('target'), limit: q.get('limit') || AUDIT_PAGE_SIZE });
      const rows = await pool.query(sql, params);
      return send(200, { items: rows.rows, nextBefore: rows.rows.length ? rows.rows[rows.rows.length - 1].id : null });
    }

    return send(404, { error: '없는 주소예요.' });
  }

  return { state, handle, handlePublic, unitsFor, hasUnit, markReady, markFailed, syncServiceClients, audit, sessionEnded, endSession };
}
