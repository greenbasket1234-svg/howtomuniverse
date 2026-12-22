import { describe, expect, it } from 'vitest';
import { sortBizmoneyForHome } from '../features/home/NaverBizmoneyCard';
import type { NaverBizmoneyStatus } from '../utils/aiActionsApi';

const row = (name: string, balance: number | null, exhausted: boolean): NaverBizmoneyStatus => ({
  advertiser_id: name, advertiser_name: name, account_id: `acc-${name}`, balance, budget_lock: false,
  exhausted, exhausted_since: null, checked_at: '2026-12-17T00:05:00Z', last_error: null,
});

describe('홈 화면 네이버 비즈머니 잔액', () => {
  it('잔액 0원 계정을 먼저, 그다음 잔액이 적은 순서로 보여준다', () => {
    const sorted = sortBizmoneyForHome([row('가', 50000, false), row('나', 0, true), row('다', 3000, false)], '');
    expect(sorted.map(r => r.advertiser_name)).toEqual(['나', '다', '가']);
  });
  it('광고주를 고르면 그 광고주 계정만 보여준다', () => {
    const sorted = sortBizmoneyForHome([row('땡큐파머스', 1000, false), row('리얼메타', 0, true)], '땡큐파머스');
    expect(sorted.map(r => r.advertiser_name)).toEqual(['땡큐파머스']);
  });
  it('잔액을 한 번도 읽지 못한 계정(balance 없음)은 0원 계정보다 뒤, 정상 계정보다도 뒤에 둔다', () => {
    const sorted = sortBizmoneyForHome([row('실패', null, false), row('정상', 297913, false), row('비었음', 0, true)], '');
    expect(sorted.map(r => r.advertiser_name)).toEqual(['비었음', '정상', '실패']);
  });
});
