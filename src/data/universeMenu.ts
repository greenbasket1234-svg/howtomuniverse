export type UniverseMenuItem = {
  key: string;
  label: string;
  path: string;
  icon?: string;
  prefixPath?: string;
  badge?: string;
  planned?: boolean;
  /** true면 내부 라우팅(Link)이 아니라 완전히 다른 배포 서비스로 이동하는 외부 링크로 취급합니다. */
  external?: boolean;
  /**
   * 하나의 메뉴로 합쳐진 화면들입니다. 사이드바에는 이 메뉴 하나만 보이고,
   * 각 화면 상단에 탭으로 나란히 보여줍니다(AppLayout의 MenuSectionTabs).
   * 첫 번째 탭의 path가 이 메뉴의 path와 같아야 합니다.
   */
  tabs?: UniverseMenuTab[];
  /** 유료(자동화) 메뉴입니다. 광고주 계정은 구독에 '자동화 사용'이 켜져 있어야 씁니다. */
  paid?: boolean;
  /** 지금 계정에서 잠긴 유료 메뉴(useVisibleMenuGroups가 채움). 누르면 유료 플랜 안내가 뜹니다. */
  locked?: boolean;
  /** 아이콘 자리에 매체 로고(MediaLogo)를 나란히 보여줍니다(예: 부정클릭차단 = 네이버·구글). */
  brandIcons?: string[];
  /** 잠긴 메뉴를 눌렀을 때 기본 유료 플랜 안내 대신 띄울 제목·설명(예: DB 데이터). */
  lockNotice?: { title: string; body: string };
  /** 광고주 계정에만 보이는 메뉴(직원은 광고주 메뉴에서 같은 화면을 씁니다). */
  advertiserOnly?: boolean;
};

export type UniverseMenuTab = {
  key: string; label: string; path: string; prefixPath?: string;
  /** 유료(자동화) 탭입니다. 메뉴 안에서 일부 탭만 유료일 때 씁니다(예: AI 추천의 조치·규칙 탭). */
  paid?: boolean;
  /** 지금 계정에서 잠긴 유료 탭(useVisibleMenuGroups가 채움). 탭 옆에 자물쇠가 붙습니다. */
  locked?: boolean;
  /** 회사 직원(관리자·전체 광고주 담당)에게만 보이는 탭(예: 보고서 > 보고 체크). 광고주 계정·광고주 한 곳만 보는 팀원에게는 숨깁니다. */
  staffOnly?: boolean;
};

/** 콘텐츠 제작소(별도 배포 서비스)의 실제 주소입니다. 빌드 시점에 VITE_CONTENT_STUDIO_URL로
 * 재지정할 수 있습니다. 끝에 슬래시가 있든 없든 항상 슬래시 없는 형태로 정규화합니다 - 안
 * 하면 하위 경로를 붙일 때 "...railway.applibrary" 처럼 슬래시가 빠진 채 붙어버립니다. */
export const CONTENT_STUDIO_URL = (import.meta.env?.VITE_CONTENT_STUDIO_URL || 'https://howtom-content-studio-production.up.railway.app/').replace(/\/+$/, '');
/** CONTENT_STUDIO_URL에 하위 경로를 안전하게 붙입니다. */
export function contentStudioPath(path: string) {
  return `${CONTENT_STUDIO_URL}/${path.replace(/^\/+/, '')}`;
}
/**
 * 유니버스 화면에서 콘텐츠 제작소로 가는 링크는 모두 이것을 씁니다(/go/studio).
 * 회사 직원은 유니버스 로그인(SSO)으로 바로 들어가고, 광고주 계정이나 허브 준비 전에는 예전처럼 제작소 주소로 갑니다.
 * next: 제작소 안에서 열 화면(예: /production/blog?project=1)
 */
/** 유니버스에서 그린바스켓 관리자로 갈 때 거치는 주소(유니버스 로그인을 넘겨받음). */
export const GB_LAUNCH_PATH = '/go/gb';
/** 허브 연결 전에 쓰는 그린바스켓 관리자 주소(자체 로그인). */
export const GB_ADMIN_URL = (import.meta.env?.VITE_GB_ADMIN_URL || 'https://greenbasket-shop-production.up.railway.app/admin').replace(/\/+$/, '');
export function studioLink(next = '/') {
  const path = `/${String(next || '/').replace(/^\/+/, '')}`;
  return path === '/' ? '/go/studio' : `/go/studio?next=${encodeURIComponent(path)}`;
}

export type UniverseMenuGroup = {
  key: 'home' | 'operations' | 'insights' | 'reports' | 'content' | 'automation' | 'plus' | 'assets' | 'advertisers' | 'work' | 'settings' | 'admin' | 'howtocar' | 'howtoplay' | 'greenbasket';
  label: string;
  path: string;
  planet: 'earth' | 'jupiter' | 'neptune' | 'saturn' | 'mars' | 'uranus' | 'venus' | 'mercury' | 'pluto';
  items: UniverseMenuItem[];
  adminOnly?: boolean;
  /** 관리자와 회사 직원(전체 광고주를 담당하는 내부 계정)에게 보이는 대메뉴입니다. */
  staffOnly?: boolean;
  /** 유료(PRO) 묶음. 대메뉴 이름 옆에 PRO 표시가 붙습니다(2026-12-30 AI 광고 관리). */
  pro?: boolean;
};

/**
 * 2026-12-27: '회사 업무' 묶음은 유니버스 왼쪽 메뉴에서 빼고, 왼쪽 위 앱 전환 메뉴의 별도 앱 'HOWTOM HQ'로 보여 줍니다.
 * 화면 주소(/work, /company), 권한, 메뉴 노출 설정 이름('회사 업무')은 그대로입니다.
 */
export const HQ_GROUP_KEY = 'work';
export const HQ_NAME = 'HOWTOM HQ';

