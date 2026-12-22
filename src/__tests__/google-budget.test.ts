import { describe, expect, it } from 'vitest';
import { accountLocalTime, summarizeGoogleBudget, GOOGLE_BUDGET_MINUTES } from '../../lib/googleBudget.mjs';
import { BIZMONEY_CHECK_MINUTES } from '../../lib/naverBizmoney.mjs';
import { googleBudgetText, isGoogleBudgetEmpty, sortGoogleBudgetForHome, type GoogleBudgetStatus } from '../features/home/GoogleBudgetCard';

const NOW = '2026-12-22 16:00:00';
const budget = (over: Record<string, unknown> = {}) => ({ accountBudget: {
  status: 'APPROVED', approvedStartDateTime: '2026-12-01 00:00:00', approvedEndTimeType: 'FOREVER',
  adjustedSpendingLimitMicros: '1000000000000', amountServedMicros: '250000000000', ...over,
} });

describe('구글 계정 예산 정리', () => {
  it('잔여예산은 조정된 한도에서 사용액을 뺀 값이다', () => {
    expect(summarizeGoogleBudget([budget()], NOW)).toEqual({ state: 'limited', limit: 1000000, used: 250000, remaining: 750000 });
  });
  it('사용액이 비어 오면 아직 쓰지 않은 것으로 본다', () => {
    expect(summarizeGoogleBudget([budget({ amountServedMicros: undefined })], NOW).remaining).toBe(1000000);
  });
  it('무제한이면 금액을 만들지 않는다', () => {
    const r = summarizeGoogleBudget([budget({ adjustedSpendingLimitMicros: undefined, adjustedSpendingLimitType: 'INFINITE' })], NOW);
    expect(r).toMatchObject({ state: 'unlimited', limit: null, remaining: null });
  });
  it('예산이 없거나, 끝났거나, 시작 전이면 예산 없음이다', () => {
    expect(summarizeGoogleBudget([], NOW).state).toBe('none');
    expect(summarizeGoogleBudget([budget({ approvedEndTimeType: undefined, approvedEndDateTime: '2026-12-10 00:00:00' })], NOW).state).toBe('none');
    expect(summarizeGoogleBudget([budget({ approvedStartDateTime: '2027-01-01 00:00:00' })], NOW).state).toBe('none');
  });
  it('지난달 예산이 아니라 지금 적용 중인 예산을 쓴다', () => {
    const old = budget({ approvedStartDateTime: '2026-11-01 00:00:00', approvedEndTimeType: undefined, approvedEndDateTime: '2026-11-30 23:59:59', adjustedSpendingLimitMicros: '5000000' });
    expect(summarizeGoogleBudget([old, budget()], NOW).limit).toBe(1000000);
  });
  it('한도를 읽지 못하면 0원으로 두지 않고 오류를 낸다', () => {
    expect(() => summarizeGoogleBudget([budget({ adjustedSpendingLimitMicros: undefined })], NOW)).toThrow();
  });
  it('계정 시간대 기준 시각을 만든다', () => {
    expect(accountLocalTime('Asia/Seoul', new Date('2026-12-22T15:00:00Z'))).toBe('2026-12-23 00:00:00');
  });
  it('비즈머니 확인과 같은 시각에 돌지 않는다', () => {
    expect(GOOGLE_BUDGET_MINUTES.some((m: number) => BIZMONEY_CHECK_MINUTES.includes(m))).toBe(false);
  });
});

const row = (name: string, state: GoogleBudgetStatus['state'], remaining: number | null): GoogleBudgetStatus => ({
  advertiser_id: name, advertiser_name: name, account_id: name, state, currency: 'KRW', limit_amount: remaining === null ? null : 100000,
  used_amount: 5000, remaining_amount: remaining, checked_at: null, last_error: null,
});

describe('홈 화면 구글 잔여예산', () => {
  it('잔여예산이 적은 순, 금액이 없는 계정은 뒤에 둔다', () => {
    const rows = [row('실패', null, null), row('없음', 'none', null), row('무제한', 'unlimited', null), row('많음', 'limited', 9000), row('소진', 'limited', 0)];
    expect(sortGoogleBudgetForHome(rows, '').map(r => r.advertiser_name)).toEqual(['소진', '많음', '무제한', '없음', '실패']);
  });
  it('한도가 없는 계정은 0원이나 소진으로 보이지 않는다', () => {
    for (const r of [row('a', 'unlimited', null), row('b', 'none', null), row('c', null, null)]) {
      expect(isGoogleBudgetEmpty(r)).toBe(false);
      expect(googleBudgetText(r).main).not.toMatch(/₩|0/);
    }
  });
});
