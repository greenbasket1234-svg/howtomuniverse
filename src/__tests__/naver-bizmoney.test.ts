import { describe, expect, it } from 'vitest';
import { bizmoneyRunRecord, bizmoneyTransition, isBizmoneyEmpty, parseBizmoneyResponse, BIZMONEY_CHECK_MINUTES } from '../../lib/naverBizmoney.mjs';

describe('네이버 비즈머니 응답 정리', () => {
  it('잔액·잠금 값을 읽는다', () => {
    expect(parseBizmoneyResponse({ customerId: 1, bizmoney: 15000, budgetLock: false, refundLock: true })).toEqual({ balance: 15000, budgetLock: false, refundLock: true });
  });
  it('배열로 와도 첫 행을 쓴다', () => {
    expect(parseBizmoneyResponse([{ bizmoney: '0' }])).toEqual({ balance: 0, budgetLock: false, refundLock: false });
  });
  it('잔액을 읽을 수 없으면 null (0원으로 꾸미지 않음)', () => {
    expect(parseBizmoneyResponse(null)).toBeNull();
    expect(parseBizmoneyResponse({})).toBeNull();
    expect(parseBizmoneyResponse({ bizmoney: 'abc' })).toBeNull();
  });
  it('0원 이하만 없음으로 본다', () => {
    expect(isBizmoneyEmpty(0)).toBe(true);
    expect(isBizmoneyEmpty(-10)).toBe(true);
    expect(isBizmoneyEmpty(1)).toBe(false);
    expect(isBizmoneyEmpty(null)).toBe(false);
  });
});

describe('바뀐 순간에만 기록', () => {
  it('처음 확인했는데 이미 0원이면 기록한다', () => {
    expect(bizmoneyTransition(null, 0)).toBe('exhausted');
  });
  it('잔액이 있다가 0원이 되면 기록한다', () => {
    expect(bizmoneyTransition({ exhausted: false }, 0)).toBe('exhausted');
  });
  it('계속 0원이면 다시 기록하지 않는다', () => {
    expect(bizmoneyTransition({ exhausted: true }, 0)).toBe('none');
  });
  it('0원이었다가 충전되면 충전 기록을 남긴다', () => {
    expect(bizmoneyTransition({ exhausted: true }, 50000)).toBe('recovered');
  });
  it('계속 잔액이 있으면 기록하지 않는다', () => {
    expect(bizmoneyTransition(null, 50000)).toBe('none');
    expect(bizmoneyTransition({ exhausted: false }, 50000)).toBe('none');
  });
});

describe('처리 기록 문구', () => {
  it('0원은 실패로, 광고주 이름과 잔액을 남긴다', () => {
    const rec = bizmoneyRunRecord({ event: 'exhausted', balance: 0, advertiserName: '테스트광고주', accountId: '123' });
    expect(rec.status).toBe('failed');
    expect(rec.ruleName).toBe('네이버 비즈머니 · 테스트광고주');
    expect(rec.error).toContain('₩0');
    expect(rec.result).toEqual({ event: 'exhausted', balance: 0, accountId: '123', advertiserName: '테스트광고주' });
  });
  it('충전은 완료로 남긴다', () => {
    const rec = bizmoneyRunRecord({ event: 'recovered', balance: 30000, advertiserName: 'A', accountId: '1' });
    expect(rec.status).toBe('success');
    expect(rec.error).toBeNull();
    expect(rec.result.event).toBe('recovered');
  });
  it('정각 동기화와 겹치지 않는 분에 확인한다', () => {
    expect(BIZMONEY_CHECK_MINUTES).not.toContain(0);
  });
});
