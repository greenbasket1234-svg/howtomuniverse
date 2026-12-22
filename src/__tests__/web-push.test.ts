import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import webpush from 'web-push';
import { normalizeSubscription, pushPayload, generateVapidKeys, PUSH_SUBJECT } from '../../lib/webPush.mjs';

const b64u = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fakeSub = () => {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { endpoint: 'https://fcm.googleapis.com/fcm/send/abcdefghijklmnop', keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(crypto.randomBytes(16)) } };
};

describe('웹 푸시', () => {
  it('구독 정보 확인', () => {
    expect(normalizeSubscription({ subscription: fakeSub() })).toHaveProperty('value.endpoint');
    expect(normalizeSubscription({ subscription: { ...fakeSub(), endpoint: 'http://x' } })).toHaveProperty('error');
    expect(normalizeSubscription({ subscription: { endpoint: 'https://fcm.googleapis.com/x/abcdefgh', keys: { p256dh: '!!', auth: 'a' } } })).toHaveProperty('error');
  });
  it('알림 내용은 사이트 안 주소만', () => {
    expect(JSON.parse(pushPayload({ title: '연차 요청', body: 'x', url: '/work/attendance/leave' }))).toEqual({ title: '연차 요청', body: 'x', url: '/work/attendance/leave' });
    expect(JSON.parse(pushPayload({ title: 't', url: 'https://evil.example' })).url).toBe('/');
    expect(JSON.parse(pushPayload({ title: 't', url: '//evil.example' })).url).toBe('/');
  });
  it('키로 암호화한 요청을 만들 수 있다', () => {
    const k = generateVapidKeys();
    const sub = fakeSub();
    const d = webpush.generateRequestDetails(sub, pushPayload({ title: 't' }), { vapidDetails: { subject: PUSH_SUBJECT, publicKey: k.publicKey, privateKey: k.privateKey } });
    expect(d.endpoint).toBe(sub.endpoint);
    expect(d.headers.Authorization || d.headers['Authorization']).toMatch(/^vapid /);
  });
});
