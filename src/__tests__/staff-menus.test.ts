import { describe, expect, it } from 'vitest';
import { STAFF_BASE_PERMISSIONS, isFullScopeStaff as serverIsStaff, withStaffBasePermissions } from '../../lib/authHelpers.mjs';
import { isFullScopeStaff } from '../utils/staffAccess';
import { activeUniverseGroup, isAdminOnlyPath, universeMenuGroups, universeMenuTabsFor } from '../data/universeMenu';

describe('회사 직원 기본 권한', () => {
  it('전체 광고주를 담당하는 내부 계정은 광고주·설정 권한을 늘 갖는다', () => {
    const keys = withStaffBasePermissions(['dashboard.view', 'advertisers.view'], false, null);
    for (const key of STAFF_BASE_PERMISSIONS) expect(keys).toContain(key);
    expect(keys.filter((k: string) => k === 'advertisers.view')).toHaveLength(1);
    expect(keys).not.toContain('admin.system.manage');
    expect(keys).not.toContain('admin.users.manage');
    expect(keys).toContain('admin.plans.manage');
  });
  it('광고주 일부만 담당하는 팀원·광고주 계정은 역할 권한만 쓴다', () => {
    expect(withStaffBasePermissions(['dashboard.view'], false, ['adv-1'])).toEqual(['dashboard.view']);
    expect(withStaffBasePermissions(['dashboard.view'], false, [])).toEqual(['dashboard.view']);
    expect(withStaffBasePermissions(['dashboard.view'], true, ['adv-1'])).toEqual(['dashboard.view']);
    expect(withStaffBasePermissions(null, true, null)).toEqual([]);
  });
  it('서버와 화면이 같은 기준으로 직원을 판단한다', () => {
    const cases: Array<[boolean, string[] | null]> = [[false, null], [false, ['a']], [false, []], [true, ['a']], [true, null]];
    for (const [isAdv, ids] of cases) {
      expect(isFullScopeStaff({ isAdvertiserAccount: isAdv, advertiserIds: ids })).toBe(serverIsStaff(isAdv, ids));
    }
    expect(isFullScopeStaff(null)).toBe(false);
  });
});

describe('직원 메뉴', () => {
  it('광고주·설정 대메뉴는 관리자 전용이 아니라 직원에게도 보인다', () => {
    for (const key of ['advertisers', 'settings'] as const) {
      const group = universeMenuGroups.find(g => g.key === key)!;
      expect(group.adminOnly).toBeFalsy();
      expect(group.staffOnly).toBe(true);
    }
  });
  it('/admin 화면만 관리자 전용 경로로 본다', () => {
    expect(isAdminOnlyPath('/admin')).toBe(true);
    expect(isAdminOnlyPath('/admin/roles')).toBe(true);
    expect(isAdminOnlyPath('/advertisers')).toBe(false);
    expect(isAdminOnlyPath('/settings/control/team')).toBe(false);
    expect(isAdminOnlyPath('/administrator')).toBe(false);
    // 구독 상품·결제 내역은 직원에게도 엽니다.
    expect(isAdminOnlyPath('/admin/plans')).toBe(false);
    expect(isAdminOnlyPath('/admin/payments')).toBe(false);
    expect(isAdminOnlyPath('/admin/plans/x')).toBe(true);
  });
});

describe('업무 메뉴', () => {
  it('장부·업무요청·정산·보고 체크는 업무 메뉴에 있고 직원만 본다', () => {
    const work = universeMenuGroups.find(g => g.key === 'work')!;
    expect(work.staffOnly).toBe(true);
    expect(work.label).toBe('회사 업무');
    expect(work.items.map(i => i.key)).toEqual(['company-dashboard', 'work-chat', 'work-calendar', 'work-mail', 'ad-ledger', 'work-requests', 'expense-requests', 'attendance', 'commission-settlement', 'finance-ledger']);
    expect(work.items.find(i => i.key === 'work-requests')!.label).toBe('업무요청');
    const all = universeMenuGroups.flatMap(g => g.items.flatMap(i => [i.key, ...(i.tabs ?? []).map(t => t.key)]));
    expect(all.filter(k => k === 'ad-ledger')).toHaveLength(2); // 메뉴 하나 + 첫 탭
    expect(all.filter(k => k === 'commission-settlement')).toHaveLength(2); // 메뉴 하나 + 첫 탭
    expect(universeMenuGroups.find(g => g.key === 'advertisers')!.items.some(i => i.key === 'ad-ledger')).toBe(false);
  });
  it('업무 화면 주소는 업무 메뉴로', () => {
    for (const p of ['/work/ledger', '/work/ledger/history', '/work/requests', '/work/requests/funds', '/work/settlement', '/work/settlement/rates', '/commission-settlement', '/work/expenses/etc', '/work/attendance/leave']) expect(activeUniverseGroup(p)).toBe('work');
    expect(universeMenuTabsFor('/work/requests/commission')?.map(t => t.label)).toEqual(['전체', '신규·이관', '내용 변경', '수수료지급', '광고비 입출금', '세금계산서']);
    expect(universeMenuTabsFor('/work/settlement/rates')?.map(t => t.label)).toEqual(['월 정산', '수수료율', '예전 수당 계산']);
    expect(universeMenuTabsFor('/commission-settlement')?.map(t => t.label)).toEqual(['월 정산', '수수료율', '예전 수당 계산']);
    expect(universeMenuTabsFor('/work/attendance/settings')?.map(t => t.label)).toEqual(['출퇴근', '연차', '사무실 IP']);
    expect(universeMenuTabsFor('/work/expenses/greenbasket')?.map(t => t.label)).toEqual(['전체', '하우투엠', '그린바스켓', '기타']);
    expect(universeMenuTabsFor('/work/ledger/partners')?.map(t => t.label)).toEqual(['장부', '영업 경로', '변경 기록']);
  });
});
