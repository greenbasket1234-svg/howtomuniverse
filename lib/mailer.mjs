// 유니버스 메일 보내기(보내기 전용).
//
// - 발송 서비스: Resend(https://resend.com) HTTP API. 키가 없으면 아무것도 보내지 않습니다.
//   Railway 환경변수: RESEND_API_KEY, MAIL_FROM(예: "하우투엠 <no-reply@mail.howtom.co.kr>"),
//   MAIL_REPLY_TO(답장 받을 주소, 선택). 예전 이름 INVITE_MAIL_FROM도 MAIL_FROM 대신 읽습니다.
// - 모든 메일은 mail_outbox에 한 줄씩 남깁니다(받는 사람, 종류, 상태, 실패 사유, 발송 서비스 id).
// - 중복 발송 막기: (tenant_id, dedupe_key)가 같으면 두 번째는 넣지 않습니다. 같은 행을 두 곳에서
//   동시에 보내려 해도 status를 'sending'으로 바꾼 한 곳만 보냅니다. Resend에도 행 id를
//   Idempotency-Key로 넘겨서, 보낸 직후 서버가 죽어 다시 보내도 한 번만 나갑니다.
// - 재시도: 네트워크 오류·429·5xx만 1분, 5분 뒤 다시(최대 3번). 주소가 틀린 것 같은 4xx는 바로 실패.
// - 알림 메일(승인 요청·공유 자료)은 광고주별 '메일 알림' 스위치와 주소별 수신 거부를 따릅니다.
//   초대 메일은 직원이 직접 누른 1회성 메일이라 스위치와 상관없이 보냅니다.
// - 초대 메일에는 1회용 링크가 들어 있어서 본문을 DB에 저장하지 않습니다. 알림 메일 본문은
//   보내고 나면 지웁니다(제목은 남김). 실패한 알림은 '다시 보내기'를 위해 본문을 남겨 둡니다.
import crypto from 'node:crypto';

export const MAIL_KINDS = ['team_invite', 'advertiser_invite', 'account_issued', 'approval_request', 'asset_shared', 'test'];
export const MAIL_KIND_LABEL = {
  team_invite: '팀원 초대',
  advertiser_invite: '광고주 초대',
  account_issued: '계정 발급 안내',
  approval_request: '확인 요청 알림',
  asset_shared: '공유 자료 알림',
  test: '시험 메일',
};
/** 광고주 스위치·수신 거부를 따르는 알림 메일 */
export const NOTICE_KINDS = new Set(['approval_request', 'asset_shared']);
export const MAIL_STATUS_LABEL = { queued: '보내는 중', sending: '보내는 중', retry: '다시 보낼 예정', sent: '보냄', failed: '실패', skipped: '안 보냄' };
export const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000];
/** 관리자가 '다시 보내기'를 누르면 한 번 더 보낼 수 있게 합니다. */
export async function requeueMail(pool, tenantId, id) {
  const r = await pool.query(
    `UPDATE mail_outbox SET status='retry', attempts = LEAST(attempts, $3), manual_resends = manual_resends + 1, next_attempt_at = now(), updated_at = now()
      WHERE id = $1 AND tenant_id = $2 AND status IN ('retry','failed') AND (body_text IS NOT NULL OR body_html IS NOT NULL) RETURNING id`,
    [id, tenantId, MAX_ATTEMPTS - 1]);
  return Boolean(r.rows[0]);
}
/** 'sending'에서 이만큼 멈춰 있으면(서버가 보내는 도중 꺼짐) 다시 보낼 차례로 봅니다. */
export const STALE_SENDING_MS = 10 * 60_000;
export const MAIL_LOG_LIMIT = 200;

