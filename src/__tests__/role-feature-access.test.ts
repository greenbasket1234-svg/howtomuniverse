import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAFF_BASE_PERMISSIONS } from '../../lib/authHelpers.mjs';
import { ROLE_CONTROLLED_FEATURES, STAFF_BASE_FEATURE_KEYS, roleFeatureStatus } from '../control/roleFeatureAccess';

describe('기능별 이용 권한 표', () => {
  it('서버가 검사하는 권한 key와 표의 행이 정확히 같다', () => {
    const server = readFileSync('server.mjs', 'utf8');
    const checked = new Set([...server.matchAll(/(?:hasPermission\(\w+(?:\.\w+)?|denyUnlessPermitted\(res, \w+(?:\.\w+)?), '([\w.]+)'\)/g)].map(m => m[1]));
    checked.add('settlement.manage'); // lib/adLedger.mjs의 SETTLEMENT_PERMISSION
    checked.add('hub.dashboard.view'); // lib/hub/dashboard/cards.mjs의 DASHBOARD_PERMISSION
    expect(ROLE_CONTROLLED_FEATURES.map(f => f.featureKey).sort()).toEqual([...checked].sort());
  });
  it('직원 기본 권한이 서버와 같다', () => {
    expect([...STAFF_BASE_FEATURE_KEYS].sort()).toEqual([...STAFF_BASE_PERMISSIONS].sort());
  });
  it('실제 접근 상태를 돌려준다', () => {
    const staff = { scope: 'internal' as const, permission_keys: ['campaign.edit'] };
    const advertiser = { scope: 'advertiser' as const, permission_keys: ['dashboard.view', 'reports.view'] };
    expect(roleFeatureStatus(staff, 'campaign.edit')).toBe('allowed');
    expect(roleFeatureStatus(staff, 'settings.manage')).toBe('staff-default');
    expect(roleFeatureStatus(staff, 'automation.manage')).toBe('blocked');
    expect(roleFeatureStatus(advertiser, 'settings.manage')).toBe('blocked');
    expect(roleFeatureStatus(advertiser, 'reports.view')).toBe('advertiser-blocked');
  });
});
