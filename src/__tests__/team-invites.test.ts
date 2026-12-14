/**
 * 팀원 초대·퇴사자 로그인 차단 테스트 (설정 > 회사·팀원·권한 > 팀원 관리)
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createInviteToken, hashInviteToken, looksLikeInviteToken, inviteExpiresAt, inviteState, invitePath, inviteUrl,
  sessionRevoked, normalizeInviteScope, buildInviteEmail, inviteMailConfigured, sendInviteEmail, INVITE_VALID_DAYS, MANAGEABLE_STATUSES,
} from '../../lib/teamInvites.mjs';
import { inviteTokenFromLocation, fullInviteUrl } from '../control/teamApi';

describe('초대 토큰', () => {
  it('원문은 매번 다르고, DB에는 해시만 저장', () => {
    const a = createInviteToken(); const b = createInviteToken();
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashInviteToken(a.token));
    expect(a.hash).not.toContain(a.token);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(looksLikeInviteToken(a.token)).toBe(true);
  });
  it('이상한 토큰은 조회 전에 거부', () => {
    expect(looksLikeInviteToken('')).toBe(false);
    expect(looksLikeInviteToken('abc')).toBe(false);
    expect(looksLikeInviteToken("x' OR 1=1 --".padEnd(50, 'a'))).toBe(false);
    expect(looksLikeInviteToken(undefined as unknown as string)).toBe(false);
  });
  it('기본 7일 유효', () => {
    const now = new Date('2026-12-15T00:00:00Z');
    expect(inviteExpiresAt(now).toISOString()).toBe('2026-12-22T00:00:00.000Z');
    expect(INVITE_VALID_DAYS).toBe(7);
  });
});

describe('inviteState', () => {
  const now = new Date('2026-12-15T00:00:00Z');
  const base = { status: 'invited', invite_token_hash: 'h', invite_expires_at: '2026-12-20T00:00:00Z' };
  it('초대 중이고 기한 안이면 사용 가능', () => expect(inviteState(base, now)).toBe('valid'));
  it('기한이 지나면 만료', () => expect(inviteState({ ...base, invite_expires_at: '2026-12-14T00:00:00Z' }, now)).toBe('expired'));
  it('이미 수락했거나 사용 중지된 계정은 무효', () => {
    expect(inviteState({ ...base, status: 'active' }, now)).toBe('invalid');
    expect(inviteState({ ...base, status: 'disabled' }, now)).toBe('invalid');
    expect(inviteState({ ...base, invite_token_hash: null }, now)).toBe('invalid');
    expect(inviteState(null, now)).toBe('invalid');
  });
});

describe('초대 링크', () => {
  it('토큰은 # 뒤에 둬서 서버 접속 기록에 남지 않음', () => {
    expect(invitePath('TOKEN')).toBe('/invite#t=TOKEN');
    expect(inviteUrl('https://app.howtom.co.kr/', 'TOKEN')).toBe('https://app.howtom.co.kr/invite#t=TOKEN');
    expect(fullInviteUrl('/invite#t=TOKEN', 'https://app.howtom.co.kr')).toBe('https://app.howtom.co.kr/invite#t=TOKEN');
  });
  it('브라우저 주소에서 토큰을 꺼냄', () => {
    const { token } = createInviteToken();
    expect(inviteTokenFromLocation({ pathname: '/invite', hash: `#t=${token}` })).toBe(token);
    expect(inviteTokenFromLocation({ pathname: '/invite/', hash: `#t=${token}` })).toBe(token);
    expect(inviteTokenFromLocation({ pathname: '/home', hash: `#t=${token}` })).toBeNull();
    expect(inviteTokenFromLocation({ pathname: '/invite', hash: '' })).toBeNull();
    expect(inviteTokenFromLocation({ pathname: '/invite', hash: '#t=short' })).toBeNull();
  });
});

describe('퇴사자·사용 중지 로그인 차단 (sessionRevoked)', () => {
  const revokedAt = '2026-12-15T03:00:00Z';
  const revokedSec = Math.floor(new Date(revokedAt).getTime() / 1000);
  it('끊은 시각 이전(같은 초 포함)에 발급된 토큰은 거부', () => {
    expect(sessionRevoked({ iat: revokedSec - 100 }, revokedAt)).toBe(true);
    expect(sessionRevoked({ iat: revokedSec }, revokedAt)).toBe(true);
    expect(sessionRevoked({}, revokedAt)).toBe(true);
  });
  it('그 뒤에 새로 로그인한 토큰은 통과', () => expect(sessionRevoked({ iat: revokedSec + 5 }, revokedAt)).toBe(false));
  it('끊은 적이 없으면 통과', () => expect(sessionRevoked({ iat: 1 }, null)).toBe(false));
  it('관리 화면에서 바꿀 수 있는 상태는 활성/사용 중지뿐', () => expect(MANAGEABLE_STATUSES).toEqual(['active', 'disabled']));
});

describe('normalizeInviteScope', () => {
  it('비었거나 없으면 전체 광고주(null)', () => {
    expect(normalizeInviteScope(null)).toBeNull();
    expect(normalizeInviteScope(undefined)).toBeNull();
    expect(normalizeInviteScope([])).toBeNull();
  });
  it('중복·빈 값 정리', () => expect(normalizeInviteScope(['a', 'a', '', 'b'])).toEqual(['a', 'b']));
});

describe('초대 메일', () => {
  it('설정이 둘 다 있어야 발송', () => {
    expect(inviteMailConfigured({})).toBe(false);
    expect(inviteMailConfigured({ RESEND_API_KEY: 'k' })).toBe(false);
    expect(inviteMailConfigured({ RESEND_API_KEY: 'k', INVITE_MAIL_FROM: 'HOWTOM <no-reply@howtom.co.kr>' })).toBe(true);
  });
  it('설정이 없으면 보내지 않음', async () => {
    const fetchImpl = vi.fn();
    expect(await sendInviteEmail({ to: 'a@b.co', url: 'u' }, { env: {}, fetchImpl })).toEqual({ sent: false, reason: 'not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('설정이 있으면 Resend로 발송', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, text: async () => '' });
    const r = await sendInviteEmail({ to: 'a@b.co', name: '홍길동', companyName: 'HOWTOM', url: 'https://app.howtom.co.kr/invite#t=x' },
      { env: { RESEND_API_KEY: 'k', INVITE_MAIL_FROM: 'f@howtom.co.kr' }, fetchImpl });
    expect(r.sent).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(init.body).to).toEqual(['a@b.co']);
  });
  it('발송 실패해도 예외 없이 결과만 돌려줌', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 403, text: async () => 'domain not verified' });
    const r = await sendInviteEmail({ to: 'a@b.co', url: 'u' }, { env: { RESEND_API_KEY: 'k', INVITE_MAIL_FROM: 'f' }, fetchImpl });
    expect(r).toMatchObject({ sent: false, reason: 'http_403' });
  });
  it('이름에 들어간 HTML은 이스케이프', () => {
    const m = buildInviteEmail({ name: '<script>', companyName: 'HOWTOM', url: 'https://x/invite#t=1' });
    expect(m.html).not.toContain('<script>');
    expect(m.text).toContain('https://x/invite#t=1');
  });
});
