// ============================================================
// 팀원 초대 (설정 > 회사·팀원·권한 > 팀원 관리)
// ------------------------------------------------------------
// - 관리자가 이메일·이름·역할·담당 광고주를 정해 초대하면 app_users에 status='invited'
//   계정이 생기고, 1회용 초대 링크가 만들어집니다(기본 7일 유효).
// - DB에는 링크 토큰의 SHA-256 해시만 저장합니다. 링크 원문은 만든 순간 관리자 화면에만
//   보이므로, 잃어버리면 "링크 다시 만들기"로 새로 만듭니다(이전 링크는 즉시 무효).
// - 초대받은 사람이 링크를 열어 비밀번호를 정하면 status='active'가 되고 바로 로그인할 수 있습니다.
// - 이메일 발송은 선택 사항입니다. Railway 환경변수 RESEND_API_KEY와 MAIL_FROM(예전 이름 INVITE_MAIL_FROM)을
//   넣으면 초대할 때 메일도 함께 보냅니다. 없으면 링크 복사만 됩니다.
// - 퇴사자: 사용 중지하면 그 즉시(다음 요청부터) 모든 로그인이 끊깁니다. session_revoked_at
//   이전에 발급된 토큰은 다시 켜도 쓸 수 없습니다.
// ============================================================
import crypto from 'node:crypto';

export const INVITE_VALID_DAYS = 7;
export const MANAGEABLE_STATUSES = ['active', 'disabled'];

/** 링크에 넣을 1회용 토큰(원문)과 DB에 저장할 해시를 만듭니다. */
export function createInviteToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: hashInviteToken(token) };
}

export function hashInviteToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

/** 토큰 모양이 맞는지(43자 base64url) 먼저 거릅니다. 이상한 값은 DB 조회 없이 거부합니다. */
export function looksLikeInviteToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

