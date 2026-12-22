// 웹 푸시 알림(브라우저 알림). 직원이 "알림 받기"를 한 번 누르면 그 브라우저로 보냅니다.
import webpush from 'web-push';

export const PUSH_SUBJECT = process.env.VAPID_SUBJECT || 'https://app.howtom.co.kr';

/** 브라우저가 준 구독 정보 확인 */
export function normalizeSubscription(body) {
  const s = body?.subscription || body || {};
  const endpoint = String(s.endpoint || '');
  const p256dh = String(s.keys?.p256dh || '');
  const auth = String(s.keys?.auth || '');
  if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint)) return { error: '알림 구독 정보가 올바르지 않아요.' };
  if (!/^[A-Za-z0-9_-]{20,200}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]{8,100}={0,2}$/.test(auth)) return { error: '알림 구독 키가 올바르지 않아요.' };
  return { value: { endpoint, p256dh, auth } };
}

/** 알림 내용: 제목·본문은 짧게, 누르면 열 화면(사이트 안 주소만) */
export function pushPayload({ title, body = '', url = '/' }) {
  const safeUrl = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : '/';
  return JSON.stringify({ title: String(title || 'HOWTOM 유니버스').slice(0, 80), body: String(body || '').slice(0, 200), url: safeUrl });
}

/** 구독 하나에 보내기. 410·404(구독 끝남)면 { gone: true } */
export async function sendPush(keys, sub, payload) {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
      vapidDetails: { subject: PUSH_SUBJECT, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 60 * 60 * 12, urgency: 'high',
    });
    return { ok: true };
  } catch (err) {
    const code = err?.statusCode;
    return { ok: false, gone: code === 404 || code === 410, error: code ? `HTTP ${code}` : (err?.message || 'error') };
  }
}

export const generateVapidKeys = () => webpush.generateVAPIDKeys();
