import { describe, expect, it } from 'vitest';
import { advertiserGroupsFromKeys, defaultAdvertiserMenuKeys, ADVERTISER_MENU_CATALOG, readMenuKeys } from '../data/advertiserMenu';
import { isPaidMenuPath, universeMenuGroups } from '../data/universeMenu';

const allMenuKeys = new Set(universeMenuGroups.flatMap(g => g.items.flatMap(i => [i.key, ...(i.tabs ?? []).map(t => t.key)])));

describe('광고주 계정 좌측 메뉴 = 관리자 메뉴와 같은 이름·순서', () => {
  it('광고주 메뉴 목록의 모든 항목이 관리자 메뉴에 있다', () => {
    for (const item of ADVERTISER_MENU_CATALOG.flatMap(g => g.items)) {
      expect(allMenuKeys.has(item.menuKey ?? item.key), item.key).toBe(true);
    }
  });

  it('열어준 메뉴만 관리자 메뉴의 대메뉴·메뉴 이름으로 보여준다', () => {
    const groups = advertiserGroupsFromKeys(['dashboard', 'campaigns', 'keywords', 'creatives', 'report-center']);
    expect(groups.map(g => g.label)).toEqual(['광고 운영', '보고서', '자동화']);
    const ops = groups[0].items;
    expect(ops.map(i => i.label)).toEqual(['대시보드', 'AI 추천·조치', '매체별 광고 관리', '소재 관리']);
    // 대시보드는 '전체' 탭만 열려 있어 탭 줄이 없다
    expect(ops[0].tabs).toBeUndefined();
    expect(ops[0].path).toBe('/dashboard');
    // 매체별 광고 관리는 캠페인 전체·키워드 탭만 (메타·네이버 검색광고 탭은 빠짐)
    expect(ops[2].tabs?.map(t => t.key)).toEqual(['campaigns', 'keywords']);
    // 보고서 센터 탭 하나만이면 그 화면으로 바로
    expect(groups[1].items[0].path).toBe('/report-center');
    expect(groups[1].items[0].tabs).toBeUndefined();
  });

  it('직원 전용 메뉴(광고주·설정, 광고주별 대시보드, DB 데이터)는 광고주 계정에 나오지 않는다', () => {
    const groups = advertiserGroupsFromKeys(ADVERTISER_MENU_CATALOG.flatMap(g => g.items.map(i => i.key)));
    const labels = groups.map(g => g.label);
    expect(labels).not.toContain('광고주');
    expect(labels).not.toContain('설정');
    const keys = groups.flatMap(g => g.items.flatMap(i => [i.key, ...(i.tabs ?? []).map(t => t.key)]));
    expect(keys).not.toContain('advertiser-analysis');
    expect(keys).not.toContain('db-data');
    expect(keys).not.toContain('scheduled-jobs');
  });

  it('유료 메뉴는 체크하지 않아도 광고주 계정에 보인다(잠금은 플랜으로 정함)', () => {
    const groups = advertiserGroupsFromKeys(defaultAdvertiserMenuKeys(1));
    const items = groups.flatMap(g => g.items);
    expect(items.find(i => i.key === 'ai-actions')?.paid).toBe(true);
    expect(items.find(i => i.key === 'automation-overview')?.paid).toBe(true);
  });

  it('예전에 저장한 menuKeys(creatives 등)를 그대로 읽는다', () => {
    expect(readMenuKeys({ menuKeys: ['creatives', 'dashboard', 'unknown'] })).toEqual(['creatives', 'dashboard']);
    const items = advertiserGroupsFromKeys(['creatives']).flatMap(g => g.items);
    expect(items.some(i => i.key === 'creative-library')).toBe(true);
  });
});

describe('유료(자동화) 메뉴 주소', () => {
  it('AI 추천·조치와 자동화 메뉴 화면은 유료, 데이터 자동 수집은 아니다', () => {
    expect(isPaidMenuPath('/ai-actions')).toBe(true);
    expect(isPaidMenuPath('/ai-actions/rules')).toBe(true);
    expect(isPaidMenuPath('/automation/overview')).toBe(true);
    expect(isPaidMenuPath('/automation/scheduled-jobs')).toBe(true);
    expect(isPaidMenuPath('/automation/workflows')).toBe(true);
    expect(isPaidMenuPath('/automation/execution-logs')).toBe(true);
    expect(isPaidMenuPath('/automation/report-generation')).toBe(true);
    expect(isPaidMenuPath('/automation/data-collection')).toBe(false);
    expect(isPaidMenuPath('/dashboard')).toBe(false);
    expect(isPaidMenuPath('/insights/ai-recommendations')).toBe(false);
  });
});
