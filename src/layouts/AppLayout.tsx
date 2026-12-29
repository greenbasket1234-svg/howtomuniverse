import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { AppTopbar } from './AppTopbar';
import { RouteContentErrorBoundary } from './RouteContentErrorBoundary';
import { GlobalAdvertiserFilterScope } from './GlobalAdvertiserFilterScope';
import { UniversalTableFilterEnhancer } from '../components/UniversalTableFilterEnhancer';
import { SectionTabs } from '../components/SectionTabs';
import { useAuth } from '../context/AuthContext';
import { activeUniverseGroup, browserTabFor, tabIconFor, HQ_GROUP_KEY, isAdminOnlyPath, isHqGroupKey, isPaidMenuPath, isUniverseItemActive, universeMenuTabsFor } from '../data/universeMenu';
import { useVisibleMenuGroups } from './useVisibleMenuGroups';
import { useAutomationPlan } from '../utils/automationPlan';
import { LEADS_PLAN_NOTICE, PaidPlanLockedPage } from '../features/paidPlan/PaidPlanNotice';
import { CompanyScope } from '../control/CompanyUi';
import { ChatProvider, useChat } from '../features/chat/ChatProvider';
import { UnreadPopup } from '../features/chat/UnreadPopup';

/** 메뉴 하나로 합쳐진 화면들(universeMenu의 tabs)을 화면 상단 탭으로 오가게 합니다. */
function MenuSectionTabs({ pathname }: { pathname: string }) {
  const { user, isAdmin } = useAuth();
  const groups = useVisibleMenuGroups();
  // 광고주 계정은 관리자와 같은 메뉴에서 열어준 탭만 봅니다(좌측 메뉴와 같은 목록).
  // 직원은 /admin 화면 탭을 빼고 봅니다.
  // 탭 목록은 좌측 메뉴와 같은 곳(useVisibleMenuGroups)에서 가져와 잠긴 유료 탭에 자물쇠를 붙입니다.
  const visibleTabs = groups.flatMap(group => group.items.filter(item => isUniverseItemActive(pathname, item, group.items)))[0]?.tabs ?? null;
  const tabs = user?.isAdvertiserAccount
    ? visibleTabs
    : (universeMenuTabsFor(pathname)?.filter(tab => isAdmin || !isAdminOnlyPath(tab.path))
      .map(tab => ({ ...tab, locked: Boolean(visibleTabs?.find(other => other.key === tab.key)?.locked) })) ?? null);
  if (!tabs || tabs.length < 2) return null;
  return <SectionTabs tabs={tabs.map(tab => ({ label: tab.label, to: tab.path, end: !tab.prefixPath, locked: tab.locked }))} />;
}

// AppErrorBoundary
//  └─ AppLayout            ← 이 컴포넌트
//      ├─ Sidebar
//      └─ MainArea
//          ├─ AppTopbar (경로 · 광고주 필터 · 메뉴 검색)
//          └─ PageContent
//              └─ RouteContentErrorBoundary
//                  └─ Outlet
/** 유료(자동화) 메뉴 화면은 유료 플랜이 없는 광고주 쪽 계정에게 화면 대신 안내를 보여줍니다(서버도 402로 막습니다). */
function PageOutlet({ pathname }: { pathname: string }) {
  const plan = useAutomationPlan();
  const { user } = useAuth();
  if (plan.gated && !plan.allowed && isPaidMenuPath(pathname)) return <PaidPlanLockedPage />;
  // 광고주 계정: 유료 플랜이 없으면 DB 데이터(메타 잠재고객) 화면 대신 구독 안내를 보여줍니다.
  if (user?.isAdvertiserAccount && !plan.leadsAllowed && pathname.startsWith('/db-management')) return <PaidPlanLockedPage title={LEADS_PLAN_NOTICE.title} body={LEADS_PLAN_NOTICE.body} />;
  return <Outlet />;
}

/** 브라우저 탭 아이콘: 안 읽은 사내 채팅이 있으면 HQ 아이콘에 빨간 점. 로그아웃하면 점을 지웁니다. */
function TabIcon({ pathname }: { pathname: string }) {
  const { total } = useChat();
  const unread = total > 0;
  useEffect(() => {
    const set = (icon: string) => {
      const link = document.getElementById('app-favicon');
      if (link && link.getAttribute('href') !== icon) link.setAttribute('href', icon);
    };
    set(tabIconFor(pathname, unread));
    return () => set(tabIconFor(pathname, false));
  }, [pathname, unread]);
  return null;
}

export function AppLayout() {
  const { pathname } = useLocation();
  // HOWTOM HQ(회사 업무) 화면은 흰 바탕의 간결한 모양을 씁니다(styles/company.css).
  const group = activeUniverseGroup(pathname);
  const company = group === HQ_GROUP_KEY;
  // 브라우저 탭: HQ 화면은 'HOWTOM HQ · 화면 이름'과 다른 아이콘으로, 유니버스는 'HOWTOM 유니버스' 그대로
  useEffect(() => {
    document.title = browserTabFor(pathname).title;
  }, [pathname]);
  return (
    <ChatProvider>
    <TabIcon pathname={pathname} />
    <CompanyScope.Provider value={company}>
    <div className={`app-shell hx-shell${company ? ' is-company' : ''}`}>
      <Sidebar />
      <div className="main-area">
        <AppTopbar />
        <GlobalAdvertiserFilterScope />
        <div className="page-content">
          <div className="page-content-fade" key={pathname}>
            <MenuSectionTabs pathname={pathname} />
            <RouteContentErrorBoundary>
              <PageOutlet pathname={pathname} />
            </RouteContentErrorBoundary>
          </div>
        </div>
      </div>
      <UniversalTableFilterEnhancer />
      {isHqGroupKey(group) && <UnreadPopup />}
    </div>
    </CompanyScope.Provider>
    </ChatProvider>
  );
}
