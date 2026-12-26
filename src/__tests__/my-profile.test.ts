import { describe, expect, it } from 'vitest';
import { buildMyProfile } from '../../lib/myProfile.mjs';

describe('설정 > 내 정보', () => {
  it('팀원은 로그인한 계정의 이름·이메일·직책·역할을 보여 준다', () => {
    const p = buildMyProfile(
      { id: 'u1', name: '김팀원', email: 'a@example.com', status: 'active', isOwner: false, advertiserIds: ['x', 'y'] },
      { row: { title: '마케터', last_login_at: '2026-12-26T01:00:00Z' }, roleNames: ['마케터'], ownerTitle: '대표이사' });
    expect(p).toEqual({ name: '김팀원', email: 'a@example.com', title: '마케터', status: 'active', roleNames: ['마케터'], advertiserCount: 2, lastLoginAt: '2026-12-26T01:00:00.000Z' });
  });
  it('최초 관리자는 환경변수 직책과 전체 광고주로 보여 준다', () => {
    const p = buildMyProfile({ id: 'owner', name: '대표', email: 'o@example.com', status: 'active', isOwner: true, advertiserIds: null }, { ownerTitle: '대표이사' });
    expect(p).toMatchObject({ title: '대표이사', roleNames: ['최초 관리자'], advertiserCount: null, lastLoginAt: null });
  });
  it('담당 범위가 빈 계정은 전체로 표시하지 않는다', () => {
    expect(buildMyProfile({ name: 'a', advertiserIds: [] }).advertiserCount).toBe(0);
  });
});
