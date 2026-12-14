/**
 * 광고주 계정이 다른 광고주 정보를 보지 못하게 하는 남은 2곳 점검:
 *  1) 전체 광고주 대상 자동화 규칙·실행 기록·알림(advertiser_id IS NULL)은 범위가 정해진 계정에 보이지 않음
 *  2) 광고주 계정의 범위는 "전체(null)"·빈 범위·여러 광고주로 바꿀 수 없고, 잘못 저장돼도 전체로 넓어지지 않음
 */
import { describe, it, expect } from 'vitest';
import { advertiserScopeOf, scopedAdvertiserClause, normalizeAdvertiserIds, validAdvertiserAccountScope, canAccessAdvertiser } from '../../lib/authHelpers.mjs';

const owner = { isOwner: true, advertiserIds: null, isAdvertiserAccount: false };
const allStaff = { isOwner: false, advertiserIds: null, isAdvertiserAccount: false };
const oneStaff = { isOwner: false, advertiserIds: ['a1'], isAdvertiserAccount: false };
const portal = { isOwner: false, advertiserIds: ['a1'], isAdvertiserAccount: true };
const brokenPortal = { isOwner: false, advertiserIds: null, isAdvertiserAccount: true };

describe('자동화 기록 범위 조건', () => {
  it('전체 광고주를 보는 계정은 조건이 없다', () => {
    for (const u of [owner, allStaff]) {
      const params: unknown[] = ['t'];
      expect(scopedAdvertiserClause(u, params)).toBeNull();
      expect(params).toEqual(['t']);
    }
  });
  it('범위가 정해진 계정은 자기 광고주 행만, 광고주 미지정(NULL) 행은 빼고 본다', () => {
    for (const u of [oneStaff, portal]) {
      const params: unknown[] = ['t', 'rule'];
      const clause = scopedAdvertiserClause(u, params);
      expect(clause).toBe('advertiser_id::text = ANY($3::text[])');
      expect(clause).not.toMatch(/IS NULL/);
      expect(params[2]).toEqual(['a1']);
    }
  });
  it('범위가 빈 광고주 계정은 아무것도 보지 않는다', () => {
    const params: unknown[] = [];
    expect(scopedAdvertiserClause(brokenPortal, params)).toBe('advertiser_id::text = ANY($1::text[])');
    expect(params[0]).toEqual([]);
  });
});

describe('광고주 계정 범위', () => {
  it('잘못 저장된 범위(null)는 전체가 아니라 빈 범위가 된다', () => {
    expect(normalizeAdvertiserIds(true, null)).toEqual([]);
    expect(normalizeAdvertiserIds(true, undefined)).toEqual([]);
    expect(normalizeAdvertiserIds(true, ['a1'])).toEqual(['a1']);
    expect(normalizeAdvertiserIds(false, null)).toBeNull();
    const u = { ...brokenPortal, advertiserIds: normalizeAdvertiserIds(true, null) };
    expect(advertiserScopeOf(u)).toEqual([]);
    expect(canAccessAdvertiser(u, 'a2')).toBe(false);
  });
  it('관리자 화면에서 광고주 1곳 외에는 저장할 수 없다', () => {
    expect(validAdvertiserAccountScope(['a1'])).toBe(true);
    expect(validAdvertiserAccountScope(null)).toBe(false);
    expect(validAdvertiserAccountScope([])).toBe(false);
    expect(validAdvertiserAccountScope(['a1', 'a2'])).toBe(false);
    expect(validAdvertiserAccountScope([''])).toBe(false);
  });
});