/**
 * 2026-12-28: 하우투카·HOWTO PLAY·그린바스켓(서비스)도 유니버스 왼쪽 메뉴에서 빼고 HOWTOM HQ 메뉴의 "서비스" 묶음으로 옮겼습니다.
 * 보는 사람(직원·사업 권한)과 화면 주소는 그대로입니다.
 */
export const HQ_SERVICE_GROUP_KEYS: ReadonlyArray<UniverseMenuGroup['key']> = ['howtocar', 'howtoplay', 'greenbasket'];
/** HQ 화면(회사 업무 또는 서비스)인지 */
export function isHqGroupKey(key: string): boolean {
  return key === HQ_GROUP_KEY || (HQ_SERVICE_GROUP_KEYS as readonly string[]).includes(key);
}
/**
 * 브라우저 탭 이름과 아이콘(2026-12-28): HQ 화면(회사 업무·서비스)은 'HOWTOM HQ · 화면 이름'과 검은 H 아이콘,
 * 유니버스 화면은 예전처럼 'HOWTOM 유니버스'와 보라 U 아이콘. 탭이 여러 개 열려 있어도 헷갈리지 않게 합니다.
 */
export function browserTabFor(pathname: string): { title: string; icon: string } {
  if (!isHqGroupKey(activeUniverseGroup(pathname))) return { title: 'HOWTOM 유니버스', icon: '/favicon-universe.svg' };
  const location = findUniverseMenuLocation(pathname);
  const tabs = location?.item.tabs ?? [];
  const tab = tabs.find(t => pathname === t.path)
    ?? tabs.filter(t => pathname.startsWith(`${t.prefixPath ?? t.path}/`)).sort((x, y) => (y.prefixPath ?? y.path).length - (x.prefixPath ?? x.path).length)[0];
  const page = location ? (tab && tab.path !== location.item.path ? `${location.item.label} · ${tab.label}` : location.item.label) : '';
  return { title: page ? `${HQ_NAME} · ${page.replace(/\s*↗\s*$/, '')}` : HQ_NAME, icon: '/favicon-hq.svg' };
}
/** 안 읽은 사내 채팅이 있으면 HQ 탭만 빨간 점이 있는 아이콘으로 바꿔요. 유니버스 탭은 그대로입니다. */
export function tabIconFor(pathname: string, unreadChat: boolean): string {
  const { icon } = browserTabFor(pathname);
  return unreadChat && icon === '/favicon-hq.svg' ? '/favicon-hq-unread.svg' : icon;
}

/**
 * 지금 계정이 볼 수 있는 메뉴에서 HQ 메뉴를 만듭니다: 회사 업무 항목 + 서비스 묶음, 그리고 HQ로 들어갈 첫 화면.
 * 들어갈 화면이 없으면(entryPath null) HQ를 열지 않고, 서비스는 예전처럼 유니버스 메뉴에 남습니다.
 */
export function hqMenu(groups: UniverseMenuGroup[]): { items: UniverseMenuItem[]; services: UniverseMenuGroup[]; entryPath: string | null } {
  const items = groups.find(group => group.key === HQ_GROUP_KEY)?.items ?? [];
  const services = groups.filter(group => (HQ_SERVICE_GROUP_KEYS as readonly string[]).includes(group.key) && group.items.length > 0);
  const firstService = services.flatMap(group => group.items).find(item => !item.external);
  return { items, services, entryPath: items[0]?.path ?? firstService?.path ?? null };
}

/**
 * HQ 왼쪽 메뉴의 대메뉴(2026-12-31): 회사 업무 항목을 하는 일에 따라 홈·소통·업무·재무로 묶습니다. 서비스 묶음은 그 아래에 그대로 둡니다.
 * 보이는 방식만 바꾼 것이라 화면 주소, 항목 key, 권한은 그대로입니다. 새 항목을 만들면 여기에도 넣어 주세요(빠지면 업무에 보임).
 */
export type HqSection = { key: 'hq-home' | 'hq-talk' | 'hq-work' | 'hq-finance'; label: string; items: UniverseMenuItem[] };
export const HQ_SECTIONS: ReadonlyArray<{ key: HqSection['key']; label: string; itemKeys: readonly string[] }> = [
  { key: 'hq-home', label: '홈', itemKeys: ['company-dashboard'] },
  { key: 'hq-talk', label: '소통', itemKeys: ['work-chat', 'work-mail', 'work-calendar'] },
  { key: 'hq-work', label: '업무', itemKeys: ['work-requests', 'expense-requests', 'attendance'] },
  { key: 'hq-finance', label: '재무', itemKeys: ['ad-ledger', 'commission-settlement', 'finance-ledger'] },
];
/** 지금 계정이 볼 수 있는 항목만 대메뉴로 묶습니다. 볼 항목이 하나도 없는 대메뉴는 빠집니다. */
export function hqSections(items: UniverseMenuItem[]): HqSection[] {
  const known = new Set(HQ_SECTIONS.flatMap(section => section.itemKeys));
  return HQ_SECTIONS.map(({ key, label, itemKeys }) => ({
    key,
    label,
    items: [
      ...itemKeys.flatMap(itemKey => items.filter(item => item.key === itemKey)),
      ...(key === 'hq-work' ? items.filter(item => !known.has(item.key)) : []),
    ],
  })).filter(section => section.items.length > 0);
}
/** 펼침 상태에 쓰는 HQ 대메뉴 key인지(회사 업무 대메뉴 + 서비스) */
export function isHqOpenKey(key: string): boolean {
  return HQ_SECTIONS.some(section => section.key === key) || isHqGroupKey(key);
}

/** 메뉴 노출 설정(관리자 > 시스템 > 메뉴 관리)에 쓰는 대메뉴 이름 목록입니다. */
export const UNIVERSE_MAIN_MENU_LABELS = ['일반 관리', 'AI 광고 관리', '플러스 서비스', '콘텐츠·인사이트', '광고주', '회사 업무', '설정', 'HOWTO CAR', 'HOWTO PLAY', '그린바스켓'] as const;

