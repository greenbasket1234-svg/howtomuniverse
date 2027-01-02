import { AD_TALK_NAME, universeMenuGroups, type UniverseMenuGroup, type UniverseMenuItem } from './universeMenu';

/**
 * 광고주 계정에게 열어줄 수 있는 메뉴 목록입니다.
 * - 관리자 > 광고주 > 계약·구독 화면에서 광고주별로 체크해서 열어줍니다(entitlements.menuKeys).
 * - 체크한 적이 없는 광고주는 구독 등급(minTier)에 맞는 기본 메뉴를 봅니다.
 * minTier: 1 = VIEW, 2 = INSIGHT, 3 = CONTENT PRO
 *
 * 2026-12 메뉴 통일: 광고주 계정의 좌측 메뉴는 따로 만들지 않고, 관리자와 같은 메뉴(universeMenuGroups)에서
 * 열어준 메뉴만 골라 같은 이름·같은 순서로 보여줍니다. 아래 목록의 key는 저장된 menuKeys와 맞추려고
 * 예전 key를 그대로 쓰고, menuKey는 관리자 메뉴에서 그 메뉴(또는 탭)의 key입니다.
 * 광고주 계정에 새 화면을 열 때는 그 화면의 서버 API가 자기 광고주 데이터만 돌려주는지 먼저 확인합니다.
 */
export type AdvertiserMenuItem = {
  key: string;
  label: string;
  minTier: 1 | 2 | 3;
  /** 관리자 메뉴(universeMenuGroups)에서 이 메뉴 또는 탭의 key. 없으면 key와 같습니다. */
  menuKey?: string;
  /** 유료(자동화) 메뉴: 광고주 계정에는 항상 보이고, 구독에 '자동화 사용'이 없으면 잠겨서 안내가 뜹니다. */
  paid?: boolean;
  /** 등급 기본 메뉴에 넣지 않고, 관리자가 직접 체크해야만 열리는 메뉴(개인정보 등). 서버도 같은 체크를 확인합니다. */
  optIn?: boolean;
  /** 광고주 계정에 체크와 상관없이 항상 보이는 메뉴(광고 캘린더, 고객 DB, 부정클릭차단). 고객 DB는 유료 플랜이 없으면 잠깁니다. */
  always?: boolean;
};
export type AdvertiserMenuGroup = { key: UniverseMenuGroup['key']; label: string; items: AdvertiserMenuItem[] };