export const MAIL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS mail_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  kind TEXT NOT NULL,
  to_email TEXT NOT NULL,
  to_name TEXT,
  advertiser_id UUID,
  subject TEXT NOT NULL,
  body_text TEXT,
  body_html TEXT,
  unsub_url TEXT,
  dedupe_key TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INT NOT NULL DEFAULT 0,
  manual_resends INT NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  provider_id TEXT,
  created_by TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mail_outbox_dedupe ON mail_outbox(tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mail_outbox_tenant_created ON mail_outbox(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mail_outbox_due ON mail_outbox(status, next_attempt_at) WHERE status IN ('queued','retry','sending');
CREATE TABLE IF NOT EXISTS mail_suppressions (
  tenant_id UUID NOT NULL,
  email TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'unsubscribe',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, email)
);
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS mail_notices_enabled BOOLEAN NOT NULL DEFAULT true;
`;

export function normalizeMailEmail(value) {
  return String(value ?? '').trim().toLowerCase().slice(0, 254);
}
export function isValidMailEmail(value) {
  const v = normalizeMailEmail(value);
  return /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(v);
}

/** 발송 설정. 키와 보내는 주소가 둘 다 있어야 보냅니다. */
export function mailConfig(env = process.env) {
  const apiKey = String(env.RESEND_API_KEY || '').trim();
  const from = String(env.MAIL_FROM || env.INVITE_MAIL_FROM || '').trim();
  const replyTo = String(env.MAIL_REPLY_TO || '').trim();
  return { configured: Boolean(apiKey && from), apiKey, from, replyTo: replyTo && isValidMailEmail(replyTo) ? replyTo : '' };
}

/** 받는 사람 화면에 보여줄 설정 요약(키는 절대 내보내지 않음). */
export function mailStatusView(env = process.env) {
  const c = mailConfig(env);
  return { configured: c.configured, hasKey: Boolean(c.apiKey), from: c.from, replyTo: c.replyTo };
}

export function retryDelayMs(attemptsDone) {
  return RETRY_DELAYS_MS[Math.max(0, Math.min(attemptsDone - 1, RETRY_DELAYS_MS.length - 1))];
}

/** 발송 서비스 응답을 보고 다시 보낼지 정합니다. */
export function isRetryableStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

export function escapeMailHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── 수신 거부 링크 ──────────────────────────────────────────────
// 링크에는 "어떤 회사(tenant)의 어떤 주소"인지와 서명만 들어 있어요. 서명 키는 JWT_SECRET에서 따로 만듭니다.
function unsubKey(secret) {
  return crypto.createHmac('sha256', String(secret || '')).update('mail-unsubscribe-v1').digest();
}
function b64url(buf) { return Buffer.from(buf).toString('base64url'); }

export function unsubscribeToken(tenantId, email, secret) {
  if (!secret) return '';
  const payload = b64url(JSON.stringify({ t: String(tenantId), e: normalizeMailEmail(email) }));
  const sig = b64url(crypto.createHmac('sha256', unsubKey(secret)).update(payload).digest()).slice(0, 32);
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(token, secret) {
  if (!secret || typeof token !== 'string' || token.length > 600) return null;
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const expected = b64url(crypto.createHmac('sha256', unsubKey(secret)).update(payload).digest()).slice(0, 32);
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data.t !== 'string' || !isValidMailEmail(data.e)) return null;
    return { tenantId: data.t, email: normalizeMailEmail(data.e) };
  } catch { return null; }
}

export function unsubscribeUrl(baseUrl, tenantId, email, secret) {
  const token = unsubscribeToken(tenantId, email, secret);
  if (!token) return '';
  return `${String(baseUrl || '').replace(/\/+$/, '')}/mail/unsubscribe?t=${encodeURIComponent(token)}`;
}

// ── 메일 내용 ──────────────────────────────────────────────────
function footer({ companyName, unsubUrl }) {
  const company = companyName || 'HOWTOM';
  const text = `\n\n---\n이 메일은 ${company}의 HOWTOM 유니버스에서 보낸 업무 안내 메일입니다.` +
    (unsubUrl ? `\n이런 알림 메일을 그만 받으려면: ${unsubUrl}` : '');
  const html = `<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 12px"><p style="color:#6b7280;font-size:12px;line-height:1.6">이 메일은 ${escapeMailHtml(company)}의 HOWTOM 유니버스에서 보낸 업무 안내 메일입니다.` +
    (unsubUrl ? `<br><a href="${escapeMailHtml(unsubUrl)}" style="color:#6b7280">이런 알림 메일 그만 받기</a>` : '') + '</p>';
  return { text, html };
}