/**
 * 2026-12-17 메뉴 간소화 전의 대메뉴 이름. 메뉴 노출 설정은 대메뉴 이름으로 저장돼 있어서,
 * 새 이름으로 저장한 적이 없으면 예전 이름의 설정을 이어받습니다(예전 이름이 모두 꺼져 있으면 꺼짐).
 */
export const LEGACY_MAIN_MENU_LABELS: Record<string, string[]> = {
  // 2026-12-30 '성과 보기'와 '광고 관리'를 '일반 관리'로, 'AI·자동화'를 'AI 광고 관리'로 바꿈
  '일반 관리': ['성과 보기', '광고 관리', '분석·AI', '보고서', '광고 운영'],
  'AI 광고 관리': ['AI·자동화', '자동화'],
  '플러스 서비스': ['광고 운영'],
  '콘텐츠·인사이트': ['콘텐츠·자산'],
  // 2026-12-26 '업무'와 '회사 전체'를 '회사 업무' 하나로 합침
  '회사 업무': ['업무', '회사 전체'],
  // 2026-12-28 메뉴 이름 '하우투카' → 'HOWTO CAR'(HOWTO PLAY와 맞춤)
  'HOWTO CAR': ['하우투카'],
};

/** 저장된 메뉴 노출 설정에서 이 대메뉴를 보여줄지. 새 이름 설정이 우선이고, 없으면 예전 이름 설정을 씁니다. */
export function isMainMenuVisible(saved: Record<string, boolean>, label: string): boolean {
  if (typeof saved[label] === 'boolean') return saved[label];
  const legacy = (LEGACY_MAIN_MENU_LABELS[label] ?? []).filter(old => typeof saved[old] === 'boolean');
  if (!legacy.length) return true;
  return legacy.some(old => saved[old] !== false);
}

/**
 * 사이드바에서는 한 기능을 한 위치에만 노출합니다.
 * 성격이 같은 화면은 메뉴 하나로 묶고, 화면 상단 탭(tabs)으로 오가게 합니다.
 * (2026-12 메뉴 통합: 대메뉴 9개·하위 89개 → 대메뉴 7개·하위 31개. 홈은 로고로 이동. 2026-12-17 간소화: 하위 메뉴 27개. 화면과 주소는 그대로 둡니다.)
 */
