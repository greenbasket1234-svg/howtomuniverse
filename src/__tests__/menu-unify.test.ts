import { describe, expect, it } from 'vitest';
import { advertiserGroupsFromKeys, defaultAdvertiserMenuKeys, ADVERTISER_MENU_CATALOG, readMenuKeys } from '../data/advertiserMenu';
import { isFullyPaidItem, isMainMenuVisible, isPaidMenuPath, universeMenuGroups, universePermissionItems, UNIVERSE_MAIN_MENU_LABELS } from '../data/universeMenu';

const allMenuKeys = new Set(universeMenuGroups.flatMap(g => g.items.flatMap(i => [i.key, ...(i.tabs ?? []).map(t => t.key)])));

describe('광고주 계정 좌측 메뉴 = 관리자 메뉴와 같은 이름·순서', () => {
  it('광고주 메뉴 목록의 모든 항목이 관리자 메뉴에 있다', () => {
    for (const item of ADVERTISER_MENU_CATALOG.flatMap(g => g.items)) {
      expect(allMenuKeys.has(item.menuKey ?? item.key), item.key).toBe(true);
    }
  });

  it('열어준 메뉴만 관리자 메뉴의 대메뉴·메뉴 이름으로 보여준다', () => {
    const groups = advertiserGroupsFromKeys(['dashboard', 'campaigns', 'keywords', 'creatives', 'report-center']);
    expect(groups.map(g => g.label)).toEqual(['일반 관리', 'AI 광고 관리', '플러스 서비스', '콘텐츠·인사이트']);
    const general = groups[0].items;
    expect(general.map(i => i.label)).toEqual(['대시보드', '보고서', '소재·키워드', '광고 소통방', '승인·공유 자료']);
    // 대시보드는 전체·캠페인 관리 탭만 (매체별·분석 탭은 빠짐)
    expect(general[0].path).toBe('/dashboard');
    expect(general[0].tabs?.map(t => t.key)).toEqual(['dashboard', 'campaigns']);
    // 보고서 탭 하나만이면 그 화면으로 바로
    expect(general[1].path).toBe('/report-center');
    expect(general[1].tabs).toBeUndefined();
    // 소재·키워드는 소재·키워드 탭만
    expect(general[2].tabs?.map(t => t.key)).toEqual(['creative-library', 'keywords']);
    // 유료 메뉴는 체크와 상관없이 항상 보인다(AI 진단은 INSIGHT 등급부터라 여기엔 없음)
    expect(groups[1].items.map(i => i.label)).toEqual(['AI 오늘의 조치', 'AI 예약 비서', 'AI 예산 추천', '자동화 규칙']);
    expect(groups[2].items.map(i => i.label)).toEqual(['고객 DB', '카카오 메시지 CRM', '부정클릭차단', 'AI 생성형 홈페이지 만들기']);
  });

  it('직원 전용 메뉴(광고주·설정, 광고주별 대시보드, DB 데이터)는 광고주 계정에 나오지 않는다', () => {
    const groups = advertiserGroupsFromKeys(ADVERTISER_MENU_CATALOG.flatMap(g => g.items.map(i => i.key)));
    const labels = groups.map(g => g.label);
    expect(labels).not.toContain('광고주');
    expect(labels).not.toContain('설정');
    const keys = groups.flatMap(g => g.items.flatMap(i => [i.key, ...(i.tabs ?? []).map(t => t.key)]));
    expect(keys).not.toContain('advertiser-analysis');
    // DB 데이터 중 집계 DB 화면은 직원 전용이고, 메타 잠재고객 탭만 직접 열어줄 수 있다
    const db = groups.flatMap(g => g.items).find(i => i.key === 'db-data');
    expect(db?.path).toBe('/db-management/meta-leads');
    expect(db?.tabs).toBeUndefined();
    expect(keys).not.toContain('scheduled-jobs');
  });

  it('유료 메뉴는 체크하지 않아도 광고주 계정에 보인다(잠금은 플랜으로 정함)', () => {
    const groups = advertiserGroupsFromKeys(defaultAdvertiserMenuKeys(1));
    const items = groups.flatMap(g => g.items);
    // VIEW 등급은 AI 진단(무료)이 없고, 유료 메뉴만 잠긴 채 보인다
    expect(items.find(i => i.key === 'ai-recommendations')).toBeUndefined();
    const actions = items.find(i => i.key === 'ai-actions');
    expect(actions?.path).toBe('/ai-actions');
    expect(actions && isFullyPaidItem(actions)).toBe(true);
    for (const key of ['ai-scheduler', 'budget-recommendations', 'automation-overview']) {
      const item = items.find(i => i.key === key);
      expect(item && isFullyPaidItem(item), key).toBe(true);
    }
  });

  it('INSIGHT 등급은 AI 진단(무료)이 열리고 잠기지 않는다', () => {
    const items = advertiserGroupsFromKeys(defaultAdvertiserMenuKeys(2)).flatMap(g => g.items);
    const ai = items.find(i => i.key === 'ai-recommendations');
    expect(ai?.path).toBe('/insights/ai-recommendations');
    expect(ai && isFullyPaidItem(ai)).toBe(false);
    // 예전 KPI·예산 > 예산 추천은 KPI·예산 탭에서 빠지고 AI 광고 관리의 유료 메뉴가 됐다
    expect(items.find(i => i.key === 'kpi-goals')?.tabs).toBeUndefined();
    expect(items.find(i => i.key === 'budget-recommendations')?.paid).toBe(true);
  });

  it('광고 소통방은 일반 관리에, 고객 DB는 플러스 서비스에 체크 없이 보인다', () => {
    const groups = advertiserGroupsFromKeys(['dashboard', 'kpi-goals']);
    const general = groups.find(g => g.key === 'insights')!.items.map(i => i.key);
    expect(general.indexOf('operations-calendar')).toBe(general.indexOf('kpi-goals') + 1);
    const plus = groups.find(g => g.key === 'plus')!.items;
    expect(plus.find(i => i.key === 'db-data')?.path).toBe('/db-management/meta-leads');
  });

  it('메타 잠재고객(개인정보) 체크는 등급 기본값에 들어가지 않는다(플랜 없이 열기는 직원이 직접)', () => {
    for (const tier of [0, 1, 2, 3]) expect(defaultAdvertiserMenuKeys(tier)).not.toContain('meta-leads');
    expect(readMenuKeys({ menuKeys: ['meta-leads'] })).toEqual(['meta-leads']);
    const items = advertiserGroupsFromKeys(['meta-leads']).flatMap(g => g.items);
    expect(items.find(i => i.key === 'db-data')?.label).toBe('고객 DB');
  });

  it('예전에 저장한 menuKeys(creatives 등)를 그대로 읽는다', () => {
    expect(readMenuKeys({ menuKeys: ['creatives', 'dashboard', 'unknown'] })).toEqual(['creatives', 'dashboard']);
    const items = advertiserGroupsFromKeys(['creatives']).flatMap(g => g.items);
    expect(items.some(i => i.key === 'creative-library')).toBe(true);
  });
});