export const ADVERTISER_MENU_CATALOG: AdvertiserMenuGroup[] = [
  // 2026-12-30 메뉴 재구성: 관리자 메뉴와 같은 대메뉴(일반 관리 · AI 광고 관리 · 플러스 서비스) 순서로 묶습니다.
  // key는 저장된 menuKeys와 맞추려고 예전 그대로 둡니다(예: 캠페인 관리는 'campaigns', 소재는 'creatives').
  {
    key: 'insights', label: '일반 관리',
    items: [
      { key: 'dashboard', label: '대시보드 · 전체', minTier: 1 },
      { key: 'campaigns', label: '대시보드 · 캠페인 관리', minTier: 1 },
      { key: 'media-analysis', label: '대시보드 · 매체별', minTier: 2 },
      { key: 'integrated-performance', label: '대시보드 · 통합 분석', minTier: 2 },
      { key: 'campaign-analysis', label: '대시보드 · 캠페인 분석', minTier: 2 },
      { key: 'report-center', label: '보고서 · 광고 보고서 (기간별)', minTier: 1 },
      // 2027-01-02: 일간 광고 데이터는 광고 보고서 탭 안의 '일간'으로 합쳐졌어요. 예전에 저장된 체크가 그대로 통하도록 key는 그대로 둡니다.
      { key: 'ad-data', label: '보고서 · 광고 보고서 (일간)', minTier: 1, menuKey: 'report-center' },
      // 2027-01-02: 직원이 공개한 기획안만 보는 화면(/api/ad-plans가 자기 광고주의 공개본만 돌려줌). 체크와 상관없이 공개한 기획안이 있을 때만 보입니다(useVisibleMenuGroups).
      { key: 'ad-plans', label: '보고서 · 운영 기획안 (공개한 것이 있을 때만)', minTier: 1 },
      { key: 'creatives', label: '소재·키워드 · 소재', minTier: 1, menuKey: 'creative-library' },
      { key: 'creative-analysis', label: '소재·키워드 · 소재 분석', minTier: 2 },
      { key: 'keywords', label: '소재·키워드 · 키워드', minTier: 1 },
      { key: 'kpi-goals', label: 'KPI·예산 · KPI 관리', minTier: 1 },
      // 2026-12-16: 광고주 계정에 항상 보여줍니다. 2027-01-02: 광고 캘린더가 광고 소통방(요청·소통 + 일정)이 됐어요.
      { key: 'operations-calendar', label: `${AD_TALK_NAME} · 요청, 일정`, minTier: 1, always: true },
      // 2026-12-22: 광고주가 직접 승인·수정 요청하고 공유받은 자료를 받는 화면. 서버가 자기 광고주 것만 돌려줍니다
      // (/api/advertiser-approvals, /api/asset-shares). 광고주 계정에 항상 보여요.
      { key: 'approvals', label: '승인·공유 자료 · 승인 요청', minTier: 1, menuKey: 'my-approvals', always: true },
      { key: 'shared-materials', label: '승인·공유 자료 · 공유 자료', minTier: 1, menuKey: 'my-shared', always: true },
    ],
  },
  {
    key: 'automation', label: 'AI 광고 관리',
    items: [
      { key: 'ai-recommendations', label: 'AI 진단 (무료)', minTier: 2 },
      { key: 'ai-actions', label: 'AI 오늘의 조치 (유료)', minTier: 2, paid: true },
      { key: 'ai-scheduler', label: 'AI 예약 비서 (유료)', minTier: 2, paid: true },
      // 2026-12-30: 예전 KPI·예산 > 예산 추천(INSIGHT 등급 무료)을 유료로 옮겼습니다.
      { key: 'budget-recommendations', label: 'AI 예산 추천 (유료)', minTier: 2, paid: true },
      { key: 'automation-overview', label: '자동화 규칙 · 현황 (유료)', minTier: 2, paid: true },
    ],
  },
  {
    key: 'plus', label: '플러스 서비스',
    items: [
      // 메타 잠재고객: 유료 플랜(자동화 사용)이면 열리고, 없으면 잠겨서 '구독하면 쓸 수 있어요' 안내가 뜹니다.
      // 계약·구독의 '메타 잠재고객' 스위치는 플랜 없이도 직원이 직접 열어주는 예외로 남깁니다(optIn).
      { key: 'meta-leads', label: '고객 DB · 메타 잠재고객 (유료, 잠재고객 양식 자동 연동)', minTier: 1, optIn: true, always: true },
      // 카카오 메시지 CRM: 유료 메뉴(자동화 사용 플랜)라 광고주 계정에 항상 보이고, 플랜이 없으면 잠겨요.
      { key: 'message-crm', label: '카카오 메시지 CRM (유료)', minTier: 2, paid: true },
      { key: 'message-crm-templates', label: '카카오 메시지 CRM · 템플릿 (유료)', minTier: 2, paid: true },
      { key: 'message-crm-send', label: '카카오 메시지 CRM · 보내기 (유료)', minTier: 2, paid: true },
      { key: 'message-crm-history', label: '카카오 메시지 CRM · 발송 기록 (유료)', minTier: 2, paid: true },
      { key: 'message-crm-settings', label: '카카오 메시지 CRM · 연동 설정 (유료)', minTier: 2, paid: true },
      // 부정클릭차단: 광고주 계정에 항상 보이고, '부정클릭차단' 구독이 없으면 잠겨서 구독 안내가 뜹니다.
      { key: 'click-guard', label: '부정클릭차단 (구독)', minTier: 1, always: true },
      // AI 생성형 홈페이지 만들기: 소개와 문의 화면이라 광고주 계정에 항상 보입니다.
      { key: 'ai-homepage', label: 'AI 생성형 홈페이지 만들기 (소개·문의)', minTier: 1, always: true },
    ],
  },
  {
    // 2026-12-31: 경쟁사 광고 보드. 광고주가 경쟁사 광고를 공식 광고 라이브러리에서 찾아 저장하고 참고해요.
    // 서버(/api/competitor-board)가 자기 광고주 것만 돌려주고, 회사 공통 경쟁사는 보이지 않아요.
    // 무료로 경쟁사 3곳·광고 20개까지 쓰고, AI 정리·제작소 보내기·주간 확인 알림은 유료 플랜에서 열려요. 광고주 계정에 항상 보여요.
    key: 'content', label: '콘텐츠·인사이트',
    items: [
      { key: 'competitor-board', label: '경쟁사 광고 보드 (무료 3곳·20개, AI 정리는 유료)', minTier: 1, menuKey: 'competitor-analysis', always: true },
      // 2026-12-31: 플러스 서비스에서 경쟁사 광고 보드 밑으로 옮김(관리자 메뉴와 같은 자리)
      { key: 'content-studio', label: '콘텐츠 제작소', minTier: 3 },
    ],
  },
];