export const universeMenuGroups: UniverseMenuGroup[] = [
  // 홈은 대메뉴에 두지 않습니다. 사이드바 좌측 상단 HOWTOM 로고가 통합 홈(/home)으로 갑니다.
  // 2026-12-17 메뉴 간소화: 광고주가 "무엇을 하려는지" 기준으로 성과 보기 · 광고 관리 · AI·자동화 · 플러스 서비스로 나눕니다.
  // 관리자·직원·광고주 모두 같은 대메뉴를 쓰고, 직원·관리자에게는 탭과 관리 메뉴가 더 보입니다. 화면 주소와 key는 그대로입니다.
  {
    // 2026-12-30 메뉴 재구성: 예전 '성과 보기'와 '광고 관리'를 '일반 관리' 하나로 합쳤습니다.
    // 대시보드 첫 화면은 그대로 두고, 캠페인 관리(예전 캠페인·키워드)는 대시보드의 탭이 됐습니다.
    // 대시보드 성과 표에서 캠페인을 누르면 바로 켜기·끄기·예산 수정을 하고, 캠페인 관리 화면으로 이어집니다.
    // 화면 주소와 key(메뉴 권한·광고주별 메뉴 설정에 저장된 값)는 그대로입니다.
    key: 'insights', label: '일반 관리', path: '/dashboard', planet: 'neptune',
    items: [
      { key: 'dashboard', label: '대시보드', path: '/dashboard', icon: 'dashboard', tabs: [
        { key: 'dashboard', label: '전체', path: '/dashboard', prefixPath: '/dashboard' },
        { key: 'campaigns', label: '캠페인 관리', path: '/campaigns' },
        { key: 'media-analysis', label: '매체별', path: '/insights/media' },
        { key: 'advertiser-analysis', label: '광고주별', path: '/insights/advertisers' },
        // 예전 '성과 분석' 메뉴(보기 전용)
        { key: 'integrated-performance', label: '통합 분석', path: '/insights/performance' },
        { key: 'campaign-analysis', label: '캠페인 분석', path: '/insights/campaigns' },
        // 예전 '캠페인·키워드'의 매체별 성과 목록(보기 전용)
        { key: 'meta-ads', label: '메타', path: '/meta-ads', prefixPath: '/meta-ads' },
        { key: 'search-ads', label: '네이버 검색광고', path: '/search-ads/naver', prefixPath: '/search-ads' },
        { key: 'kakao-messages', label: '카카오 메시지', path: '/kakao-messages' },
      ] },
      { key: 'report-center', label: '보고서', path: '/daily-report', icon: 'reports', tabs: [
        // 데일리 보고(카톡 문구)는 직원이 매일 쓰는 화면이라 첫 탭. 광고주 계정 메뉴에는 나오지 않습니다(advertiserMenu에 없음).
        { key: 'daily-report', label: '데일리 보고', path: '/daily-report' },
        { key: 'sheet-report', label: '시트 데일리 보고', path: '/sheet-report' },
        // 2026-12-26: 회사 업무에 있던 보고 체크를 보고서 탭으로 옮김. 예전처럼 회사 직원에게만 보이고, 주소(/work/report-checks)는 그대로입니다.
        { key: 'report-checks', label: '보고 체크', path: '/work/report-checks', staffOnly: true },
        { key: 'ad-data', label: '일간 광고 데이터', path: '/reports' },
        { key: 'report-center', label: '통합 보고서', path: '/report-center', prefixPath: '/report-center' },
        { key: 'monthly-reports', label: '월간 보고서', path: '/monthly-reports' },
        { key: 'next-month-proposal', label: '다음달 제안서', path: '/next-month-proposal' },
      ] },
      // 소재 화면 안에도 라이브러리/성과/피로도/재등록 탭이 있습니다(CreativeHubLayout). 키워드 화면도 안에 성과/분석 탭이 있습니다.
      { key: 'creative-library', label: '소재·키워드', path: '/creatives/library', prefixPath: '/creatives', icon: 'creative-library', tabs: [
        { key: 'creative-library', label: '소재', path: '/creatives/library', prefixPath: '/creatives' },
        { key: 'creative-analysis', label: '소재 분석', path: '/insights/creatives' },
        { key: 'keywords', label: '키워드', path: '/keywords', prefixPath: '/keywords' },
      ] },
      { key: 'kpi-goals', label: 'KPI·예산', path: '/kpi-goals', icon: 'target', tabs: [
        { key: 'kpi-goals', label: 'KPI 관리', path: '/kpi-goals' },
        { key: 'brands-budget', label: '브랜드 예산', path: '/brands-budget' },
      ] },
      { key: 'operations-calendar', label: '광고 캘린더', path: '/operations-calendar/schedule', prefixPath: '/operations-calendar', icon: 'schedule-slots' },
      // 2026-12-22: 광고주 계정이 직접 승인·수정 요청하고 공유받은 자료를 받는 곳. 직원은 광고주 > 승인·공유 자료에서 같은 화면을 씁니다.
      { key: 'my-approvals', label: '승인·공유 자료', path: '/advertisers/approvals', icon: 'approval', advertiserOnly: true, tabs: [
        { key: 'my-approvals', label: '승인 요청', path: '/advertisers/approvals' },
        { key: 'my-shared', label: '공유 자료', path: '/advertisers/shared-materials' },
      ] },
    ],
  },
  {
    // 2026-12-30 메뉴 재구성: 'AI·자동화'를 'AI 광고 관리'(PRO)로 바꿨습니다. AI 진단(점검 후보)만 무료로 보고,
    // 나머지(오늘의 조치·AI 예약 비서·예산 추천·순위 입찰·자동화 규칙)는 유료 플랜이 있어야 씁니다(광고주 계정 기준, 직원·대표는 예외).
    key: 'automation', label: 'AI 광고 관리', path: '/insights/ai-recommendations', planet: 'mars', pro: true,
    items: [
      { key: 'ai-recommendations', label: 'AI 진단', path: '/insights/ai-recommendations', prefixPath: '/insights/ai-recommendations', icon: 'automation-rules' },
      { key: 'ai-actions', label: 'AI 오늘의 조치', path: '/ai-actions', icon: 'approval', paid: true, tabs: [
        { key: 'ai-actions', label: '오늘의 조치', path: '/ai-actions', paid: true },
        { key: 'ai-actions-rules', label: '성과 규칙', path: '/ai-actions/rules', paid: true },
        { key: 'ai-actions-history', label: '처리 기록', path: '/ai-actions/history', paid: true },
      ] },
      // 캠페인 관리 아래에 있던 AI 예약 채팅을 따로 쓰는 화면. "금요일 6시에 끄고 일요일 12시에 켜줘"처럼 씁니다.
      { key: 'ai-scheduler', label: 'AI 예약 비서', path: '/ai-scheduler', icon: 'schedule-slots', paid: true },
      // 2026-12-30: 예전 KPI·예산 > 예산 추천(무료)을 유료로 옮겼습니다.
      { key: 'budget-recommendations', label: 'AI 예산 추천', path: '/budget-recommendations', icon: 'target', paid: true },
      { key: 'ai-actions-naver-bids', label: 'AI 순위 입찰', path: '/ai-actions/naver-bids', icon: 'trend', paid: true },
      // 예전 자동화 현황·작업 흐름·실행 기록·보고서 자동화 메뉴를 한 메뉴의 탭으로 합쳤습니다(모두 유료).
      { key: 'automation-overview', label: '자동화 규칙', path: '/automation/overview', icon: 'history', paid: true, tabs: [
        { key: 'automation-overview', label: '현황', path: '/automation/overview' },
        { key: 'scheduled-jobs', label: '예약 작업', path: '/automation/scheduled-jobs' },
        { key: 'automation-workflows', label: '작업 흐름', path: '/automation/workflows' },
        { key: 'notification-automation', label: '알림', path: '/automation/notifications' },
        { key: 'copy-automation', label: '광고 문구', path: '/automation/ad-copy' },
        { key: 'report-automation', label: '보고서 자동화', path: '/automation/report-generation' },
        { key: 'automation-history', label: '실행 기록', path: '/automation/execution-logs' },
      ] },
    ],
  },
  {
    key: 'plus', label: '플러스 서비스', path: '/db-management/meta-leads', planet: 'uranus',
    items: [
      { key: 'db-data', label: '고객 DB', path: '/db-management/meta-leads', icon: 'activity', tabs: [
        // 메타 잠재고객 양식 응답(개인정보). 서버가 자기 광고주 리드만 돌려줍니다(/api/meta-leads).
        { key: 'meta-leads', label: '메타 잠재고객', path: '/db-management/meta-leads' },
        { key: 'db-data', label: '집계 DB', path: '/db-management' },
      ] },
      // 카카오 메시지 CRM(2026-12-31): 광고주가 자기 고객에게 알림톡·브랜드 메시지(광고)를 보냄. 유료(AI 광고 관리 PRO와 같은 플랜),
      // 회사 직원은 예외. 서버(/api/message-crm)가 자기 광고주 데이터만 돌려주고 402로도 막습니다. 발송은 하우투엠 담당자 승인 후에만 나가요.
      { key: 'message-crm', label: '카카오 메시지 CRM', path: '/message-crm', icon: 'chat', paid: true, tabs: [
        { key: 'message-crm', label: '고객 명단', path: '/message-crm' },
        { key: 'message-crm-templates', label: '템플릿', path: '/message-crm/templates' },
        { key: 'message-crm-send', label: '보내기', path: '/message-crm/send' },
        { key: 'message-crm-history', label: '발송 기록', path: '/message-crm/history' },
        { key: 'message-crm-settings', label: '연동 설정', path: '/message-crm/settings' },
      ] },
      // 부정클릭차단(2026-12-16): 네이버 검색광고·구글 광고의 의심 IP 자동 차단. 광고주 계정은 '부정클릭차단' 구독이 있어야 씁니다.
      // 2026-12-31: 색 있는 매체 로고(네이버·구글)가 다른 메뉴보다 튀어서, 다른 메뉴처럼 한 가지 색 선 아이콘(방패)으로 바꿨습니다.
      { key: 'click-guard', label: '부정클릭차단', path: '/click-guard', icon: 'click-guard' },
      // 백링크 자동화(2026-12-18): 우리 소유 채널에 광고주 링크가 든 AI 글을 나눠 올립니다. 회사 직원 전용(서버도 막습니다).
      { key: 'backlinks', label: '백링크 자동화', path: '/backlinks', icon: 'link' },
      // AI 생성형 홈페이지 만들기(2027-01-01): 제작 서비스 소개 화면. 광고주가 보고 매니저에게 문의를 남깁니다(설정 > 홈페이지 문의에 쌓임).
      { key: 'ai-homepage', label: 'AI 생성형 홈페이지 만들기', path: '/ai-homepage', icon: 'homepage' },
    ],
  },
  {
    key: 'content', label: '콘텐츠·인사이트', path: '/content', planet: 'saturn',
    items: [
      // 2026-12-31 '시장 인사이트'를 '경쟁사 광고 보드'로 바꾸고 맨 위로 올렸습니다(key·주소는 그대로라 메뉴 권한 설정이 이어집니다).
      { key: 'market-insights', label: '경쟁사 광고 보드', path: '/insights/competitors', icon: 'trend', tabs: [
        { key: 'competitor-analysis', label: '광고 보드', path: '/insights/competitors' },
        { key: 'ad-trends', label: '광고 트렌드', path: '/insights/trends' },
        { key: 'hook-cta', label: '후킹 CTA 분석', path: '/insights/hook-cta' },
      ] },
      // 광고 제작·영상 대본·문서 작성·블로그·제작물 보관함은 모두 콘텐츠 제작소(별도 서비스) 안에 있습니다.
      // 2026-12-31: 플러스 서비스에서 콘텐츠·인사이트의 경쟁사 광고 보드 바로 밑으로 옮겼습니다(참고한 광고로 바로 만들기).
      { key: 'content-studio', label: '콘텐츠 제작소 ↗', path: studioLink(), icon: 'palette', external: true },
      { key: 'content-image-creation', label: '이미지 제작', path: '/content/image-creation', icon: 'palette' },
      { key: 'assets-home', label: '자산 보관함', path: '/assets', icon: 'folder', tabs: [
        { key: 'assets-home', label: '전체', path: '/assets' },
        { key: 'asset-images', label: '이미지', path: '/assets/images' },
        { key: 'asset-videos', label: '영상', path: '/assets/videos' },
        { key: 'asset-documents', label: '문서', path: '/assets/documents' },
        { key: 'asset-creatives', label: '광고 소재', path: '/assets/creatives' },
        { key: 'advertiser-folders', label: '광고주별', path: '/assets/advertisers' },
        { key: 'asset-trash', label: '휴지통', path: '/assets/trash' },
      ] },
      { key: 'content-references', label: '레퍼런스·템플릿', path: '/content/references', icon: 'link', tabs: [
        { key: 'content-references', label: '레퍼런스', path: '/content/references' },
        { key: 'content-templates', label: '템플릿', path: '/content/templates' },
      ] },
    ],
  },
  {
    key: 'advertisers', label: '광고주', path: '/advertisers', planet: 'venus', staffOnly: true,
    items: [
      { key: 'advertiser-management', label: '광고주 목록', path: '/advertisers', icon: 'advertisers', tabs: [
        { key: 'advertiser-management', label: '목록 등록', path: '/advertisers' },
        { key: 'advertiser-dashboard', label: '광고주 대시보드', path: '/advertisers/dashboard' },
        { key: 'advertiser-owner', label: '담당자', path: '/advertisers/contacts' },
        { key: 'admin-advertisers', label: '광고주 계정 관리', path: '/admin/advertisers' },
      ] },
      { key: 'advertiser-subscription', label: '계약·구독', path: '/advertisers/subscription', icon: 'settlement' },
      { key: 'advertiser-approval', label: '승인·공유 자료', path: '/advertisers/approvals', icon: 'approval', tabs: [
        { key: 'advertiser-approval', label: '승인 요청', path: '/advertisers/approvals' },
        { key: 'advertiser-share', label: '공유 자료', path: '/advertisers/shared-materials' },
      ] },
      { key: 'advertiser-portal-accounts', label: '포털 계정', path: '/advertisers/portal-accounts', icon: 'dashboard', tabs: [
        { key: 'advertiser-portal-accounts', label: '포털 계정', path: '/advertisers/portal-accounts' },
        { key: 'advertiser-portal', label: '접속 화면 미리보기', path: '/advertisers/portal-preview' },
      ] },
      { key: 'advertiser-activity', label: '활동 기록', path: '/advertisers/activity', icon: 'history' },
    ],
  },
  {
    // 2026-12-21: 네이버웍스에서 쓰던 회사 내부 업무(광고계정 장부, 일일 보고 체크, 정산 게시판 요청, 수수료 정산)를 모은 메뉴입니다.
    // 유니버스 광고주(광고주 메뉴)와 따로 둡니다. 회사 직원만 보입니다.
    // 2026-12-26: 따로 있던 '회사 전체'(통합 대시보드·원장·손익)를 합치고 이름을 '회사 업무'로 바꿨습니다. 주소(/work, /company)와 key는 그대로입니다.
    // 통합 대시보드는 대표·정산 담당·'통합 대시보드' 권한 직원만, 정산·원장·손익은 대표와 정산 담당만 보입니다(useVisibleMenuGroups, 서버도 같은 기준).
    key: 'work', label: '회사 업무', path: '/work/ledger', planet: 'earth', staffOnly: true,
    items: [
      { key: 'company-dashboard', label: '통합 대시보드', path: '/company/dashboard', icon: 'dashboard' },
      // 2026-12-26 사내 직원 채팅(설계안 승인). 서버 CHAT_ENABLED가 켜져 있고 채팅을 쓸 수 있는 직원에게만 보여요(useVisibleMenuGroups).
      { key: 'work-chat', label: '사내 채팅', path: '/work/chat', icon: 'chat' },
      // 2026-12-28 일정·할 일(직원 전원): 할 일 마감일·승인된 연차·회사 일정 캘린더, 채팅방에서 올린 할 일
      { key: 'work-calendar', label: '일정·할 일', path: '/work/calendar', icon: 'tasks' },
      // 2026-12-28 회사 Gmail 읽기 전용(직원은 본인 메일, 대표는 전 직원). 메일은 저장하지 않아요.
      { key: 'work-mail', label: '메일', path: '/work/mail', icon: 'mail' },
      { key: 'ad-ledger', label: '광고계정 장부', path: '/work/ledger', icon: 'ad-accounts', tabs: [
        { key: 'ad-ledger', label: '장부', path: '/work/ledger' },
        { key: 'ad-ledger-partners', label: '영업 경로', path: '/work/ledger/partners' },
        { key: 'ad-ledger-history', label: '변경 기록', path: '/work/ledger/history' },
      ] },
      { key: 'work-requests', label: '업무요청', path: '/work/requests', icon: 'requests', tabs: [
        { key: 'work-requests', label: '전체', path: '/work/requests' },
        { key: 'work-requests-new', label: '신규·이관', path: '/work/requests/new' },
        { key: 'work-requests-change', label: '내용 변경', path: '/work/requests/change' },
        { key: 'work-requests-commission', label: '수수료지급', path: '/work/requests/commission' },
        { key: 'work-requests-funds', label: '광고비 입출금', path: '/work/requests/funds' },
        { key: 'work-requests-tax', label: '세금계산서', path: '/work/requests/tax' },
      ] },
      { key: 'expense-requests', label: '지출요청', path: '/work/expenses', icon: 'expense', tabs: [
        { key: 'expense-requests', label: '전체', path: '/work/expenses' },
        { key: 'expense-requests-howtom', label: '하우투엠', path: '/work/expenses/howtom' },
        { key: 'expense-requests-greenbasket', label: '그린바스켓', path: '/work/expenses/greenbasket' },
        { key: 'expense-requests-etc', label: '기타', path: '/work/expenses/etc' },
      ] },
      { key: 'attendance', label: '근태관리', path: '/work/attendance', icon: 'calendar', tabs: [
        { key: 'attendance', label: '출퇴근', path: '/work/attendance' },
        { key: 'attendance-leave', label: '연차', path: '/work/attendance/leave' },
        { key: 'attendance-settings', label: '사무실 IP', path: '/work/attendance/settings' },
      ] },
      { key: 'commission-settlement', label: '정산', path: '/work/settlement', icon: 'settlement', tabs: [
        { key: 'commission-settlement', label: '월 정산', path: '/work/settlement' },
        { key: 'settlement-rates', label: '수수료율', path: '/work/settlement/rates' },
        { key: 'commission-settlement-legacy', label: '예전 수당 계산', path: '/commission-settlement' },
      ] },
      { key: 'finance-ledger', label: '원장·손익', path: '/company/finance', icon: 'ledger', tabs: [
        { key: 'finance-ledger', label: '손익', path: '/company/finance' },
        { key: 'finance-entries', label: '원장', path: '/company/finance/entries' },
        { key: 'finance-periods', label: '마감·가져오기', path: '/company/finance/periods' },
      ] },
    ],
  },
  {
    // 예전 '관리자' 대메뉴는 성격이 같은 설정 메뉴 안의 탭으로 합쳤습니다.
    key: 'settings', label: '설정', path: '/settings', planet: 'mercury', staffOnly: true,
    items: [
      { key: 'settings-account', label: '내 정보·보안', path: '/settings/control/account', icon: 'advertisers', tabs: [
        { key: 'settings-account', label: '내 정보', path: '/settings/control/account' },
        { key: 'settings-security', label: '보안', path: '/settings/control/security' },
        { key: 'admin-security', label: '접속 보안 기록', path: '/admin/security' },
      ] },
      { key: 'settings-team', label: '회사·팀원·권한', path: '/settings/control/company', icon: 'advertisers', tabs: [
        { key: 'settings-company', label: '회사 정보', path: '/settings/control/company' },
        { key: 'settings-team', label: '팀원 관리', path: '/settings/control/team' },
        // 1단계 통합 로그인·조직·권한(2026-12-26): 직원별 사업 권한, 부서, 법인·사업, 감사 기록
        { key: 'settings-org', label: '조직·사업 권한', path: '/settings/org' },
        { key: 'admin-roles', label: '권한 묶음', path: '/admin/roles' },
        { key: 'admin-feature-permissions', label: '기능별 이용 권한', path: '/admin/feature-permissions' },
        { key: 'advertiser-permission', label: '광고주 기능 권한', path: '/advertisers/permissions' },
      ] },
      { key: 'settings-integrations', label: '매체 계정 연동', path: '/settings/control/integrations', icon: 'ad-accounts', tabs: [
        { key: 'settings-integrations', label: '매체 계정 연동', path: '/settings/control/integrations' },
        { key: 'data-auto-collection', label: '데이터 자동 수집', path: '/automation/data-collection' },
      ] },
      { key: 'settings-metrics', label: '보고서·알림·화면', path: '/settings/control/reports', icon: 'target', tabs: [
        { key: 'settings-report', label: '보고서', path: '/settings/control/reports' },
        { key: 'settings-notifications', label: '알림', path: '/settings/control/notifications' },
        { key: 'settings-display', label: '화면', path: '/settings/control/display' },
      ] },
      { key: 'settings-ai', label: 'AI·콘텐츠·자동화', path: '/settings/control/ai', icon: 'automation-rules', tabs: [
        { key: 'settings-ai', label: 'AI 설정', path: '/settings/control/ai' },
        { key: 'admin-ai-usage', label: 'AI 사용량', path: '/admin/ai-usage' },
        { key: 'settings-content', label: '콘텐츠 설정', path: '/settings/control/content' },
        { key: 'settings-automation', label: '자동화 설정', path: '/settings/control/automation' },
      ] },
      { key: 'settings-subscription', label: '구독·결제', path: '/settings/control/subscription', icon: 'settlement', tabs: [
        { key: 'settings-subscription', label: '구독 결제', path: '/settings/control/subscription' },
        { key: 'admin-plans', label: '구독 상품', path: '/admin/plans' },
        { key: 'admin-payments', label: '결제 내역', path: '/admin/payments' },
      ] },
      { key: 'settings-inquiries', label: '홈페이지 문의', path: '/settings/inquiries', icon: 'alerts-logs' },
      { key: 'settings-storage', label: '저장 공간·백업', path: '/settings/control/storage', icon: 'folder', tabs: [
        { key: 'settings-storage', label: '저장 공간', path: '/settings/control/storage' },
        { key: 'admin-storage', label: '사용량', path: '/admin/storage' },
        { key: 'admin-backup', label: '데이터 백업', path: '/admin/backup' },
      ] },
      { key: 'admin-home', label: '시스템', path: '/admin', icon: 'settings', tabs: [
        { key: 'admin-home', label: '관리자 현황', path: '/admin' },
        { key: 'admin-system', label: '시스템 설정', path: '/admin/system' },
        { key: 'admin-menu', label: '메뉴 관리', path: '/admin/menu' },
        { key: 'admin-flags', label: '기능 공개', path: '/admin/feature-flags' },
        { key: 'admin-notices', label: '공지사항', path: '/admin/notices' },
        { key: 'admin-executions', label: '작업 실행 기록', path: '/admin/executions' },
        { key: 'admin-changelog', label: '업데이트 기록', path: '/admin/changelog' },
      ] },
    ],
  },
  {
    // 하우투카(2026-12-24): 견적 사이트(rentcar/)의 상담 신청함과 상담 업체 계정. 회사 직원 전용(서버도 막습니다).
    // 상담 업체는 이 메뉴가 아니라 로그인하면 나오는 업체 화면(RentcarPartnerPortal)을 씁니다.
    key: 'howtocar', label: 'HOWTO CAR', path: '/howtocar/leads', planet: 'pluto', staffOnly: true,
    items: [
      { key: 'rentcar-leads', label: '상담 DB', path: '/howtocar/leads', icon: 'activity' },
      { key: 'howtocar-partners', label: '상담 업체', path: '/howtocar/partners', icon: 'advertisers' },
      { key: 'howtocar-referral', label: '부업 파트너', path: '/howtocar/referral', icon: 'link' },
    ],
  },
  {
    // HOWTO PLAY(2026-12-26): 유소년 축구 사이트 play.howtom.co.kr의 문의. 회사 직원 전용(서버도 막습니다).
    key: 'howtoplay', label: 'HOWTO PLAY', path: '/howtoplay/inquiries', planet: 'pluto', staffOnly: true,
    items: [
      { key: 'howtoplay-inquiries', label: '문의 확인', path: '/howtoplay/inquiries', icon: 'activity' },
    ],
  },
  {
    // 그린바스켓 자사몰(2026-12-26, 안나앤컴퍼니): 관리자는 별도 서비스라 새 탭으로 열고 유니버스 로그인을 넘겨받습니다(/go/gb).
    // 대표와 설정 > 조직·사업 권한에서 '그린바스켓'을 받은 직원에게만 보입니다.
    key: 'greenbasket', label: '그린바스켓', path: GB_LAUNCH_PATH, planet: 'pluto', staffOnly: true,
    items: [
      { key: 'greenbasket-admin', label: '관리자 ↗', path: GB_LAUNCH_PATH, icon: 'shop', external: true },
    ],
  },
];