describe('2026-12-31 콘텐츠 제작소 자리', () => {
  it('콘텐츠 제작소는 플러스 서비스가 아니라 콘텐츠·인사이트의 경쟁사 광고 보드 바로 밑에 있다', () => {
    const plus = universeMenuGroups.find(g => g.key === 'plus')!.items.map(i => i.key);
    expect(plus).not.toContain('content-studio');
    const content = universeMenuGroups.find(g => g.key === 'content')!.items.map(i => i.key);
    expect(content.indexOf('content-studio')).toBe(content.indexOf('market-insights') + 1);
    // 광고주 계정(CONTENT PRO 등급)도 같은 자리
    const adv = advertiserGroupsFromKeys(defaultAdvertiserMenuKeys(3));
    expect(adv.find(g => g.key === 'content')?.items.map(i => i.key)).toContain('content-studio');
    expect(adv.find(g => g.key === 'plus')?.items.map(i => i.key) ?? []).not.toContain('content-studio');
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

describe('메뉴 간소화(2026-12-17, 2026-12-30 재구성)', () => {
  it('관리자·직원·광고주가 같은 대메뉴를 같은 순서로 쓴다', () => {
    expect(universeMenuGroups.map(g => g.label)).toEqual([...UNIVERSE_MAIN_MENU_LABELS]);
    const advertiserLabels = advertiserGroupsFromKeys(ADVERTISER_MENU_CATALOG.flatMap(g => g.items.map(i => i.key))).map(g => g.label);
    expect(advertiserLabels).toEqual(['일반 관리', 'AI 광고 관리', '플러스 서비스', '콘텐츠·인사이트']);
    // 2026-12-31: 경쟁사 광고 보드(콘텐츠·인사이트)가 광고주 계정에 항상 보여요.
  });

  it('AI 추천의 점검 후보는 무료, 조치·규칙·처리 기록·네이버 순위 입찰은 유료', () => {
    expect(isPaidMenuPath('/insights/ai-recommendations')).toBe(false);
    expect(isPaidMenuPath('/insights/ai-recommendations/abc')).toBe(false);
    expect(isPaidMenuPath('/ai-actions')).toBe(true);
    expect(isPaidMenuPath('/ai-actions/history')).toBe(true);
    expect(isPaidMenuPath('/ai-actions/naver-bids')).toBe(true);
  });

  it('예전 메뉴 key(권한 설정에 저장된 값)가 하나도 빠지지 않는다', () => {
    const keys = new Set(universePermissionItems.map(item => item.key));
    for (const key of ['ai-actions', 'ai-actions-rules', 'ai-actions-history', 'ai-actions-naver-bids', 'ai-recommendations',
      'automation-overview', 'scheduled-jobs', 'automation-workflows', 'notification-automation', 'copy-automation',
      'report-automation', 'automation-history', 'click-guard', 'meta-leads', 'db-data', 'content-studio', 'competitor-analysis']) {
      expect(keys.has(key), key).toBe(true);
    }
  });

  it('메뉴 노출 설정: 새 이름 설정이 없으면 예전 이름 설정을 이어받는다', () => {
    expect(isMainMenuVisible({}, '일반 관리')).toBe(true);
    expect(isMainMenuVisible({ '자동화': false }, 'AI 광고 관리')).toBe(false);
    expect(isMainMenuVisible({ 'AI·자동화': false }, 'AI 광고 관리')).toBe(false);
    expect(isMainMenuVisible({ '콘텐츠·자산': false }, '콘텐츠·인사이트')).toBe(false);
    // 예전 메뉴 중 하나라도 켜져 있으면 보인다(2026-12-30 성과 보기 + 광고 관리 → 일반 관리)
    expect(isMainMenuVisible({ '성과 보기': false, '광고 관리': true }, '일반 관리')).toBe(true);
    expect(isMainMenuVisible({ '성과 보기': false, '광고 관리': false }, '일반 관리')).toBe(false);
    // 새 이름으로 저장한 값이 우선
    expect(isMainMenuVisible({ 'AI·자동화': false, 'AI 광고 관리': true }, 'AI 광고 관리')).toBe(true);
    expect(isMainMenuVisible({ '광고주': false }, '광고주')).toBe(false);
  });
});
