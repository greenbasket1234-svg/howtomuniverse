// 네이버웍스 메시지 봇 알림(API 2.0). 설정값이 모두 있어야 보내고, 없으면 아무것도 하지 않아요.
// 필요한 환경변수:
//   NAVERWORKS_CLIENT_ID, NAVERWORKS_CLIENT_SECRET   Developer Console > 앱의 Client ID/Secret
//   NAVERWORKS_SERVICE_ACCOUNT                       같은 앱의 Service Account(예: xxxxx.serviceaccount@회사도메인)
//   NAVERWORKS_PRIVATE_KEY                           같은 앱에서 내려받은 Private Key(PEM 내용 그대로, 줄바꿈은 \n 으로 적어도 돼요)
//   NAVERWORKS_BOT_ID                                Developer Console > Bot의 Bot ID
//   NAVERWORKS_REQUEST_CHANNEL_ID                    알림 받을 대화방 채널 ID(봇을 초대한 방, 메시지 창에 /show roomid)
import crypto from 'node:crypto';

const TOKEN_URL = 'https://auth.worksmobile.com/oauth2/v2.0/token';
const API = 'https://www.worksapis.com/v1.0';

export function naverWorksConfig(env = process.env) {
  const c = {
    clientId: String(env.NAVERWORKS_CLIENT_ID || '').trim(),
    clientSecret: String(env.NAVERWORKS_CLIENT_SECRET || '').trim(),
    serviceAccount: String(env.NAVERWORKS_SERVICE_ACCOUNT || '').trim(),
    privateKey: String(env.NAVERWORKS_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
    botId: String(env.NAVERWORKS_BOT_ID || '').trim(),
    channelId: String(env.NAVERWORKS_REQUEST_CHANNEL_ID || '').trim(),
  };
  const missing = [
    ['NAVERWORKS_CLIENT_ID', c.clientId], ['NAVERWORKS_CLIENT_SECRET', c.clientSecret], ['NAVERWORKS_SERVICE_ACCOUNT', c.serviceAccount],
    ['NAVERWORKS_PRIVATE_KEY', c.privateKey], ['NAVERWORKS_BOT_ID', c.botId], ['NAVERWORKS_REQUEST_CHANNEL_ID', c.channelId],
  ].filter(([, v]) => !v).map(([k]) => k);
  return { ...c, ready: missing.length === 0, missing };
}

const b64url = buf => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** 서비스 계정 JWT(RS256): iss=Client ID, sub=Service Account, 1시간 */
export function buildAssertion(cfg, now = Math.floor(Date.now() / 1000)) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: cfg.clientId, sub: cfg.serviceAccount, iat: now, exp: now + 3600 }));
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${head}.${body}`);
  return `${head}.${body}.${b64url(sign.sign(cfg.privateKey))}`;
}

let cached = { token: '', exp: 0, key: '' };
async function accessToken(cfg, fetchImpl) {
  const key = `${cfg.clientId}|${cfg.serviceAccount}`;
  if (cached.token && cached.key === key && Date.now() < cached.exp - 60_000) return cached.token;
  const form = new URLSearchParams({
    assertion: buildAssertion(cfg), grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: 'bot',
  });
  const res = await fetchImpl(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`네이버웍스 인증 실패(${res.status}${data.error ? ` ${data.error}` : ''})`);
  cached = { token: data.access_token, exp: Date.now() + (Number(data.expires_in) || 3600) * 1000, key };
  return cached.token;
}

/** 설정된 대화방에 글 보내기. 설정이 없으면 { skipped: true } */
export async function sendNaverWorksText(text, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = naverWorksConfig(env);
  if (!cfg.ready) return { skipped: true, missing: cfg.missing };
  const token = await accessToken(cfg, fetchImpl);
  const res = await fetchImpl(`${API}/bots/${encodeURIComponent(cfg.botId)}/channels/${encodeURIComponent(cfg.channelId)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ content: { type: 'text', text: String(text).slice(0, 2000) } }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) cached = { token: '', exp: 0, key: '' };
    throw new Error(`네이버웍스 메시지 실패(${res.status}${data.code ? ` ${data.code}` : ''}${data.description ? ` ${data.description}` : ''})`);
  }
  return { sent: true };
}

/** 업무요청 알림 글 */
export function requestAlertText(item, actorName, appUrl = 'https://app.howtom.co.kr') {
  const base = String(appUrl || '').replace(/\/+$/, '');
  const path = { new: 'new', change: 'change', commission: 'commission', funds: 'funds' }[item.kind] || '';
  return [`[유니버스] 새 업무요청 · ${item.title}`, actorName ? `올린 사람: ${actorName}` : '', `${base}/work/requests${path ? `/${path}` : ''}${item.id ? `?open=${encodeURIComponent(item.id)}` : ''}`].filter(Boolean).join('\n');
}