/** 역할별 메뉴 권한 목록입니다. 탭으로 합쳐진 화면도 예전 key 그대로 따로 권한을 줄 수 있게 남겨둡니다. */
export const universePermissionItems = universeMenuGroups.flatMap(group =>
  group.items.flatMap(item => {
    const entries = item.tabs?.length ? item.tabs : [item];
    return entries.map(entry => ({
      key: entry.key,
      label: item.tabs?.length && entry.label !== item.label ? `${group.label} ${item.label} · ${entry.label}` : `${group.label} ${item.label}`,
    }));
  }),
).filter((entry, index, list) => list.findIndex(other => other.key === entry.key) === index);

function pathMatches(pathname: string, path: string, prefixPath?: string) {
  if (pathname === path) return true;
  const base = prefixPath ?? path;
  return base !== '/home' && pathname.startsWith(`${base}/`);
}

/** 이 메뉴(또는 그 안의 탭)가 지금 주소와 정확히 같은지 봅니다. */
function exactlyMatches(pathname: string, item: UniverseMenuItem) {
  return pathname === item.path || Boolean(item.tabs?.some(tab => tab.path === pathname));
}

export function isUniverseItemActive(pathname: string, item: UniverseMenuItem, siblingItems: UniverseMenuItem[] = []): boolean {
  if (item.external) return false;
  if ((item.prefixPath ?? item.path) === '/home') return pathname === '/home';
  if (exactlyMatches(pathname, item)) return true;
  // 형제 메뉴(또는 형제의 탭)가 정확히 이 주소를 갖고 있으면 그 형제만 활성화합니다.
  // 이게 없으면 '광고주 목록'(/advertisers)처럼 상위 경로인 메뉴까지 같이 눌린 것처럼 보입니다.
  if (siblingItems.some(other => other !== item && exactlyMatches(pathname, other))) return false;
  if (pathMatches(pathname, item.path, item.prefixPath)) return true;
  return Boolean(item.tabs?.some(tab => pathMatches(pathname, tab.path, tab.prefixPath)));
}

