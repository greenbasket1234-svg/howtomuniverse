import { describe, it, expect } from 'vitest';
import { buildGoogleLoginUrl, checkGoogleIdToken, googleLoginSecret, parseGoogleLoginDomains } from '../../lib/googleLogin.mjs';
import { signKakaoLoginToken, verifyKakaoLoginToken } from '../../lib/kakaoLogin.mjs';
import { googleLoginMessage } from '../utils/googleLogin';

const NOW = 1_800_000_000;
const opts = { clientId: 'cid', nonce: 'n1', domains: ['howtom.co.kr'] };
const good = { iss: 'https://accounts.google.com', aud: 'cid', exp: NOW + 100, nonce: 'n1', sub: '123', email: 'Kim@howtom.co.kr', email_verified: true, hd: 'howtom.co.kr' };
const check = (patch: Record<string, unknown> = {}) =>
  checkGoogleIdToken(`h.${Buffer.from(JSON.stringify({ ...good, ...patch })).toString('base64url')}.s`, opts, NOW);

describe('Google ID 토큰 확인', () => {
  it('회사 계정은 통과', () => { expect(check()).toEqual({ sub: '123', email: 'kim@howtom.co.kr' }); });
  it('개인 Gmail, 다른 회사, 회사 주소로 만든 개인 계정(hd 없음)은 거부', () => {
    expect(check({ hd: undefined, email: 'a@gmail.com' })).toEqual({ error: 'wrong_domain' });
    expect(check({ hd: 'other.com' })).toEqual({ error: 'wrong_domain' });
    expect(check({ hd: undefined })).toEqual({ error: 'wrong_domain' });
    expect(check({ email_verified: false })).toEqual({ error: 'wrong_domain' });
  });
  it('다른 앱용·만료·다른 요청의 토큰은 거부', () => {
    for (const p of [{ aud: 'x' }, { exp: NOW - 1 }, { nonce: 'n2' }, { nonce: undefined }, { iss: 'https://evil' }, { sub: '' }]) expect(check(p)).toEqual({ error: 'failed' });
    expect(checkGoogleIdToken('garbage', opts, NOW)).toEqual({ error: 'failed' });
  });
});

it('카카오 로그인 표를 Google 로그인에 쓸 수 없음', () => {
  const kakao = signKakaoLoginToken('ticket', { userKey: 'owner' }, 's', 60, NOW);
  expect(verifyKakaoLoginToken(kakao, ['ticket'], googleLoginSecret('s'), NOW)).toBeNull();
});

it('로그인 주소는 openid·email만 요청하고 회사 도메인을 붙임', () => {
  const u = new URL(buildGoogleLoginUrl({ clientId: 'cid', redirectUri: 'https://x/cb', state: 's', nonce: 'n', domains: parseGoogleLoginDomains('') }));
  expect(u.searchParams.get('scope')).toBe('openid email');
  expect(u.searchParams.get('hd')).toBe('howtom.co.kr');
});

it('모르는 결과 코드는 그대로 보여주지 않음', () => { expect(googleLoginMessage('<b>')).not.toContain('<b>'); });
