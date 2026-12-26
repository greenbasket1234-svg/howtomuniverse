import { describe, expect, it } from 'vitest';
import { GB_ADMIN_URL, GB_LAUNCH_PATH, universeMenuGroups } from '../data/universeMenu';
import { gbLaunchTarget } from '../control/studioLaunch';
import { canSeeUnitItem } from '../layouts/useVisibleMenuGroups';
import type { HubMe } from '../control/hubApi';

const gbUnit = (launchUrl: string | null) => ({ code: 'gb', name: '그린바스켓', status: 'active' as const, serviceUrl: 'https://greenbasket-shop-production.up.railway.app', role: 'admin' as const, launchUrl });
const me = (units: HubMe['units'], ready = true): HubMe => ({ ready, units });
const START = 'https://greenbasket-shop-production.up.railway.app/api/admin/sso/start';

describe('유니버스 → 그린바스켓 관리자 링크', () => {
  it('왼쪽 메뉴 서비스 묶음에서 HOWTO PLAY 바로 아래에 있습니다', () => {
    const keys = universeMenuGroups.map(g => g.key);
    expect(keys.indexOf('greenbasket')).toBe(keys.indexOf('howtoplay') + 1);
    const group = universeMenuGroups.find(g => g.key === 'greenbasket');
    expect(group?.staffOnly).toBe(true);
    expect(group?.items).toEqual([expect.objectContaining({ key: 'greenbasket-admin', path: GB_LAUNCH_PATH, external: true })]);
    expect(universeMenuGroups.find(g => g.key === 'plus')?.items.some(i => i.key === 'greenbasket')).toBe(false);
  });
  it('메뉴는 대표와 그린바스켓 권한이 있는 직원에게만 보입니다', () => {
    expect(canSeeUnitItem('greenbasket', { isOwner: true, isAdvertiser: false, hubUnits: null })).toBe(true);
    expect(canSeeUnitItem('greenbasket', { isOwner: false, isAdvertiser: false, hubUnits: new Set(['gb']) })).toBe(true);
    expect(canSeeUnitItem('greenbasket', { isOwner: false, isAdvertiser: false, hubUnits: new Set(['ad', 'studio']) })).toBe(false);
    expect(canSeeUnitItem('greenbasket', { isOwner: false, isAdvertiser: false, hubUnits: null })).toBe(false);
    expect(canSeeUnitItem('greenbasket', { isOwner: false, isAdvertiser: true, hubUnits: new Set(['gb']) })).toBe(false);
    expect(canSeeUnitItem('greenbasket-admin', { isOwner: false, isAdvertiser: false, hubUnits: new Set(['ad']) })).toBe(false);
    expect(canSeeUnitItem('content-studio', { isOwner: false, isAdvertiser: false, hubUnits: null })).toBe(true);
  });
  it('권한 있는 사람은 관리자 /api/admin/sso/start 로 갑니다', () => {
    expect(gbLaunchTarget(me([gbUnit(START)]), { isOwner: true, isAdvertiser: false }, GB_ADMIN_URL)).toEqual({ kind: 'go', url: START });
    expect(gbLaunchTarget(me([gbUnit(START)]), { isOwner: false, isAdvertiser: false }, GB_ADMIN_URL)).toEqual({ kind: 'go', url: START });
  });
  it('대표는 연결 전이면 예전 관리자 주소로, 권한 없는 직원·광고주는 막습니다', () => {
    expect(gbLaunchTarget(me([], false), { isOwner: true, isAdvertiser: false }, GB_ADMIN_URL)).toEqual({ kind: 'go', url: GB_ADMIN_URL });
    expect(gbLaunchTarget(me([gbUnit(null)]), { isOwner: true, isAdvertiser: false }, GB_ADMIN_URL)).toEqual({ kind: 'go', url: GB_ADMIN_URL });
    expect(gbLaunchTarget(me([]), { isOwner: false, isAdvertiser: false }, GB_ADMIN_URL)).toEqual({ kind: 'denied' });
    expect(gbLaunchTarget(null, { isOwner: false, isAdvertiser: false }, GB_ADMIN_URL)).toEqual({ kind: 'denied' });
    expect(gbLaunchTarget(me([gbUnit(START)]), { isOwner: false, isAdvertiser: true }, GB_ADMIN_URL)).toEqual({ kind: 'denied' });
  });
});