type MenuLocation = { group: UniverseMenuGroup; item: UniverseMenuItem };

/** 지금 주소가 속한 메뉴를 찾습니다. 정확히 같은 주소를 먼저, 없으면 가장 긴 상위 경로를 씁니다. */
export function findUniverseMenuLocation(pathname: string): MenuLocation | null {
  const all = universeMenuGroups.flatMap(group => group.items.filter(item => !item.external).map(item => ({ group, item })));
  const exact = all.find(({ item }) => exactlyMatches(pathname, item));
  if (exact) return exact;
  let best: MenuLocation | null = null;
  let bestLength = 0;
  for (const location of all) {
    const candidates = [{ path: location.item.path, prefixPath: location.item.prefixPath }, ...(location.item.tabs ?? [])];
    for (const candidate of candidates) {
      const base = candidate.prefixPath ?? candidate.path;
      if (base === '/home' || !pathMatches(pathname, candidate.path, candidate.prefixPath)) continue;
      if (base.length > bestLength) { best = location; bestLength = base.length; }
    }
  }
  return best;
}

/** 유료(자동화) 메뉴의 화면 주소 목록(메뉴와 그 탭). 잠긴 계정이 주소로 들어와도 안내를 보여줍니다. */
const PAID_MENU_PATHS: string[] = universeMenuGroups.flatMap(group => group.items
  .flatMap(item => (item.paid
    ? [item.path, ...(item.tabs ?? []).map(tab => tab.path)]
    : (item.tabs ?? []).filter(tab => tab.paid).map(tab => tab.path))));

