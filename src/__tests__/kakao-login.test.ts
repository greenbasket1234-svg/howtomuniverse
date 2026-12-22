import { describe, it, expect } from 'vitest';
import {
  buildKakaoLoginUrl, signKakaoLoginToken, verifyKakaoLoginToken, stateMatchesBrowser, readCookie, kakaoLoginCookie,
} from '../../lib/kakaoLogin.mjs';
import { signKakaoState } from '../../lib/kakaoMoment.mjs';
import { kakaoLoginMessage, readKakaoLoginResult } from '../utils/kakaoLogin';

const SECRET = 'test-secret';
const NOW = 1_800_000_000;

describe('카카오 로그인 서명 토큰', () => {
  const token = signKakaoLoginToken('link', { userKey: 'u1', nonce: 'n1' }, SECRET, 600, NOW);
  it('용도·만료·서명이 맞을 때만 통과', () => {
    expect(verifyKakaoLoginToken(token, ['link'], SECRET, NOW + 1)).toMatchObject({ userKey: 'u1', purpose: 'link' });
    expect(verifyKakaoLoginToken(token, ['ticket'], SECRET, NOW + 1)).toBeNull();
    expect(verifyKakaoLoginToken(token, ['link'], SECRET, NOW + 601)).toBeNull();
    expect(verifyKakaoLoginToken(token, ['link'], 'other', NOW + 1)).toBeNull();
    expect(verifyKakaoLoginToken(`${token}x`, ['link'], SECRET, NOW + 1)).toBeNull();
    expect(verifyKakaoLoginToken('', ['link'], SECRET, NOW)).toBeNull();
  });
  it('payload로 용도를 바꿀 수 없음', () => {
    const t = signKakaoLoginToken('login', { purpose: 'ticket' }, SECRET, 600, NOW);
    expect(verifyKakaoLoginToken(t, ['ticket'], SECRET, NOW)).toBeNull();
  });
  it('카카오모먼트 연동 state는 로그인에 쓸 수 없음', () => {
    expect(verifyKakaoLoginToken(signKakaoState({ purpose: 'login', nonce: 'n' }, SECRET), ['login'], SECRET)).toBeNull();
  });
});

describe('브라우저 확인', () => {
  it('시작한 브라우저의 쿠키와 같아야 함', () => {
    expect(stateMatchesBrowser({ nonce: 'abc' }, 'abc')).toBe(true);
    expect(stateMatchesBrowser({ nonce: 'abc' }, 'abd')).toBe(false);
    expect(stateMatchesBrowser({ nonce: 'abc' }, '')).toBe(false);
    expect(stateMatchesBrowser({}, '')).toBe(false);
  });
  it('쿠키 읽기·쓰기', () => {
    expect(readCookie('a=1; hx_kakao_state=v.w; b=2', 'hx_kakao_state')).toBe('v.w');
    expect(readCookie('xhx_kakao_state=v', 'hx_kakao_state')).toBe('');
    const c = kakaoLoginCookie('n', 'v', 60, true);
    expect(c).toContain('HttpOnly'); expect(c).toContain('Secure'); expect(c).toContain('SameSite=Lax');
  });
});

it('일반 카카오 로그인 주소를 씀(비즈니스 인증 아님)', () => {
  const u = new URL(buildKakaoLoginUrl({ clientId: 'k', redirectUri: 'https://app.howtom.co.kr/api/auth/kakao/callback', state: 's' }));
  expect(u.pathname).toBe('/oauth/authorize');
  expect(u.searchParams.get('response_type')).toBe('code');
  expect(u.searchParams.get('scope')).toBeNull();
});

it('모르는 결과 코드는 주소의 글자를 그대로 보여주지 않음', () => {
  expect(readKakaoLoginResult('?kakao_login=%3Cb%3E')).toBe('<b>');
  expect(kakaoLoginMessage('<b>')).not.toContain('<b>');
});
