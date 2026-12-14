import { CONTENT_STUDIO_URL, type UniverseMenuGroup, type UniverseMenuItem } from './universeMenu';

/**
 * 광고주 계정에게 열어줄 수 있는 메뉴 목록입니다.
 * - 관리자 > 광고주 > 계약·구독 화면에서 광고주별로 체크해서 열어줍니다(entitlements.menuKeys).
 * - 체크한 적이 없는 광고주는 구독 등급(minTier)에 맞는 기본 메뉴를 봅니다.
 * minTier: 1 = VIEW, 2 = INSIGHT, 3 = CONTENT PRO
 */
export type AdvertiserMenuItem = UniverseMenuItem & { minTier: 1 | 2 | 3 };
export type AdvertiserMenuGroup = Omit<UniverseMenuGroup, 'items'> & { items: AdvertiserMenuItem[] };

export const ADVERTISER_MENU_CATALOG: AdvertiserMenuGroup[] = [
  {
    key: 'operations', label: '광고 운영', path: '/dashboard', planet: 'jupiter',
    items: [
      { key: 'dashboard', label: '대시보드', path: '/dashboard', icon: 'dashboard', minTier: 1 },
      { key: 'kpi-goals', label: 'KPI 관리', path: '/kpi-goals', icon: 'target', minTier: 1 },
      { key: 'campaigns', label: '캠페인 관리', path: '/campaigns', icon: 'campaigns', minTier: 1 },
      { key: 'ai-actions', label: 'AI 추천·조치', path: '/ai-actions', icon: 'automation-rules', minTier: 2 },
      { key: 'keywords', label: '키워드 관리', path: '/keywords', icon: 'keyword-analysis', minTier: 1 },
      { key: 'creatives', label: '소재 관리', path: '/creatives', icon: 'creative-library', minTier: 1 },
    ],
  },
  {
    key: 'insights', label: '분석·AI', path: '/insights', planet: 'neptune',
    items: [
      { key: 'integrated-performance', label: '통합 성과 분석', path: '/insights/performance', icon: 'trend', minTier: 2 },
      { key: 'media-analysis', label: '매체별 분석', path: '/insights/media', icon: 'trend', minTier: 2 },
      { key: 'campaign-analysis', label: '캠페인 분석', path: '/insights/campaigns', icon: 'campaigns', minTier: 2 },
      { key: 'creative-analysis', label: '소재 분석', path: '/insights/creatives', icon: 'creative-library', minTier: 2 },
      { key: 'budget-recommendations', label: '예산 추천', path: '/budget-recommendations', icon: 'trend', minTier: 2 },
      { key: 'ai-recommendations', label: 'AI 추천', path: '/insights/ai-recommendations', icon: 'automation-rules', minTier: 2 },
    ],
  },
  {
    key: 'reports', label: '보고서', path: '/report-center', planet: 'pluto',
    items: [
      { key: 'report-center', label: '보고서', path: '/report-center', prefixPath: '/report-center', icon: 'reports', minTier: 1 },
      { key: 'ad-data', label: '일간 광고 데이터', path: '/reports', icon: 'reports', minTier: 1 },
    ],
  },
  {
    key: 'content', label: '콘텐츠', path: '/content', planet: 'saturn',
    items: [
      { key: 'content-studio', label: '콘텐츠 제작소', path: CONTENT_STUDIO_URL, icon: 'dashboard', external: true, minTier: 3 },
    ],
  },
  {
    key: 'automation', label: '자동화', path: '/automation/overview', planet: 'mars',
    items: [
      { key: 'automation-overview', label: '자동화 현황', path: '/automation/overview', icon: 'automation-rules', minTier: 2 },
    ],
  },
];

const ALL_KEYS = new Set(ADVERTISER_MENU_CATALOG.flatMap(group => group.items.map(item => item.key)));

/** 구독 등급의 기본 메뉴. 등급 미설정(0)도 VIEW 수준의 기본 메뉴는 봅니다. */
export function defaultAdvertiserMenuKeys(tier: number | null | undefined): string[] {
  const level = Math.max(tier ?? 0, 1);
  return ADVERTISER_MENU_CATALOG.flatMap(group => group.items.filter(item => item.minTier <= level).map(item => item.key));
}

/** entitlements.menuKeys에 저장된 값을 읽습니다. 관리자가 한 번도 고르지 않았으면 null입니다. */
export function readMenuKeys(entitlements: unknown): string[] | null {
  const raw = (entitlements as { menuKeys?: unknown } | null | undefined)?.menuKeys;
  if (!Array.isArray(raw)) return null;
  return raw.filter((key): key is string => typeof key === 'string' && ALL_KEYS.has(key));
}

/** 고른 메뉴 key로 사이드바 대메뉴 목록을 만듭니다(비어 있는 대메뉴는 뺍니다). */
export function advertiserGroupsFromKeys(keys: string[]): UniverseMenuGroup[] {
  const allowed = new Set(keys);
  return ADVERTISER_MENU_CATALOG
    .map(group => ({ ...group, items: group.items.filter(item => allowed.has(item.key)).map(({ minTier: _minTier, ...item }) => item) }))
    .filter(group => group.items.length > 0);
}