function wrapHtml(inner) {
  return `<div style="font-family:system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;line-height:1.7;color:#111;max-width:560px">${inner}</div>`;
}
function button(url, label) {
  return `<p><a href="${escapeMailHtml(url)}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#fff;border-radius:8px;text-decoration:none">${escapeMailHtml(label)}</a></p>`;
}

export function buildApprovalRequestEmail({ companyName, advertiserName, targetLabel, title, note, requesterName, url, unsubUrl }) {
  const company = companyName || 'HOWTOM';
  const what = targetLabel || '자료';
  const subject = `[${company}] 확인 요청: ${String(title || '').slice(0, 80)}`;
  const by = requesterName ? `${requesterName}님이 ` : '';
  const f = footer({ companyName: company, unsubUrl });
  const text = `안녕하세요${advertiserName ? `, ${advertiserName} 담당자님` : ''}.\n\n${by}${what} 확인을 요청했습니다.\n\n제목: ${title}` +
    (note ? `\n메모: ${note}` : '') +
    `\n\n아래 링크에서 내용을 보고 승인하거나 수정 요청을 남길 수 있어요.\n${url}` + f.text;
  const html = wrapHtml(
    `<p>안녕하세요${advertiserName ? `, ${escapeMailHtml(advertiserName)} 담당자님` : ''}.</p>` +
    `<p>${escapeMailHtml(by)}${escapeMailHtml(what)} 확인을 요청했습니다.</p>` +
    `<p style="background:#f9fafb;border-radius:8px;padding:12px 14px"><b>${escapeMailHtml(title)}</b>` +
    (note ? `<br><span style="color:#374151;white-space:pre-line">${escapeMailHtml(note)}</span>` : '') + '</p>' +
    `<p>아래 버튼을 눌러 내용을 보고 승인하거나 수정 요청을 남길 수 있어요.</p>` + button(url, '확인 요청 보기') + f.html,
  );
  return { subject, text, html };
}

export function buildAssetSharedEmail({ companyName, advertiserName, assetName, assetTypeLabel, sharerName, url, unsubUrl }) {
  const company = companyName || 'HOWTOM';
  const subject = `[${company}] 새 공유 자료: ${String(assetName || '자료').slice(0, 80)}`;
  const by = sharerName ? `${sharerName}님이 ` : '';
  const kind = assetTypeLabel ? ` (${assetTypeLabel})` : '';
  const f = footer({ companyName: company, unsubUrl });
  const text = `안녕하세요${advertiserName ? `, ${advertiserName} 담당자님` : ''}.\n\n${by}새 자료를 공유했습니다.\n\n자료: ${assetName}${kind}\n\n아래 링크에서 보고 내려받을 수 있어요.\n${url}` + f.text;
  const html = wrapHtml(
    `<p>안녕하세요${advertiserName ? `, ${escapeMailHtml(advertiserName)} 담당자님` : ''}.</p>` +
    `<p>${escapeMailHtml(by)}새 자료를 공유했습니다.</p>` +
    `<p style="background:#f9fafb;border-radius:8px;padding:12px 14px"><b>${escapeMailHtml(assetName)}</b>${escapeMailHtml(kind)}</p>` +
    `<p>아래 버튼을 눌러 보고 내려받을 수 있어요.</p>` + button(url, '공유 자료 보기') + f.html,
  );
  return { subject, text, html };
}

/** 로그인 계정을 발급했을 때 보내는 안내. 비밀번호는 절대 넣지 않아요(담당자가 따로 전달). */
export function buildAccountIssuedEmail({ companyName, name, email, loginUrl, issuerName }) {
  const company = companyName || 'HOWTOM';
  const subject = `[${company}] HOWTOM 유니버스 로그인 계정이 만들어졌어요`;
  const by = issuerName ? `${issuerName}님이 ` : '';
  const text = `안녕하세요${name ? `, ${name}님` : ''}.\n\n${by}${company}의 HOWTOM 유니버스 로그인 계정을 만들었습니다.\n\n로그인 아이디: ${email}\n로그인 주소: ${loginUrl}\n\n처음 비밀번호는 보안을 위해 메일에 넣지 않았어요. 담당자에게 따로 받아 로그인한 뒤 바로 바꿔 주세요.\n요청한 적이 없다면 이 메일을 무시해 주세요.`;
  const html = wrapHtml(
    `<p>안녕하세요${name ? `, ${escapeMailHtml(name)}님` : ''}.</p><p>${escapeMailHtml(by)}${escapeMailHtml(company)}의 HOWTOM 유니버스 로그인 계정을 만들었습니다.</p>` +
    `<p style="background:#f9fafb;border-radius:8px;padding:12px 14px">로그인 아이디: <b>${escapeMailHtml(email)}</b></p>` + button(loginUrl, '유니버스 로그인하기') +
    `<p style="color:#374151">처음 비밀번호는 보안을 위해 메일에 넣지 않았어요. 담당자에게 따로 받아 로그인한 뒤 바로 바꿔 주세요.</p><p style="color:#6b7280;font-size:13px">요청한 적이 없다면 이 메일을 무시해 주세요.</p>`,
  );
  return { subject, text, html };
}

