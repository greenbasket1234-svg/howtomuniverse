import { describe, expect, it } from 'vitest';
import {
  MAX_META_ACCOUNTS_PER_ADVERTISER, accountFailureMessage, accountIdsOfRow, bareMetaAccountId,
  mergeDailyRowsByDate, metaAccountLabel, normalizeMetaAccountIdList, splitAccountIds,
} from '../../lib/metaAccounts.mjs';

describe('광고주 한 곳에 Meta 광고계정 여러 개', () => {
  it('계정 목록을 정리한다: act_ 제거, 숫자만, 중복 제거, 순서 유지', () => {
    expect(normalizeMetaAccountIdList(['act_111222', ' 333444 ', '111222', 'abc', '', null, 'act_555666']))
      .toEqual(['111222', '333444', '555666']);
    expect(normalizeMetaAccountIdList('111222')).toEqual([]);
  });

  it(`최대 ${MAX_META_ACCOUNTS_PER_ADVERTISER}개까지만 받는다`, () => {
    const many = Array.from({ length: 15 }, (_, i) => String(100000 + i));
    expect(normalizeMetaAccountIdList(many)).toHaveLength(MAX_META_ACCOUNTS_PER_ADVERTISER);
  });

  it('저장 행에서 계정 전부를 꺼낸다: 기존 광고주(추가 계정 없음)는 하나 그대로', () => {
    expect(accountIdsOfRow({ account_id: '111222' })).toEqual(['111222']);
    expect(accountIdsOfRow({ account_id: '111222', extra_account_ids: [] })).toEqual(['111222']);
    expect(accountIdsOfRow({ account_id: 'act_111222', extra_account_ids: ['333444', '111222'] })).toEqual(['act_111222', '333444']);
    expect(accountIdsOfRow(null)).toEqual([]);
  });

  it('첫 계정은 account_id, 나머지는 extra_account_ids로 나눈다', () => {
    expect(splitAccountIds(['1', '2', '3'])).toEqual({ account_id: '1', extra_account_ids: ['2', '3'] });
    expect(splitAccountIds([])).toEqual({ account_id: null, extra_account_ids: [] });
  });

  it('계정별 일별 성과를 날짜별로 더한다', () => {
    const a = [
      { date: '2026-12-15', impressions: 100, clicks: 10, spend: 1000, dbCount: 1, purchases: 0, revenue: 0 },
      { date: '2026-12-16', impressions: 200, clicks: 20, spend: 2000, dbCount: 2, purchases: 1, revenue: 5000 },
    ];
    const b = [
      { date: '2026-12-16', impressions: 50, clicks: 5, spend: 500, dbCount: 1, purchases: 0, revenue: 0, addToCart: 3 },
      { date: '2026-12-17', impressions: 70, clicks: 7, spend: 700, dbCount: 0, purchases: 0, revenue: 0 },
    ];
    expect(mergeDailyRowsByDate([a, b])).toEqual([
      { date: '2026-12-15', impressions: 100, clicks: 10, spend: 1000, dbCount: 1, purchases: 0, revenue: 0 },
      { date: '2026-12-16', impressions: 250, clicks: 25, spend: 2500, dbCount: 3, purchases: 1, revenue: 5000, addToCart: 3 },
      { date: '2026-12-17', impressions: 70, clicks: 7, spend: 700, dbCount: 0, purchases: 0, revenue: 0 },
    ]);
  });

  it('계정이 하나면 이름은 예전 그대로, 여러 개면 계정을 붙여 구분한다', () => {
    expect(metaAccountLabel({ advertiserName: '서울우리아이치과', accountId: '123456789', multiple: false })).toBe('서울우리아이치과 Meta');
    expect(metaAccountLabel({ advertiserName: '서울우리아이치과', accountId: 'act_123456789', accountName: '우리아이 2', multiple: true })).toBe('서울우리아이치과 Meta · 우리아이 2 (6789)');
    expect(metaAccountLabel({ advertiserName: '서울우리아이치과', accountId: '123456789', multiple: true })).toBe('서울우리아이치과 Meta · 계정 …6789');
  });

  it('실패 메시지에 계정을 붙인다', () => {
    expect(accountFailureMessage('act_987', new Error('권한 없음'))).toBe('광고계정 987: 권한 없음');
    expect(bareMetaAccountId(' act_42 ')).toBe('42');
  });
});