/** 이 메뉴 전체가 유료인지(메뉴가 유료이거나, 보이는 탭이 모두 유료). 그러면 메뉴 자체를 잠급니다. */
export function isFullyPaidItem(item: UniverseMenuItem): boolean {
  if (item.paid) return true;
  return Boolean(item.tabs?.length && item.tabs.every(tab => tab.paid));
}

/** 이 주소가 유료(자동화) 메뉴 화면인지 */
export function isPaidMenuPath(pathname: string): boolean {
  return PAID_MENU_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`));
}

/** /admin 아래에서 회사 직원에게도 여는 화면: 구독 상품, 결제 내역(2026-12-16 결정). */
export const STAFF_OPEN_ADMIN_PATHS = ['/admin/plans', '/admin/payments'] as const;

/** /admin 아래 화면(시스템·권한 묶음 등)은 관리자만 엽니다. 직원 메뉴에서는 숨깁니다. */
export function isAdminOnlyPath(path: string): boolean {
  if ((STAFF_OPEN_ADMIN_PATHS as readonly string[]).includes(path)) return false;
  return path === '/admin' || path.startsWith('/admin/');
}

/** 지금 화면 상단에 보여줄 탭입니다(합쳐진 메뉴의 화면일 때만). */
export function universeMenuTabsFor(pathname: string): UniverseMenuTab[] | null {
  const location = findUniverseMenuLocation(pathname);
  return location?.item.tabs?.length ? location.item.tabs : null;
}

export function activeUniverseGroup(pathname: string): UniverseMenuGroup['key'] {
  if (pathname === '/home' || pathname.startsWith('/today-operations')) return 'home';
  const location = findUniverseMenuLocation(pathname);
  if (location) return location.group.key;
  // 메뉴에 직접 걸려 있지 않은 화면(바로가기 카드나 버튼으로만 들어가는 화면)의 소속입니다.
  if (pathname.startsWith('/insights') || pathname.startsWith('/customer-analytics')) return 'insights';
  if (pathname === '/content' || pathname.startsWith('/content/') || pathname.startsWith('/creative-requests') || pathname.startsWith('/support/sales')) return 'content';
  if (pathname === '/assets' || pathname.startsWith('/assets/')) return 'content';
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return 'settings';
  if (pathname.startsWith('/automation') || pathname.startsWith('/ai-') || pathname.startsWith('/ad-schedule') || pathname.startsWith('/notification-send') || pathname.startsWith('/operations-history')) return 'automation';
  // /ad-accounts/connections, /ad-accounts/data-sync는 설정 > 매체 계정 연동 화면의 "열기" 버튼이
  // 유일한 진입점이라 '설정' 그룹으로 둡니다.
  if (pathname.startsWith('/ad-accounts')) return 'settings';
  if (pathname === '/work' || pathname.startsWith('/work/') || pathname.startsWith('/commission-settlement') || pathname === '/company' || pathname.startsWith('/company/')) return 'work';
  if (pathname.startsWith('/advertisers') || pathname.startsWith('/approval-queue') || pathname.startsWith('/shared-links') || pathname.startsWith('/settings/advertisers')) return 'advertisers';
  if (pathname.startsWith('/settings')) return 'settings';
  return 'insights';
}