export function inviteExpiresAt(now = new Date(), days = INVITE_VALID_DAYS) {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * 초대 링크로 찾은 계정 행의 상태를 판정합니다.
 * @returns 'valid' | 'expired' | 'invalid'
 */
export function inviteState(row, now = new Date()) {
  if (!row || row.status !== 'invited' || !row.invite_token_hash) return 'invalid';
  const exp = row.invite_expires_at ? new Date(row.invite_expires_at) : null;
  if (!exp || Number.isNaN(exp.getTime()) || exp.getTime() <= now.getTime()) return 'expired';
  return 'valid';
}

/** 링크 경로. 토큰은 # 뒤에 두어 서버 접속 기록(URL 경로)에 남지 않게 합니다. */
export function invitePath(token) {
  return `/invite#t=${token}`;
}

export function inviteUrl(baseUrl, token) {
  return `${String(baseUrl || '').replace(/\/+$/, '')}${invitePath(token)}`;
}

/**
 * 관리자가 "사용 중지"하거나 비밀번호를 바꿔 로그인을 끊은 뒤에 발급된 토큰만 통과시킵니다.
 * revokedAt 이전(같은 초 포함)에 만들어진 토큰은 거부합니다.
 */
export function sessionRevoked(payload, revokedAt) {
  if (!revokedAt) return false;
  const revokedSec = Math.floor(new Date(revokedAt).getTime() / 1000);
  if (!Number.isFinite(revokedSec)) return false;
  const iat = typeof payload?.iat === 'number' ? payload.iat : 0;
  return iat <= revokedSec;
}

/** 초대 시 받은 광고주 범위를 정리합니다. null = 전체 광고주, 배열 = 그 광고주만. */
export function normalizeInviteScope(advertiserIds) {
  if (advertiserIds === null || advertiserIds === undefined) return null;
  if (!Array.isArray(advertiserIds)) return null;
  const ids = [...new Set(advertiserIds.map(x => String(x || '').trim()).filter(Boolean))];
  return ids.length ? ids : null;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function buildInviteEmail({ name, companyName, url, inviterName, days = INVITE_VALID_DAYS }) {
  const company = companyName || 'HOWTOM';
  const subject = `[${company}] HOWTOM 유니버스 팀원 초대`;
  const greet = name ? `${name}님, 안녕하세요.` : '안녕하세요.';
  const by = inviterName ? `${inviterName}님이 ` : '';
  const text = `${greet}\n\n${by}${company}의 HOWTOM 유니버스에 초대했습니다.\n아래 링크에서 비밀번호를 정하면 바로 로그인할 수 있어요. 링크는 ${days}일 동안 유효합니다.\n\n${url}\n\n본인이 요청하지 않은 초대라면 이 메일을 무시해 주세요.`;
  const html = `<div style="font-family:system-ui,sans-serif;line-height:1.7;color:#111"><p>${escapeHtml(greet)}</p><p>${escapeHtml(by)}${escapeHtml(company)}의 HOWTOM 유니버스에 초대했습니다.<br>아래 버튼을 눌러 비밀번호를 정하면 바로 로그인할 수 있어요. 링크는 ${days}일 동안 유효합니다.</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#fff;border-radius:8px;text-decoration:none">초대 수락하기</a></p><p style="color:#666;font-size:13px">본인이 요청하지 않은 초대라면 이 메일을 무시해 주세요.</p></div>`;
  return { subject, text, html };
}

/** 광고주 초대 메일: 광고주가 링크에서 자기 정보를 넣고 비밀번호를 정합니다. */
export function buildAdvertiserInviteEmail({ companyName, url, inviterName, days = INVITE_VALID_DAYS }) {
  const company = companyName || 'HOWTOM';
  const subject = `[${company}] 광고주 정보 입력 요청`;
  const by = inviterName ? `${inviterName}님이 ` : '';
  const text = `안녕하세요.\n\n${by}${company}의 HOWTOM 유니버스 광고주 등록을 요청했습니다.\n아래 링크에서 상호, 사업자등록번호, 담당자 연락처 등을 입력하고 비밀번호를 정하면 바로 로그인할 수 있어요. 링크는 ${days}일 동안 유효합니다.\n\n${url}\n\n요청받은 적이 없다면 이 메일을 무시해 주세요.`;
  const html = `<div style="font-family:system-ui,sans-serif;line-height:1.7;color:#111"><p>안녕하세요.</p><p>${escapeHtml(by)}${escapeHtml(company)}의 HOWTOM 유니버스 광고주 등록을 요청했습니다.<br>아래 버튼을 눌러 상호, 사업자등록번호, 담당자 연락처 등을 입력하고 비밀번호를 정하면 바로 로그인할 수 있어요. 링크는 ${days}일 동안 유효합니다.</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#fff;border-radius:8px;text-decoration:none">광고주 정보 입력하기</a></p><p style="color:#666;font-size:13px">요청받은 적이 없다면 이 메일을 무시해 주세요.</p></div>`;
  return { subject, text, html };
}

/** 초대 종류(팀원·광고주)에 맞는 제목과 내용 */
export function inviteEmailContent({ name, companyName, url, inviterName, kind = 'team' }) {
  return kind === 'advertiser'
    ? buildAdvertiserInviteEmail({ companyName, url, inviterName })
    : buildInviteEmail({ name, companyName, url, inviterName });
}

/** 메일 발송 설정이 있는지. 둘 다 있어야 보냅니다. */
export function inviteMailConfigured(env = process.env) {
  return Boolean(env.RESEND_API_KEY && (env.MAIL_FROM || env.INVITE_MAIL_FROM));
}

/**
 * Resend API로 초대 메일을 보냅니다. 설정이 없으면 보내지 않고 { sent:false, reason:'not_configured' }.
 * 실패해도 초대 자체는 유지되며, 관리자는 링크를 복사해 전달하면 됩니다.
 */
export async function sendInviteEmail({ to, ...invite }, { env = process.env, fetchImpl = fetch } = {}) {
  if (!inviteMailConfigured(env)) return { sent: false, reason: 'not_configured' };
  const { subject, text, html } = inviteEmailContent(invite);
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.RESEND_API_KEY}` },
      body: JSON.stringify({ from: env.MAIL_FROM || env.INVITE_MAIL_FROM, to: [to], subject, text, html }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { sent: false, reason: `http_${res.status}`, detail: body.slice(0, 300) };
    }
    return { sent: true };
  } catch (error) {
    return { sent: false, reason: 'network', detail: String(error?.message || error).slice(0, 300) };
  }
}
