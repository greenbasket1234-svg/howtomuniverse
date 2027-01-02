import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-ignore 서버 모듈(.mjs)
import { normalizeMediaAccountId, findOtherAdvertiserWithAccount, normalizeNaverSelfInput, normalizeConnectRequestInput, accountIdHint, accountIdsAfterApproval, createAttemptLimiter, REQUEST_CHANNELS, SELF_KEY_CHANNELS } from '../../lib/mediaConnect.mjs';

describe('광고주 매체 직접 연결(2027-01-02)', () => {
  it('네이버만 본인 키로 바로, 메타·구글·카카오는 요청', () => {
    expect(SELF_KEY_CHANNELS).toEqual(['naver']);
    expect(REQUEST_CHANNELS).toEqual(['meta', 'google', 'kakao']);
  });
  it('계정 번호 형식을 매체별로 정리해요', () => {
    expect(normalizeMediaAccountId('meta', 'act_123456')).toBe('123456');
    expect(normalizeMediaAccountId('google', '123-456-7890')).toBe('1234567890');
    expect(normalizeMediaAccountId('google', '12345')).toBe('');
    expect(normalizeMediaAccountId('naver', ' 987654 ')).toBe('987654');
    expect(normalizeMediaAccountId('naver', 'abc')).toBe('');
    expect(normalizeMediaAccountId('tiktok', '123')).toBe('');
  });
  it('같은 계정이 다른 광고주에 연결돼 있으면 찾아내요(메타 추가 계정·act_ 표기 포함)', () => {
    const rows = [
      { advertiser_id: 'a', account_id: '111', extra_account_ids: ['act_222'] },
      { advertiser_id: 'b', account_id: '333', extra_account_ids: [] },
    ];
    expect(findOtherAdvertiserWithAccount(rows, { channel: 'meta', accountId: 'act_222', advertiserId: 'b' })).toBe('a');
    expect(findOtherAdvertiserWithAccount(rows, { channel: 'meta', accountId: '222', advertiserId: 'a' })).toBeNull();
    expect(findOtherAdvertiserWithAccount(rows, { channel: 'meta', accountId: '999', advertiserId: 'b' })).toBeNull();
    expect(findOtherAdvertiserWithAccount([{ advertiser_id: 'x', account_id: '1234567890', extra_account_ids: [] }], { channel: 'google', accountId: '123-456-7890', advertiserId: 'y' })).toBe('x');
  });
  it('네이버 입력과 요청 입력을 확인해요', () => {
    expect(normalizeNaverSelfInput({ customerId: '12a', apiKey: 'x'.repeat(20), secretKey: 'y'.repeat(20) }).error).toBeTruthy();
    expect(normalizeNaverSelfInput({ customerId: '1234567', apiKey: 'short', secretKey: 'y'.repeat(20) }).error).toBeTruthy();
    expect(normalizeNaverSelfInput({ customerId: '1234567', apiKey: 'x'.repeat(20), secretKey: 'y'.repeat(20) }).value).toEqual({ customerId: '1234567', apiKey: 'x'.repeat(20), secretKey: 'y'.repeat(20) });
    expect(normalizeConnectRequestInput({ channel: 'naver', accountId: '123' }).error).toBeTruthy();
    expect(normalizeConnectRequestInput({ channel: 'meta', accountId: 'act_55555', note: ' 새 계정 ' }).value).toEqual({ channel: 'meta', accountId: '55555', note: '새 계정' });
  });
  it('승인하면 메타는 기존 계정에 더하고, 구글·카카오는 바꿔요', () => {
    expect(accountIdsAfterApproval('meta', { status: 'connected', account_id: '111', extra_account_ids: [] }, 'act_222')).toEqual(['111', '222']);
    expect(accountIdsAfterApproval('meta', { status: 'connected', account_id: '111', extra_account_ids: [] }, '111')).toEqual(['111']);
    expect(accountIdsAfterApproval('meta', null, '333')).toEqual(['333']);
    expect(accountIdsAfterApproval('google', { status: 'connected', account_id: '1111111111' }, '222-222-2222')).toEqual(['2222222222']);
  });
  it('계정 번호는 앞뒤만 보여주고, 키 확인은 한 시간에 10번까지', () => {
    expect(accountIdHint('1234567')).toBe('12•••67');
    let t = 0; const limiter = createAttemptLimiter({ max: 2, windowMs: 1000, now: () => t });
    expect([limiter.allow('a'), limiter.allow('a'), limiter.allow('a'), limiter.allow('b')]).toEqual([true, true, false, true]);
    t = 2000; expect(limiter.allow('a')).toBe(true);
  });
  it('서버는 광고주 계정만 자기 광고주에 연결하고, 승인은 직원만 해요', () => {
    const server = readFileSync('server.mjs', 'utf8');
    const mine = server.slice(server.indexOf("if (pathname === '/api/my-media'"), server.indexOf("if (pathname === '/api/media-connect-requests'"));
    expect(mine).toContain("if (ownIds.length !== 1) return sendJson(res, 403");
    expect(mine).toContain('DUPLICATE_ACCOUNT_MESSAGE');
    expect(mine).not.toMatch(/api_key_encrypted AS|secret_key_encrypted AS|decryptSecret/);
    const staff = server.slice(server.indexOf("if (pathname === '/api/media-connect-requests'"), server.indexOf('// ── 광고주 AI 키 연결'));
    expect(staff).toContain("if (requester.isAdvertiserAccount) return sendJson(res, 403");
    expect(staff).toContain("denyUnlessPermitted(res, requester, 'advertisers.manage')");
    expect(staff).toContain('findOtherAdvertiserWithAccount');
    expect(readFileSync('db/schema.sql', 'utf8')).toContain('CREATE TABLE IF NOT EXISTS media_connect_requests');
  });
});
