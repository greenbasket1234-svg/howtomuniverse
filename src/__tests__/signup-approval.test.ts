import { describe, expect, it } from 'vitest';
import { planStaffApprovalScope, cleanRoleIds, advertiserIdForApproval, isReusableRejectedSignup, SCOPE_REQUIRED_ERROR, SCOPE_ALL_DENIED_ERROR, SCOPE_OUTSIDE_ERROR } from '../../lib/signupApproval.mjs';
import { describeAdvertiserActivity } from '../../lib/advertiserActivity.mjs';

const fullStaff = { requesterAdvertiserIds: null, canAccess: () => true };
const scopedStaff = { requesterAdvertiserIds: ['a1'], canAccess: (id: string) => id === 'a1' };

describe('가입 신청을 회사 직원으로 승인할 때 담당 광고주 범위', () => {
  it('범위를 안 보내면 전체 광고주가 되지 않고 거부한다 (예전 버그)', () => {
    expect(planStaffApprovalScope({}, fullStaff)).toEqual({ ok: false, status: 400, error: SCOPE_REQUIRED_ERROR });
    expect(planStaffApprovalScope({ advertiserIds: [] }, fullStaff)).toEqual({ ok: false, status: 400, error: SCOPE_REQUIRED_ERROR });
    expect(planStaffApprovalScope({ advertiserIds: null }, fullStaff)).toEqual({ ok: false, status: 400, error: SCOPE_REQUIRED_ERROR });
    expect(planStaffApprovalScope({ allAdvertisers: 'true' }, fullStaff).ok).toBe(false);
  });
  it('전체 광고주는 직접 골랐을 때만, 전체 담당 관리자만 줄 수 있다', () => {
    expect(planStaffApprovalScope({ allAdvertisers: true }, fullStaff)).toEqual({ ok: true, advertiserIds: null });
    expect(planStaffApprovalScope({ allAdvertisers: true }, scopedStaff)).toEqual({ ok: false, status: 403, error: SCOPE_ALL_DENIED_ERROR });
  });
  it('고른 광고주만 담당하게 하고, 내 범위 밖 광고주는 막는다', () => {
    expect(planStaffApprovalScope({ advertiserIds: ['a1', 'a1', ' '] }, scopedStaff)).toEqual({ ok: true, advertiserIds: ['a1'] });
    expect(planStaffApprovalScope({ advertiserIds: ['a2'] }, scopedStaff)).toEqual({ ok: false, status: 403, error: SCOPE_OUTSIDE_ERROR });
    // 광고주를 고르면 allAdvertisers가 같이 와도 고른 광고주만
    expect(planStaffApprovalScope({ advertiserIds: ['a1'], allAdvertisers: true }, fullStaff)).toEqual({ ok: true, advertiserIds: ['a1'] });
  });
  it('역할 ID와 광고주 ID를 정리한다', () => {
    expect(cleanRoleIds(['r1', 'r1', '', null])).toEqual(['r1']);
    expect(cleanRoleIds(undefined)).toEqual([]);
    expect(advertiserIdForApproval({ advertiserId: ' adv-1 ' })).toBe('adv-1');
    expect(advertiserIdForApproval({})).toBe('');
    expect(advertiserIdForApproval({ advertiserId: 'x'.repeat(200) })).toBe('');
  });
});

describe('거절된 가입 신청 이메일 다시 쓰기', () => {
  it('거절된 직원 신청만 지우고 다시 쓸 수 있다', () => {
    expect(isReusableRejectedSignup({ status: 'rejected', is_advertiser_account: false, is_owner: false })).toBe(true);
    expect(isReusableRejectedSignup({ status: 'pending', is_advertiser_account: false, is_owner: false })).toBe(false);
    expect(isReusableRejectedSignup({ status: 'active', is_advertiser_account: false, is_owner: false })).toBe(false);
    expect(isReusableRejectedSignup({ status: 'rejected', is_advertiser_account: true, is_owner: false })).toBe(false);
    expect(isReusableRejectedSignup({ status: 'rejected', is_advertiser_account: false, is_owner: true })).toBe(false);
    expect(isReusableRejectedSignup(undefined)).toBe(false);
  });
});

describe('활동 기록 문구', () => {
  it('가입 신청을 광고주 계정으로 승인한 기록을 보여준다', () => {
    const r = describeAdvertiserActivity({ action: 'signup_approved', data: { email: 'a@b.com', advertiserId: 'a1', kind: 'advertiser' } } as never, { viewerAdvertiserId: 'a1' });
    expect(JSON.stringify(r)).toContain('광고주 포털 계정으로 승인');
  });
});
