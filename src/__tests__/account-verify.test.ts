import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error 서버용 mjs 모듈
import { verificationTarget, verifyAccount } from '../../lib/accountVerify.mjs';
import { linkView } from '../utils/linkStatus';

const naver = { channel: 'naver', status: 'connected', account_id: '1032835', api_key: 'k', secret_key: 's' };
const authFailed = Object.assign(new Error('Auth Failed · status 403'), { httpStatus: 403 });

describe('연동 저장 전 확인 대상', () => {
  it('새 네이버 계정은 확인한다', () => {
    expect(verificationTarget(naver, null)).toEqual({ channel: 'naver', accountId: '1032835', apiKey: 'k', secretKey: 's' });
  });
  it('광고주 정보 수정처럼 바뀐 것이 없으면 확인하지 않는다', () => {
    expect(verificationTarget({ channel: 'naver', status: 'connected', account_id: '1032835' }, naver)).toBeNull();
    expect(verificationTarget({ channel: 'google', status: 'connected', account_id: '123-456-7890' }, { status: 'connected', account_id: '1234567890' })).toBeNull();
    expect(verificationTarget({ channel: 'meta', status: 'connected', account_id: '406545493512006' }, { status: 'connected', account_id: 'act_406545493512006' })).toBeNull();
  });
  it('고객 ID만 바꿔도 저장된 키로 다시 확인한다', () => {
    expect(verificationTarget({ channel: 'naver', account_id: '2819799' }, naver)).toEqual({ channel: 'naver', accountId: '2819799', apiKey: 'k', secretKey: 's' });
  });
  it('Meta는 새로 더한 계정만 확인하고, 빼기는 확인하지 않는다', () => {
    const current = { status: 'connected', account_id: '111111', extra_account_ids: ['222222'] };
    expect(verificationTarget({ channel: 'meta', account_ids: ['111111', '222222', '333333'] }, current)?.accountIds).toEqual(['333333']);
    expect(verificationTarget({ channel: 'meta', account_ids: ['111111'] }, current)).toBeNull();
  });
  it('해제와 커넥터가 없는 매체는 확인하지 않는다', () => {
    expect(verificationTarget({ channel: 'naver', _remove: true }, naver)).toBeNull();
    expect(verificationTarget({ channel: 'cafe24', status: 'disconnected', account_id: '' }, null)).toBeNull();
    expect(verificationTarget({ channel: 'naver_gfa', status: 'connected', account_id: '1' }, null)).toBeNull();
  });
});

describe('확인 결과 안내', () => {
  const target = verificationTarget(naver, null);
  it('성공하면 통과한다', async () => {
    const check = vi.fn().mockResolvedValue([]);
    await expect(verifyAccount(target, { naver: check })).resolves.toBeUndefined();
    expect(check).toHaveBeenCalledOnce();
  });
  it('인증 실패는 연동되지 않았다고 알리고, 로그아웃되지 않게 400을 쓴다', async () => {
    const error = await verifyAccount(target, { naver: async () => { throw authFailed; } }).catch((e: unknown) => e) as Error & { status: number };
    expect(error.message).toContain('네이버 계정이 연동되지 않았어요');
    expect(error.message).toContain('CUSTOMER_ID');
    expect(error.status).toBe(400);
  });
  it('응답이 없으면 키 문제라고 하지 않는다', async () => {
    const error = await verifyAccount(target, { naver: () => new Promise(() => {}) }, { timeoutMs: 10 }).catch((e: unknown) => e) as Error;
    expect(error.message).toContain('응답하지 않아');
    expect(error.message).not.toContain('Secret Key');
  });
});

describe('연동 상태 표시', () => {
  it('마지막 수집이 실패했으면 연결됨으로 보이지 않는다', () => {
    expect(linkView({ status: '연결됨', lastError: 'Auth Failed · status 403' })).toMatchObject({ label: '인증 오류', tone: 'danger' });
    expect(linkView({ status: '연결됨', lastError: 'Google Ads API HTTP 500' })).toMatchObject({ label: '수집 오류', tone: 'danger' });
    expect(linkView({ status: '연결됨' })).toMatchObject({ label: '연결됨', tone: 'success' });
    expect(linkView(undefined).label).toBe('미연동');
  });
});
