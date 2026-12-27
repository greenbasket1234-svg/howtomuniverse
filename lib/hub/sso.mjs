/**
 * lib/hub/sso.mjs – 유니버스 한 번 로그인(SSO)의 순수 함수 모음
 *
 * 흐름(OAuth 2 authorization code + PKCE와 같은 모양):
 *  1) 서비스(콘텐츠제작소·자사몰 관리자)가 브라우저를 app.howtom.co.kr/sso/authorize 로 보냅니다.
 *  2) 유니버스에 로그인되어 있으면(아니면 기존 로그인 화면) POST /api/hub/sso/code 로 60초짜리 1회용 코드를 받아
 *     등록된 돌아갈 주소(redirect_uri)로만 돌려보냅니다.
 *  3) 서비스 서버가 자기 비밀값(client secret)과 PKCE 확인값으로 POST /api/hub/sso/token 에서 사용자 정보를 받고,
 *     자기 비밀키로 자기 로그인 토큰을 만듭니다. 그래서 서비스끼리 토큰이 통하지 않습니다.
 */
import crypto from 'node:crypto';

export const SSO_CODE_SECONDS = 60;
/** 서비스가 사용자 상태를 다시 물을 때(introspect) 결과를 재사용해도 되는 시간 - 서비스 쪽 캐시 기준 */
export const SSO_INTROSPECT_CACHE_SECONDS = 60;
const CLIENT_SECRET_MIN = 32;

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256Hex = value => crypto.createHash('sha256').update(String(value)).digest('hex');
export const pkceChallengeOf = verifier => crypto.createHash('sha256').update(String(verifier)).digest('base64url');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? '')); const y = Buffer.from(String(b ?? ''));
  if (x.length !== y.length) { crypto.timingSafeEqual(x, x); return false; }
  return crypto.timingSafeEqual(x, y);
}

export const isPkceVerifier = v => typeof v === 'string' && /^[A-Za-z0-9\-._~]{43,128}$/.test(v);
export const isPkceChallenge = v => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
export const pkceMatches = (verifier, challenge) => isPkceVerifier(verifier) && isPkceChallenge(challenge) && safeEqual(pkceChallengeOf(verifier), challenge);

/** 돌아갈 주소로 쓸 수 있는지: https, 또는 내 컴퓨터 시험용 http://localhost·127.0.0.1 만. 사용자·조각(#) 없이. */
export function isAllowedRedirectUri(uri) {
  let u;
  try { u = new URL(String(uri)); } catch { return false; }
  if (u.username || u.password || u.hash) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}

/**
 * 유니버스 로그인을 쓸 서비스 목록. 비밀값은 Railway 변수로만 둡니다.
 *  - HUB_CLIENT_STUDIO_SECRET, HUB_CLIENT_STUDIO_REDIRECT_URIS(쉼표, 기본 https://studio.howtom.co.kr/sso/callback)
 *  - HUB_CLIENT_GB_SECRET, HUB_CLIENT_GB_REDIRECT_URIS(기본 자사몰 Railway 주소/api/admin/sso/callback)
 * advertisers: 광고주 계정도 들어갈 수 있는 서비스인지. 이용권(구독) 확인은 그 서비스가 합니다.
 * 비밀값이 없거나 32자보다 짧으면 그 서비스는 '준비 안 됨'(disabled)입니다.
 */
export const SERVICE_CLIENT_DEFS = [
  { clientId: 'studio', unit: 'studio', name: '콘텐츠제작소', env: 'STUDIO', launchPath: '/sso/start', advertisers: true, defaultRedirects: ['https://studio.howtom.co.kr/sso/callback'] },
  { clientId: 'gb', unit: 'gb', name: '그린바스켓 관리자', env: 'GB', launchPath: '/api/admin/sso/start', defaultRedirects: ['https://greenbasket-shop-production.up.railway.app/api/admin/sso/callback'] },
];

export function serviceClientsFromEnv(env = process.env) {
  return SERVICE_CLIENT_DEFS.map(def => {
    const secret = String(env[`HUB_CLIENT_${def.env}_SECRET`] || '');
    const rawRedirects = String(env[`HUB_CLIENT_${def.env}_REDIRECT_URIS`] || '').split(',').map(s => s.trim()).filter(Boolean);
    const redirectUris = (rawRedirects.length ? rawRedirects : def.defaultRedirects).filter(isAllowedRedirectUri);
    const problems = [];
    if (!secret) problems.push(`HUB_CLIENT_${def.env}_SECRET 없음`);
    else if (secret.length < CLIENT_SECRET_MIN) problems.push(`HUB_CLIENT_${def.env}_SECRET 이 ${CLIENT_SECRET_MIN}자보다 짧음`);
    if (!redirectUris.length) problems.push('돌아갈 주소 없음');
    return {
      clientId: def.clientId, unit: def.unit, name: def.name, launchPath: def.launchPath, advertisers: Boolean(def.advertisers), redirectUris,
      secretHash: secret && secret.length >= CLIENT_SECRET_MIN ? sha256Hex(secret) : null,
      enabled: problems.length === 0, problems,
    };
  });
}

/** 서비스가 보낸 비밀값이 등록된 해시와 맞는지 */
export const clientSecretMatches = (secret, secretHash) => Boolean(secretHash) && typeof secret === 'string' && secret.length >= CLIENT_SECRET_MIN && safeEqual(sha256Hex(secret), secretHash);

/** /sso/authorize 에서 넘어온 요청을 확인합니다. client: DB의 service_clients 행 */
export function checkCodeRequest(body, client) {
  const clientId = String(body?.client_id || '');
  const redirectUri = String(body?.redirect_uri || '');
  const state = String(body?.state || '');
  const challenge = String(body?.code_challenge || '');
  const method = String(body?.code_challenge_method || 'S256');
  if (!client || client.client_id !== clientId) return { error: '등록되지 않은 서비스예요.' };
  if (client.disabled_at || !client.secret_hash) return { error: `${client.name} 연결이 아직 준비되지 않았어요.` };
  if (!Array.isArray(client.redirect_uris) || !client.redirect_uris.includes(redirectUri)) return { error: '돌아갈 주소가 등록된 주소와 달라요.' };
  if (!state || state.length > 200 || !/^[A-Za-z0-9_\-.~]+$/.test(state)) return { error: '로그인 요청이 올바르지 않아요. 서비스에서 다시 시도해 주세요.' };
  if (method !== 'S256' || !isPkceChallenge(challenge)) return { error: '로그인 요청이 올바르지 않아요. 서비스에서 다시 시도해 주세요.' };
  return { ok: true, clientId, redirectUri, state, challenge };
}

export function redirectWithCode(redirectUri, { code, state }) {
  const u = new URL(redirectUri);
  u.searchParams.set('code', code);
  u.searchParams.set('state', state);
  return u.toString();
}

/** 사용자 정보 응답(서비스가 자기 토큰을 만들 때 씀). 비밀번호 해시 같은 것은 넣지 않습니다. */
export function ssoUserPayload(user, unit, nowSeconds = Math.floor(Date.now() / 1000)) {
  return {
    sub: user.isOwner ? 'owner' : String(user.id),
    email: user.email || null,
    name: user.name || null,
    is_owner: Boolean(user.isOwner),
    is_advertiser: Boolean(user.isAdvertiserAccount),
    unit: unit.code,
    role: unit.role,
    auth_time: nowSeconds,
  };
}
