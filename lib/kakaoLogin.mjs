// 카카오 로그인(유니버스 로그인용)에 쓰는 순수 함수들. 카카오모먼트 연동(비즈니스 인증, kakaoMoment.mjs)과는 별개입니다.
//
//  - 카카오로 새로 가입하지 않습니다. 이미 있는 유니버스 계정에 카카오계정을 연결해 둔 사람만 카카오로 로그인합니다.
//  - 카카오에서는 회원번호만 받습니다(이름·이메일 등 동의항목 불필요). 카카오 토큰은 저장하지 않습니다.
//  - state와 로그인 표(ticket)는 JWT_SECRET에서 만든 별도 키로 서명하고, state는 시작한 브라우저의 쿠키와도 맞춰 봅니다.
//    (다른 사람이 만든 링크로 엉뚱한 카카오계정이 연결되거나 로그인되는 것을 막습니다)
//
// 공식 문서: developers.kakao.com/docs/latest/ko/kakaologin/rest-api
import crypto from 'node:crypto';

export const KAKAO_LOGIN_CALLBACK_PATH = '/api/auth/kakao/callback';
export const KAKAO_LOGIN_COOKIE_PATH = '/api/auth/kakao';
export const KAKAO_LOGIN_STATE_COOKIE = 'hx_kakao_state';
export const KAKAO_LOGIN_TICKET_COOKIE = 'hx_kakao_ticket';
/** 아직 연결 안 된 카카오계정으로 로그인했을 때, 비밀번호를 확인할 동안만 들고 있는 표 */
export const KAKAO_LOGIN_PENDING_COOKIE = 'hx_kakao_pending';
export const KAKAO_LOGIN_PENDING_SECONDS = 10 * 60;
export const KAKAO_LOGIN_STATE_SECONDS = 10 * 60;
export const KAKAO_LOGIN_TICKET_SECONDS = 60;

/** 계정 하나에 카카오계정 하나. user_key는 app_users.id 또는 'owner'(환경변수로 로그인하는 최초 관리자). */
export const KAKAO_LOGIN_TABLE_SQL = `CREATE TABLE IF NOT EXISTS app_user_kakao_logins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  user_id UUID REFERENCES app_users(id) ON DELETE CASCADE,
  kakao_user_id TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  UNIQUE (tenant_id, user_key),
  UNIQUE (tenant_id, kakao_user_id)
)`;

export function buildKakaoLoginUrl({ clientId, redirectUri, state }) {
  return `https://kauth.kakao.com/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', state })}`;
}

function sign(body, secret) {
  // 로그인 토큰(JWT)이나 카카오모먼트 state와 서로 바꿔 쓸 수 없게 용도가 다른 키를 씁니다.
  const key = crypto.createHmac('sha256', secret).update('howtom:kakao-login:v1').digest();
  return crypto.createHmac('sha256', key).update(body).digest('base64url');
}

/** purpose: 'login' | 'link' | 'ticket' | 'pending' */
export function signKakaoLoginToken(purpose, payload, secret, ttlSeconds, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret) throw new Error('서명 키가 없습니다.');
  const body = Buffer.from(JSON.stringify({ ...payload, purpose, iat: nowSeconds, exp: nowSeconds + ttlSeconds })).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

export function verifyKakaoLoginToken(token, purposes, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || typeof token !== 'string') return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const a = Buffer.from(sig); const b = Buffer.from(sign(body, secret));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!purposes.includes(payload?.purpose) || typeof payload.exp !== 'number' || payload.exp < nowSeconds) return null;
    return payload;
  } catch { return null; }
}

/** state에 든 값과, 로그인을 시작한 브라우저의 쿠키가 같은지 */
export function stateMatchesBrowser(state, cookieNonce) {
  if (!state?.nonce || !cookieNonce) return false;
  const a = Buffer.from(String(state.nonce)); const b = Buffer.from(String(cookieNonce));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

/** maxAge 0이면 쿠키를 지웁니다. 카카오에서 돌아오는 이동에도 실려야 해서 SameSite=Lax입니다. */
export function kakaoLoginCookie(name, value, maxAge, secure) {
  return `${name}=${value}; Path=${KAKAO_LOGIN_COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
