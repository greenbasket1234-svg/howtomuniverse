import { describe, expect, it } from 'vitest';
import { CONTENT_STUDIO_URL, studioLink, universeMenuGroups } from '../data/universeMenu';
import { safeStudioNext, studioLaunchTarget } from '../control/studioLaunch';
import type { HubMe } from '../control/hubApi';

const studioUnit = (launchUrl: string | null) => ({ code: 'studio', name: '콘텐츠 제작소', status: 'active' as const, serviceUrl: 'https://studio.howtom.co.kr', role: 'member' as const, launchUrl });
const me = (units: HubMe['units'], ready = true): HubMe => ({ ready, units });

describe('유니버스 → 콘텐츠 제작소 링크', () => {
  it('왼쪽 메뉴의 콘텐츠 제작소는 /go/studio 를 거칩니다', () => {
    const item = universeMenuGroups.flatMap(g => g.items).find(i => i.key === 'content-studio');
    expect(item?.path).toBe('/go/studio');
    expect(item?.external).toBe(true);
  });
  it('studioLink는 제작소 안 경로를 next로 붙입니다', () => {
    expect(studioLink()).toBe('/go/studio');
    expect(studioLink('/production/blog?project=1')).toBe('/go/studio?next=%2Fproduction%2Fblog%3Fproject%3D1');
    expect(studioLink('production/ad')).toBe('/go/studio?next=%2Fproduction%2Fad');
  });
  it('next는 제작소 안 경로만 받습니다', () => {
    expect(safeStudioNext('/production/blog')).toBe('/production/blog');
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil', 'javascript:alert(1)', '', null, '/a\nb']) expect(safeStudioNext(bad as string)).toBe('/');
  });
  it('권한 있는 팀원은 제작소 /sso/start 로 갑니다', () => {
    const t = studioLaunchTarget(me([studioUnit('https://studio.howtom.co.kr/sso/start')]), true, '/production/blog');
    expect(t).toEqual({ kind: 'go', url: 'https://studio.howtom.co.kr/sso/start?next=%2Fproduction%2Fblog' });
  });
  it('다른 사이트 next는 제작소 첫 화면으로 바꿉니다', () => {
    const t = studioLaunchTarget(me([studioUnit('https://studio.howtom.co.kr/sso/start')]), true, 'https://evil.example');
    expect(t).toEqual({ kind: 'go', url: 'https://studio.howtom.co.kr/sso/start?next=%2F' });
  });
  it('제작소 권한이 없는 팀원은 막습니다', () => {
    expect(studioLaunchTarget(me([]), true, '/')).toEqual({ kind: 'denied' });
  });
  it('광고주·허브 준비 전·연결 정보 없음은 예전처럼 제작소 주소로 갑니다', () => {
    expect(studioLaunchTarget(me([studioUnit('https://studio.howtom.co.kr/sso/start')]), false, '/production/ad')).toEqual({ kind: 'go', url: `${CONTENT_STUDIO_URL}/production/ad` });
    expect(studioLaunchTarget(me([], false), true, '/')).toEqual({ kind: 'go', url: `${CONTENT_STUDIO_URL}/` });
    expect(studioLaunchTarget(null, true, '/')).toEqual({ kind: 'go', url: `${CONTENT_STUDIO_URL}/` });
    expect(studioLaunchTarget(me([studioUnit(null)]), true, '/x')).toEqual({ kind: 'go', url: `${CONTENT_STUDIO_URL}/x` });
  });
});
