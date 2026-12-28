// 회사 Google 계정(@howtom.co.kr)으로 유니버스·HQ에 로그인할 때 쓰는 순수 함수들.
//
//  - 회사 Google Workspace 계정만 받습니다. 개인 Gmail은 화면에서 골라도 서버에서 거부합니다(ID 토큰의 hd 확인).
//  - 직원과 대표만 씁니다. 광고주·하우투카 업체 계정은 지금처럼 아이디·비밀번호나 카카오로 로그인합니다.
//  - Google로 새 계정을 만들지 않습니다. 유니버스 계정의 이메일이 같으면 바로, 다르면 비밀번호를 한 번 확인하고 연결합니다.
//  - Google 토큰은 저장하지 않습니다. 메일·캘린더 권한도 요청하지 않습니다(openid, email만).
//
// 공식 문서: developers.google.com/identity/openid-connect/openid-connect
import crypto from 'node:crypto';

export const GOOGLE_LOGIN_CALLBACK_PATH = '/api/auth/google/callback';
export const GOOGLE_LOGIN_COOKIE_PATH = '/api/auth/google';
export const GOOGLE_LOGIN_STATE_COOKIE = 'hx_google_state';
export const GOOGLE_LOGIN_TICKET_COOKIE = 'hx_google_ticket';
/** 유니버스 계정과 이메일이 달라, 비밀번호를 확인할 동안만 들고 있는 표 */
export const GOOGLE_LOGIN_PENDING_COOKIE = 'hx_google_pending';

/** user_key는 app_users.id 또는 'owner'(환경변수로 로그인하는 최초 관리자). */
export const GOOGLE_LOGIN_TABLE_SQL = `CREATE TABLE IF NOT EXISTS app_user_google_logins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  user_id UUID REFERENCES app_users(id) ON DELETE CASCADE,
  google_sub TEXT NOT NULL,
  google_email TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  UNIQUE (tenant_id, user_key),
  UNIQUE (tenant_id, google_sub)
);
CREATE TABLE IF NOT EXISTS login_policies (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  staff_google_only BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

export const STAFF_GOOGLE_ONLY_MESSAGE = '회사 직원은 Google 로그인으로 들어와 주세요. 회사 메일(@howtom.co.kr) 계정을 쓰면 돼요.';

/** 카카오 로그인 표와 서로 바꿔 쓸 수 없게, 로그인 표 서명에 쓰는 키를 따로 만듭니다. */
export function googleLoginSecret(secret) {
  return secret ? crypto.createHmac('sha256', secret).update('howtom:google-login:v1').digest('hex') : '';
}

export function parseGoogleLoginDomains(raw) {
  const list = String(raw || '').split(',').map(s => s.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  return list.length ? list : ['howtom.co.kr'];
}

export function buildGoogleLoginUrl({ clientId, redirectUri, state, nonce, domains }) {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email', state, nonce,
    // hd는 계정 고르는 화면을 줄여 줄 뿐이고, 실제 제한은 checkGoogleIdToken이 합니다.
    hd: domains.length === 1 ? domains[0] : '*', prompt: 'select_account',
  })}`;
}

/**
 * Google 토큰 주소에서 HTTPS로 직접 받은 ID 토큰의 내용을 확인합니다(직접 받은 것이라 서명 확인은 필요 없음 — 공식 문서).
 * 브라우저가 보내온 ID 토큰에는 쓰면 안 됩니다.
 * @returns {{ sub: string, email: string } | { error: 'wrong_domain' | 'failed' }}
 */
export function checkGoogleIdToken(idToken, { clientId, nonce, domains }, nowSeconds = Math.floor(Date.now() / 1000)) {
  let c;
  try { c = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')); } catch { return { error: 'failed' }; }
  if (!c || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.aud !== clientId) return { error: 'failed' };
  if (typeof c.exp !== 'number' || c.exp < nowSeconds || !nonce || c.nonce !== nonce) return { error: 'failed' };
  if (typeof c.sub !== 'string' || !c.sub || typeof c.email !== 'string') return { error: 'failed' };
  // hd는 Workspace 회사 계정에만 있습니다. 회사 주소로 만든 개인 Google 계정도 여기서 걸러집니다.
  if (c.email_verified !== true || !domains.includes(String(c.hd || '').toLowerCase())) return { error: 'wrong_domain' };
  return { sub: c.sub, email: c.email.toLowerCase() };
}

/** maxAge 0이면 쿠키를 지웁니다. Google에서 돌아오는 이동에도 실려야 해서 SameSite=Lax입니다. */
export function googleLoginCookie(name, value, maxAge, secure) {
  return `${name}=${value}; Path=${GOOGLE_LOGIN_COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