const CATALOG_ITEMS = ADVERTISER_MENU_CATALOG.flatMap(group => group.items);
const ALL_KEYS = new Set(CATALOG_ITEMS.map(item => item.key));
/** 유료 메뉴 key: 광고주 계정에는 체크와 상관없이 항상 보입니다(없으면 잠김). */
export const ADVERTISER_PAID_MENU_KEYS = CATALOG_ITEMS.filter(item => item.paid).map(item => item.key);
/** 광고주 계정에 체크와 상관없이 항상 넣는 메뉴 key(유료 메뉴 + 광고 캘린더·DB 데이터) */
export const ADVERTISER_ALWAYS_MENU_KEYS = CATALOG_ITEMS.filter(item => item.paid || item.always).map(item => item.key);

/** 구독 등급의 기본 메뉴. 등급 미설정(0)도 VIEW 수준의 기본 메뉴는 봅니다. */
export function defaultAdvertiserMenuKeys(tier: number | null | undefined): string[] {
  const level = Math.max(tier ?? 0, 1);
  return CATALOG_ITEMS.filter(item => item.minTier <= level && !item.optIn).map(item => item.key);
}

/** entitlements.menuKeys에 저장된 값을 읽습니다. 관리자가 한 번도 고르지 않았으면 null입니다. */
export function readMenuKeys(entitlements: unknown): string[] | null {
  const raw = (entitlements as { menuKeys?: unknown } | null | undefined)?.menuKeys;
  if (!Array.isArray(raw)) return null;
  return raw.filter((key): key is string => typeof key === 'string' && ALL_KEYS.has(key));
}

/**
 * 고른 메뉴 key로 광고주 계정의 좌측 메뉴를 만듭니다.
 * 관리자 메뉴와 같은 대메뉴·메뉴·탭 이름과 순서를 쓰고, 열어준 메뉴(탭)만 남깁니다(비어 있는 대메뉴는 뺍니다).
 * 유료 메뉴와 광고 캘린더·DB 데이터는 체크와 상관없이 항상 넣습니다(잠금은 useVisibleMenuGroups가 정합니다).
 */
export function advertiserGroupsFromKeys(keys: string[], menu: UniverseMenuGroup[] = universeMenuGroups): UniverseMenuGroup[] {
  const allowed = new Set<string>();
  for (const key of [...keys, ...ADVERTISER_ALWAYS_MENU_KEYS]) {
    const item = CATALOG_ITEMS.find(entry => entry.key === key);
    if (item) allowed.add(item.menuKey ?? item.key);
  }
  return menu
    .map(group => ({
      ...group,
      items: group.items.flatMap((item): UniverseMenuItem[] => {
        if (!item.tabs?.length) return allowed.has(item.key) ? [item] : [];
        const tabs = item.tabs.filter(tab => allowed.has(tab.key));
        if (!tabs.length) return [];
        // 열어준 탭이 하나뿐이면 탭 줄 없이 그 화면으로 바로 갑니다.
        // 남은 탭이 모두 유료면 메뉴 자체를 유료로 봅니다(예: AI 추천 중 '오늘의 조치'만 열린 VIEW 등급).
        const paid = Boolean(item.paid) || tabs.every(tab => tab.paid);
        return [{ ...item, path: tabs[0].path, prefixPath: tabs.length === 1 ? tabs[0].prefixPath : item.prefixPath, tabs: tabs.length > 1 ? tabs : undefined, paid: paid || undefined }];
      }),
    }))
    .filter(group => group.items.length > 0);
}
