import { describe, expect, it } from 'vitest';
import {
  ADVERTISER_ACTIVITY_ACTIONS,
  ADVERTISER_ACTIVITY_SQL,
  ACTIVITY_LOG_APPEND_ONLY_SQL,
  ALL_ADVERTISERS,
  describeAdvertiserActivity,
  parseBeforeId,
  scopeChangeEntries,
  subscriptionChanges,
  userIdsInActivity,
} from '../../lib/advertiserActivity.mjs';

const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';

describe('팀원 담당 범위 변경 → 광고주별 기록', () => {
  it('추가·제외된 광고주마다 한 줄씩', () => {
    expect(scopeChangeEntries(['a1', 'a2'], ['a2', 'a3'])).toEqual([
      { advertiserId: 'a3', change: 'added' },
      { advertiserId: 'a1', change: 'removed' },
    ]);
  });
  it('새 계정(빈 범위)에서 시작하면 모두 추가', () => {
    expect(scopeChangeEntries([], ['a1'])).toEqual([{ advertiserId: 'a1', change: 'added' }]);
  });
  it('전체 광고주로 바뀌거나 전체에서 줄면 * 한 줄', () => {
    expect(scopeChangeEntries(['a1'], null)).toEqual([{ advertiserId: ALL_ADVERTISERS, change: 'to_all' }]);
    expect(scopeChangeEntries(null, ['a1'])).toEqual([{ advertiserId: ALL_ADVERTISERS, change: 'from_all', advertiserIdsAfter: ['a1'] }]);
  });
  it('바뀐 게 없으면 기록 없음', () => {
    expect(scopeChangeEntries(null, null)).toEqual([]);
    expect(scopeChangeEntries(['a1', 'a2'], ['a2', 'a1'])).toEqual([]);
  });
});

describe('계약·구독 변경 요약', () => {
  it('바뀐 것만 사람이 읽는 말로', () => {
    const before = { plan_name: '베이직', status: 'active', renews_at: '2027-01-01T00:00:00Z', note: 'x', entitlements: { automationEnabled: false, blogPostsPerMonth: 4, menuKeys: ['home'] } };
    const after = { plan_name: '유니버스(AI 자동화)', status: 'active', renews_at: '2027-01-01T09:00:00Z', note: 'x', entitlements: { automationEnabled: true, blogPostsPerMonth: null, menuKeys: ['home', 'meta-leads'] } };
    expect(subscriptionChanges(before, after)).toEqual([
      '상품 베이직 → 유니버스(AI 자동화)',
      '자동화 사용 켬',
      '블로그 월 한도 4 → 제한 없음',
      '메타 잠재고객 메뉴 열림',
    ]);
  });
  it('같으면 빈 목록', () => {
    const row = { plan_name: 'A', status: 'active', entitlements: { blogEnabled: true } };
    expect(subscriptionChanges(row, { ...row })).toEqual([]);
  });
});

describe('기록 한 줄 만들기', () => {
  const names = { [U1]: '김매니저', [U2]: '이팀원' };
  it('담당자 지정: 처리자·대상 이름', () => {
    const item = describeAdvertiserActivity({ id: 7, action: 'advertiser_manager_assigned', createdAt: '2026-12-18T01:00:00Z', data: { advertiserId: 'a1', targetUserId: U2, actorId: U1, scopeWidened: true } }, { names });
    expect(item).toMatchObject({ id: '7', category: 'manager', categoryLabel: '담당자', title: '이팀원님을 내부 담당자로 지정', actor: '김매니저', result: 'success' });
    expect(item.detail).toContain('범위');
  });
  it('기록에 남긴 처리자 이름이 우선(계정이 지워져도 읽힘)', () => {
    const item = describeAdvertiserActivity({ id: 1, action: 'advertiser_account_disabled', data: { advertiserId: 'a1', email: 'c@x.kr', actorId: U1, actorName: '그때 이름' } }, { names });
    expect(item.actor).toBe('그때 이름');
    expect(item.category).toBe('permission');
  });
  it('전체 범위에서 줄어든 기록은 보는 광고주 기준 문장', () => {
    const row = { id: 2, action: 'user_scope_changed', data: { advertiserId: ALL_ADVERTISERS, change: 'from_all', advertiserIdsAfter: ['a1'], targetUserId: U2, actorId: 'owner' } };
    expect(describeAdvertiserActivity(row, { viewerAdvertiserId: 'a1', names }).detail).toContain('계속');
    expect(describeAdvertiserActivity(row, { viewerAdvertiserId: 'a2', names }).title).toContain('빠짐');
    expect(describeAdvertiserActivity(row, { viewerAdvertiserId: 'a2', names }).actor).toBe('대표 계정');
  });
  it('플랜 신청·연동', () => {
    expect(describeAdvertiserActivity({ id: 3, action: 'subscription_request', data: { event: 'approved', planName: '프로', actor: '박직원' } })).toMatchObject({ category: 'contract', title: '플랜 신청 승인', detail: '프로', actor: '박직원' });
    expect(describeAdvertiserActivity({ id: 4, action: 'channel_disconnected', data: { channel: 'naver' } })).toMatchObject({ category: 'connection', title: '네이버 광고계정 연결 해제', actor: '시스템' });
  });
});

describe('조회·저장 규칙', () => {
  it('광고주 하나(또는 전체 범위 기록)만, 정해진 종류만 읽음', () => {
    expect(ADVERTISER_ACTIVITY_SQL).toContain("(data->>'advertiserId') IN ($3, '*')");
    expect(ADVERTISER_ACTIVITY_SQL).toContain('action = ANY($2::text[])');
    expect(ADVERTISER_ACTIVITY_ACTIONS).toContain('advertiser_manager_assigned');
    expect(ADVERTISER_ACTIVITY_ACTIONS).not.toContain('login_success');
    expect(ADVERTISER_ACTIVITY_ACTIONS).not.toContain('sync_success');
  });
  it('수정·삭제·비우기를 막는 트리거', () => {
    const sql = ACTIVITY_LOG_APPEND_ONLY_SQL.join('\n');
    expect(sql).toContain('BEFORE UPDATE OR DELETE ON activity_logs');
    expect(sql).toContain('BEFORE TRUNCATE ON activity_logs');
  });
  it('다음 쪽 커서는 숫자만', () => {
    expect(parseBeforeId('123')).toBe('123');
    expect(parseBeforeId('1 OR 1=1')).toBeNull();
    expect(parseBeforeId(undefined)).toBeNull();
  });
  it('이름 찾을 사용자 ID 모음(대표 계정·잘못된 값 제외)', () => {
    expect(userIdsInActivity([{ data: { actorId: U1, targetUserId: U2 } }, { data: { actorId: 'owner', targetUserId: 'x' } }]).sort()).toEqual([U1, U2]);
  });
});
