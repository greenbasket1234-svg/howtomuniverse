import { describe, expect, it } from 'vitest';
import { addAdvertiserToScope, memberCoversAdvertiser, planManagerAssignment, validateContactInput } from '../../lib/advertiserManagers.mjs';
import { managerCandidateNote } from '../control/advertiserContactsApi';

const staffAll = { id: 'u1', status: 'active', is_advertiser_account: false, advertiser_ids: null };
const staffSome = { id: 'u2', status: 'active', is_advertiser_account: false, advertiser_ids: ['a1'] };

describe('내부 담당자 지정', () => {
  it('전체 담당 팀원과 범위 안 팀원은 범위를 바꾸지 않고 지정한다', () => {
    expect(planManagerAssignment({ target: staffAll, advertiserId: 'a9', requesterCanManageUsers: false })).toEqual({ ok: true, widenScope: false });
    expect(planManagerAssignment({ target: staffSome, advertiserId: 'a1', requesterCanManageUsers: false })).toEqual({ ok: true, widenScope: false });
  });
  it('범위 밖 팀원은 팀원 관리 권한이 있을 때만 범위를 넓혀 지정한다', () => {
    expect(planManagerAssignment({ target: staffSome, advertiserId: 'a2', requesterCanManageUsers: true })).toEqual({ ok: true, widenScope: true });
    const denied = planManagerAssignment({ target: staffSome, advertiserId: 'a2', requesterCanManageUsers: false });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.status).toBe(403);
  });
  it('광고주 계정·사용 중지 계정·없는 계정은 지정하지 않는다', () => {
    expect(planManagerAssignment({ target: { ...staffSome, is_advertiser_account: true }, advertiserId: 'a1', requesterCanManageUsers: true }).ok).toBe(false);
    expect(planManagerAssignment({ target: { ...staffAll, status: 'disabled' }, advertiserId: 'a1', requesterCanManageUsers: true }).ok).toBe(false);
    expect(planManagerAssignment({ target: null, advertiserId: 'a1', requesterCanManageUsers: true }).ok).toBe(false);
  });
  it('범위 계산', () => {
    expect(memberCoversAdvertiser(null, 'x')).toBe(true);
    expect(memberCoversAdvertiser([], 'x')).toBe(false);
    expect(addAdvertiserToScope(['a1'], 'a2')).toEqual(['a1', 'a2']);
    expect(addAdvertiserToScope(['a1'], 'a1')).toEqual(['a1']);
    expect(addAdvertiserToScope(null, 'a2')).toBeNull();
  });
  it('담당자 설명 문구', () => {
    expect(managerCandidateNote({ title: '팀장', status: 'active', scope: 'all', coversAdvertiser: true })).toBe('팀장 · 전체 광고주 담당');
    expect(managerCandidateNote({ title: '', status: 'invited', scope: 'some', coversAdvertiser: false })).toBe('직책 미설정 · 초대 수락 전 · 이 광고주는 담당 범위 밖');
  });
});

describe('광고주 회사 담당자 연락처 확인', () => {
  it('비어 있거나 올바른 값은 통과', () => {
    expect(validateContactInput({ email: '', phone: '' })).toBeNull();
    expect(validateContactInput({ email: 'kim@example.com', phone: '010-1234-5678' })).toBeNull();
  });
  it('잘못된 이메일·전화번호는 거절', () => {
    expect(validateContactInput({ email: 'kim@', phone: '' })).toMatch('이메일');
    expect(validateContactInput({ email: '', phone: '전화' })).toMatch('전화번호');
  });
});
