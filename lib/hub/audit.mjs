/**
 * lib/hub/audit.mjs – 통합 감사 기록(hub.audit_events)
 *
 * - 로그인·로그아웃시키기·계정 상태·역할·담당 범위·사업 권한·조직 변경을 남깁니다.
 * - 표는 추가만 됩니다(수정·삭제는 DB 트리거가 막음).
 * - 기록 실패가 원래 작업을 막지 않습니다(경고만 남김).
 * - 기존 '접속·보안 기록'(activity_logs)은 그대로 두고, 그중 권한·로그인 관련만 여기에도 같이 씁니다.
 */

/** activity_logs 의 action 중 감사 기록에도 남길 것과, 대상 종류 */
export const AUDIT_FROM_LOG = {
  login_success: 'user', login_failed: 'user', logout: 'user', sessions_revoked: 'user', user_disabled: 'user', user_enabled: 'user',
  user_deleted: 'user', user_scope_changed: 'user', user_roles_changed: 'user', password_changed: 'user', password_change_failed: 'user',
  password_reset_requested: 'user', invite_created: 'user', invite_reissued: 'user', invite_accepted: 'user',
  signup_requested: 'user', signup_approved: 'user', signup_rejected: 'user',
  kakao_login_linked: 'user', kakao_login_unlinked: 'user', google_login_linked: 'user', google_login_unlinked: 'user', google_only_enabled: 'user', google_only_disabled: 'user', claude_connected: 'user', claude_disconnected: 'user',
  role_created: 'role', role_updated: 'role', role_deleted: 'role',
  advertiser_account_password_reset: 'user', rentcar_account_created: 'user',
};

const clip = (v, max) => (v === undefined || v === null || v === '' ? null : String(v).slice(0, max));

/** addLog 한 줄을 감사 기록 한 줄로 바꿉니다. 대상이 아니면 null. */
export function auditFromLog(entry) {
  const action = entry?.action;
  if (!action || !Object.prototype.hasOwnProperty.call(AUDIT_FROM_LOG, action)) return null;
  const { action: _a, ip, actorId, actorName, targetUserId, roleId, before, after, ...rest } = entry;
  const targetType = AUDIT_FROM_LOG[action];
  const targetId = targetType === 'role' ? (roleId ?? targetUserId) : (targetUserId ?? entry.email ?? null);
  const meta = {};
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined || typeof v === 'function') continue;
    // 비밀번호·토큰 같은 값은 애초에 addLog에 넣지 않지만, 혹시 몰라 이름으로 한 번 더 거릅니다.
    if (/pass|secret|token|hash/i.test(k)) continue;
    meta[k] = v;
  }
  return {
    action,
    actorKey: clip(actorId, 100),
    actorName: clip(actorName, 100),
    unitCode: clip(entry.unitCode, 40),
    targetType,
    targetId: clip(targetId, 100),
    before: before === undefined ? null : before,
    after: after === undefined ? null : after,
    ip: clip(ip, 100),
    userAgent: null,
    meta,
  };
}

export async function writeAudit(pool, ev, log = console) {
  if (!pool || !ev?.action) return false;
  try {
    await pool.query(
      `INSERT INTO hub.audit_events (actor_key, actor_name, unit_code, action, target_type, target_id, before, after, ip, user_agent, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [clip(ev.actorKey, 100), clip(ev.actorName, 100), clip(ev.unitCode, 40), clip(ev.action, 80), clip(ev.targetType, 40), clip(ev.targetId, 100),
        ev.before == null ? null : JSON.stringify(ev.before), ev.after == null ? null : JSON.stringify(ev.after),
        clip(ev.ip, 100), clip(ev.userAgent, 300), JSON.stringify(ev.meta || {})]);
    return true;
  } catch (error) {
    // hub 표가 아직 없으면(마이그레이션 전) 조용히 넘어갑니다.
    if (error?.code !== '42P01' && error?.code !== '3F000') log.warn?.('[hub 감사 기록] 저장 실패:', error?.message || error);
    return false;
  }
}

export const AUDIT_PAGE_SIZE = 100;

/** 감사 기록 조회 조건(순수 함수) */
export function buildAuditQuery({ beforeId, action, targetId, limit } = {}) {
  const where = []; const params = [];
  if (beforeId && /^\d{1,18}$/.test(String(beforeId))) { params.push(String(beforeId)); where.push(`id < $${params.length}::bigint`); }
  if (action && /^[a-z_]{2,80}$/.test(String(action))) { params.push(String(action)); where.push(`action = $${params.length}`); }
  if (targetId && String(targetId).length <= 100) { params.push(String(targetId)); where.push(`target_id = $${params.length}`); }
  const n = Math.min(Math.max(Number(limit) || AUDIT_PAGE_SIZE, 1), 500);
  params.push(n);
  return {
    sql: `SELECT id::text AS id, at, actor_key, actor_name, unit_code, action, target_type, target_id, before, after, ip, meta
            FROM hub.audit_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY hub.audit_events.id DESC LIMIT $${params.length}`,
    params,
  };
}