export function buildTestEmail({ companyName, requesterName }) {
  const company = companyName || 'HOWTOM';
  const subject = `[${company}] 유니버스 메일 발송 시험`;
  const text = `${requesterName ? `${requesterName}님, ` : ''}유니버스 메일 발송 설정이 잘 됐어요.\n이 메일이 받은편지함에 왔다면 광고주 초대·알림 메일도 같은 주소로 나갑니다.\n스팸함에 들어갔다면 DNS(SPF·DKIM) 설정을 다시 확인해 주세요.`;
  const html = wrapHtml(`<p>${escapeMailHtml(requesterName ? `${requesterName}님, ` : '')}유니버스 메일 발송 설정이 잘 됐어요.</p><p>이 메일이 받은편지함에 왔다면 광고주 초대·알림 메일도 같은 주소로 나갑니다.<br>스팸함에 들어갔다면 DNS(SPF·DKIM) 설정을 다시 확인해 주세요.</p>`);
  return { subject, text, html };
}

// ── Resend 호출 ─────────────────────────────────────────────────
/**
 * 메일 한 통을 Resend로 보냅니다. 예외를 던지지 않고 결과만 돌려줘요.
 * @returns {{ ok: boolean, retryable?: boolean, providerId?: string, error?: string }}
 */
export async function resendSend({ to, subject, text, html, idempotencyKey, unsubUrl }, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = mailConfig(env);
  if (!cfg.configured) return { ok: false, retryable: false, error: 'not_configured' };
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` };
  if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 256);
  const payload = { from: cfg.from, to: [to], subject, text, html };
  if (cfg.replyTo) payload.reply_to = cfg.replyTo;
  if (unsubUrl) payload.headers = { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
  try {
    // RESEND_API_BASE는 로컬 시험용(가짜 발송 서버)이에요. 운영에서는 넣지 않아요.
    const base = String(env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/+$/, '');
    const res = await fetchImpl(`${base}/emails`, { method: 'POST', headers, body: JSON.stringify(payload) });
    const body = await res.text().catch(() => '');
    if (!res.ok) return { ok: false, retryable: isRetryableStatus(res.status), error: `http_${res.status} ${body.slice(0, 280)}`.trim() };
    let providerId = '';
    try { providerId = String(JSON.parse(body)?.id || ''); } catch { providerId = ''; }
    return { ok: true, providerId };
  } catch (error) {
    return { ok: false, retryable: true, error: `network ${String(error?.message || error).slice(0, 280)}` };
  }
}

// ── 발송 기록(DB) ───────────────────────────────────────────────
export async function ensureMailTables(pool) {
  await pool.query(MAIL_SCHEMA_SQL);
}

export async function isSuppressed(pool, tenantId, email) {
  const r = await pool.query('SELECT 1 FROM mail_suppressions WHERE tenant_id = $1 AND email = $2', [tenantId, normalizeMailEmail(email)]);
  return r.rows.length > 0;
}

export async function suppressEmail(pool, tenantId, email, reason = 'unsubscribe') {
  await pool.query(
    `INSERT INTO mail_suppressions (tenant_id, email, reason) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, email) DO NOTHING`,
    [tenantId, normalizeMailEmail(email), reason]);
}

export async function unsuppressEmail(pool, tenantId, email) {
  await pool.query('DELETE FROM mail_suppressions WHERE tenant_id = $1 AND email = $2', [tenantId, normalizeMailEmail(email)]);
}

/**
 * 발송 기록에 한 줄 넣습니다. 같은 dedupe_key가 이미 있으면 넣지 않고 duplicate:true.
 * storeBody=false면 본문을 저장하지 않아요(초대 메일).
 */
export async function enqueueMail(pool, m) {
  const r = await pool.query(
    `INSERT INTO mail_outbox (tenant_id, kind, to_email, to_name, advertiser_id, subject, body_text, body_html, dedupe_key, status, created_by, created_by_name, unsub_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id`,
    [m.tenantId, m.kind, normalizeMailEmail(m.to), m.toName || null, m.advertiserId || null, String(m.subject || '').slice(0, 300),
      m.storeBody === false ? null : m.text || null, m.storeBody === false ? null : m.html || null,
      m.dedupeKey || null, m.status || 'queued', m.createdBy || null, m.createdByName || null, m.unsubUrl || null]);
  return r.rows[0] ? { id: r.rows[0].id, duplicate: false } : { id: null, duplicate: true };
}

/**
 * 보내는 방법(transport). send(m) → { ok, retryable?, unknown?, providerId?, error? }
 *  - ok: 보냄. retryable: 보내지 않은 게 확실해서 다시 보내도 됨(인증 실패, 429 등).
 *  - unknown: 나갔는지 모름(연결이 끊김 등). 같은 메일이 두 번 가지 않게 자동으로 다시 보내지 않아요.
 * send.idempotent가 true면(Resend: Idempotency-Key) 같은 키로 다시 보내도 한 통만 나가요.
 */
export function resendTransport({ env = process.env, fetchImpl = fetch } = {}) {
  if (!mailConfig(env).configured) return null;
  const send = m => resendSend(m, { env, fetchImpl });
  send.idempotent = true;
  send.via = 'resend';
  return send;
}

const UNKNOWN_NOTE = '나갔는지 확인하지 못했어요. 다시 보내기 전에 보내는 계정의 보낸편지함을 확인해 주세요.';

/**
 * 한 행을 보냅니다. 'queued'/'retry'(또는 멈춘 'sending')인 행만 'sending'으로 바꾼 뒤 보내서
 * 두 곳에서 동시에 불러도 한 번만 나갑니다. content를 주면 저장된 본문 대신 씁니다.
 */
export async function deliverMail(pool, id, { send = null, env = process.env, fetchImpl = fetch, content = null, force = false } = {}) {
  send = send || resendTransport({ env, fetchImpl });
  if (!send) return { claimed: false, reason: 'not_configured' };
  // 중복 방지 키가 없는 방법(Gmail)은 보내는 도중 멈춘 행을 다시 보내지 않아요(아래 processDueMail이 실패로 정리).
  const staleClause = send.idempotent ? `OR (status = 'sending' AND locked_at < now() - ($3::text || ' milliseconds')::interval)` : 'OR ($3::text IS NULL)';
  const claim = await pool.query(
    `UPDATE mail_outbox SET status = 'sending', attempts = attempts + 1, locked_at = now(), updated_at = now()
      WHERE id = $1 AND attempts < $2 AND (
        (status IN ('queued','retry') AND (${force ? 'true' : 'next_attempt_at IS NULL OR next_attempt_at <= now()'}))
        ${staleClause}
      ) RETURNING *`,
    [id, MAX_ATTEMPTS, String(STALE_SENDING_MS)]);
  const row = claim.rows[0];
  if (!row) return { claimed: false };
  const text = content?.text ?? row.body_text; const html = content?.html ?? row.body_html;
  const subject = content?.subject ?? row.subject;
  if (!text && !html) {
    await pool.query(`UPDATE mail_outbox SET status='failed', last_error=$2, locked_at=NULL, updated_at=now() WHERE id=$1`, [id, '본문이 없어 다시 보낼 수 없어요.']);
    return { claimed: true, ok: false, status: 'failed' };
  }
  let result;
  try {
    result = await send({ to: row.to_email, subject, text, html, idempotencyKey: `howtom-mail-${row.id}-${row.manual_resends || 0}`, unsubUrl: content?.unsubUrl ?? row.unsub_url ?? '' });
  } catch (error) {
    result = { ok: false, unknown: true, error: String(error?.message || error).slice(0, 300) };
  }
  if (result.ok) {
    await pool.query(`UPDATE mail_outbox SET status='sent', provider_id=$2, sent_at=now(), last_error=NULL, locked_at=NULL, body_text=NULL, body_html=NULL, updated_at=now() WHERE id=$1`, [id, result.providerId || null]);
    return { claimed: true, ok: true, status: 'sent' };
  }
  const canRetry = result.retryable && !result.unknown && row.attempts < MAX_ATTEMPTS && Boolean(row.body_text || row.body_html);
  if (canRetry) {
    await pool.query(`UPDATE mail_outbox SET status='retry', last_error=$2, next_attempt_at=now() + ($3::text || ' milliseconds')::interval, locked_at=NULL, updated_at=now() WHERE id=$1`,
      [id, String(result.error || '').slice(0, 500), String(retryDelayMs(row.attempts))]);
    return { claimed: true, ok: false, status: 'retry', error: result.error };
  }
  // 실패한 알림 메일은 본문을 남겨 두어 관리자가 '다시 보내기'를 누를 수 있게 해요.
  const note = result.unknown && !send.idempotent ? `${UNKNOWN_NOTE} (${String(result.error || '').slice(0, 200)})` : String(result.error || '');
  await pool.query(`UPDATE mail_outbox SET status='failed', last_error=$2, locked_at=NULL, updated_at=now() WHERE id=$1`, [id, note.slice(0, 500)]);
  return { claimed: true, ok: false, status: 'failed', error: note };
}

/**
 * 초대 메일처럼 본문을 DB에 두면 안 되는 메일을 바로 보냅니다. 기록은 남기되 본문은 저장하지 않아요.
 * 보내지 않은 게 확실한 실패(retryable)면 그 자리에서 한 번 더 보냅니다. 나갔는지 모르는 실패는 다시 보내지 않아요.
 * @returns {{ sent: boolean, reason?: string, id?: string, error?: string }}
 */
export async function sendDirectMail(pool, m, { send = null, env = process.env, fetchImpl = fetch, retryPauseMs = 1500 } = {}) {
  send = send || resendTransport({ env, fetchImpl });
  if (!send) return { sent: false, reason: 'not_configured' };
  if (!isValidMailEmail(m.to)) return { sent: false, reason: 'invalid_email' };
  const { id } = await enqueueMail(pool, { ...m, storeBody: false, status: 'sending', dedupeKey: null });
  await pool.query('UPDATE mail_outbox SET attempts = 1, locked_at = now() WHERE id = $1', [id]);
  const once = async () => {
    try { return await send({ to: m.to, subject: m.subject, text: m.text, html: m.html, idempotencyKey: `howtom-mail-${id}-0`, unsubUrl: m.unsubUrl || '' }); }
    catch (error) { return { ok: false, unknown: true, error: String(error?.message || error).slice(0, 300) }; }
  };
  let result = await once();
  let attempts = 1;
  if (!result.ok && result.retryable && !result.unknown) {
    await new Promise(r => setTimeout(r, retryPauseMs));
    result = await once(); attempts = 2;
  }
  if (result.ok) {
    await pool.query(`UPDATE mail_outbox SET status='sent', attempts=$2, provider_id=$3, sent_at=now(), locked_at=NULL, updated_at=now() WHERE id=$1`, [id, attempts, result.providerId || null]);
    return { sent: true, id };
  }
  const note = result.unknown && !send.idempotent ? `${UNKNOWN_NOTE} (${String(result.error || '').slice(0, 200)})` : String(result.error || '');
  await pool.query(`UPDATE mail_outbox SET status='failed', attempts=$2, last_error=$3, locked_at=NULL, updated_at=now() WHERE id=$1`, [id, attempts, note.slice(0, 500)]);
  return { sent: false, reason: result.unknown ? 'unknown' : String(result.error || 'failed').split(' ')[0], id, error: note };
}

/** 보낼 차례가 된 행들을 보냅니다(주기 작업). */
export async function processDueMail(pool, { send = null, env = process.env, fetchImpl = fetch, limit = 20 } = {}) {
  send = send || resendTransport({ env, fetchImpl });
  if (!send) return { processed: 0 };
  const staleOk = send.idempotent ? `OR (status = 'sending' AND locked_at < now() - ($2::text || ' milliseconds')::interval)` : 'OR ($2::text IS NULL)';
  const due = await pool.query(
    `SELECT id FROM mail_outbox
      WHERE attempts < $1 AND (
        (status IN ('queued','retry') AND (next_attempt_at IS NULL OR next_attempt_at <= now()))
        ${staleOk}
      ) AND (body_text IS NOT NULL OR body_html IS NOT NULL)
      ORDER BY created_at LIMIT $3`,
    [MAX_ATTEMPTS, String(STALE_SENDING_MS), limit]);
  let processed = 0;
  for (const { id } of due.rows) { const r = await deliverMail(pool, id, { send }); if (r.claimed) processed++; }
  // 보내는 도중 서버가 다시 시작돼 멈춘 행: 중복 방지 키가 없는 방법이면 다시 보내지 않고 실패로 정리해요(본문이 있으면 '다시 보내기' 가능).
  // 본문 없는 행(초대 메일)은 방법과 상관없이 실패로 정리합니다. 직원이 링크를 다시 만들면 돼요.
  await pool.query(
    `UPDATE mail_outbox SET status='failed', last_error=$2, locked_at=NULL, updated_at=now()
      WHERE updated_at < now() - ($1::text || ' milliseconds')::interval AND (
        (status = 'sending' AND ($3::boolean = false OR (body_text IS NULL AND body_html IS NULL)))
        OR (status IN ('retry','queued') AND body_text IS NULL AND body_html IS NULL)
      )`,
    [String(STALE_SENDING_MS), `보내는 도중 서버가 다시 시작돼 결과를 모릅니다. ${UNKNOWN_NOTE}`, Boolean(send.idempotent)]);
  return { processed };
}

export function mailRowToJson(row) {
  return {
    id: row.id,
    kind: row.kind,
    kindLabel: MAIL_KIND_LABEL[row.kind] || row.kind,
    to: row.to_email,
    toName: row.to_name || '',
    advertiserId: row.advertiser_id || null,
    advertiserName: row.advertiser_name || '',
    subject: row.subject,
    status: row.status,
    statusLabel: MAIL_STATUS_LABEL[row.status] || row.status,
    attempts: row.attempts,
    lastError: row.last_error || '',
    createdAt: row.created_at,
    sentAt: row.sent_at,
    nextAttemptAt: row.next_attempt_at,
    createdByName: row.created_by_name || '',
    // 다시 보내기는 본문이 남아 있는(=알림 메일, 아직 끝나지 않은) 실패·재시도 행만 됩니다.
    canResend: (row.status === 'retry' || row.status === 'failed') && Boolean(row.has_body),
  };
}

/** 한 페이지 보기 좋게 다듬은 수신 거부 화면(HTML). */
export function unsubscribePage({ state, email, token }) {
  const esc = escapeMailHtml;
  const body = state === 'confirm'
    ? `<h1>알림 메일 그만 받기</h1><p><b>${esc(email)}</b> 주소로 오는 확인 요청·공유 자료 알림 메일을 그만 받을까요?</p><form method="post" action="/mail/unsubscribe?t=${encodeURIComponent(token)}"><button type="submit">그만 받기</button></form><p class="m">초대 메일처럼 직접 요청한 메일은 계속 갈 수 있어요.</p>`
    : state === 'done'
      ? `<h1>알림 메일을 껐어요</h1><p><b>${esc(email)}</b> 주소로 더 이상 알림 메일을 보내지 않아요. 다시 받으려면 담당자에게 말씀해 주세요.</p>`
      : `<h1>링크가 올바르지 않아요</h1><p>메일에 있는 링크를 그대로 열어 주세요. 계속 안 되면 담당자에게 말씀해 주세요.</p>`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>알림 메일 설정</title><style>body{font-family:system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;max-width:480px;margin:48px auto;padding:0 20px;color:#111;line-height:1.7}h1{font-size:20px}button{padding:10px 18px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font-size:15px;cursor:pointer}.m{color:#6b7280;font-size:13px}</style></head><body>${body}</body></html>`;
}
