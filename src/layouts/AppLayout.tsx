import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { OptionalTopFilterBar } from './OptionalTopFilterBar';
import { RouteContentErrorBoundary } from './RouteContentErrorBoundary';
import { GlobalActionModal } from '../components/GlobalActionModal';
import { GlobalAdvertiserFilterScope } from './GlobalAdvertiserFilterScope';
import { UniversalTableFilterEnhancer } from '../components/UniversalTableFilterEnhancer';
import { SectionTabs } from '../components/SectionTabs';
import { useAuth } from '../context/AuthContext';
import { universeMenuTabsFor } from '../data/universeMenu';

/** 메뉴 하나로 합쳐진 화면들(universeMenu의 tabs)을 화면 상단 탭으로 오가게 합니다. */
function MenuSectionTabs({ pathname }: { pathname: string }) {
  const { user } = useAuth();
  // 광고주 계정은 등급별 메뉴만 보므로, 관리자용으로 묶인 탭은 보여주지 않습니다.
  if (user?.isAdvertiserAccount) return null;
  const tabs = universeMenuTabsFor(pathname);
  if (!tabs) return null;
  return <SectionTabs tabs={tabs.map(tab => ({ label: tab.label, to: tab.path, end: !tab.prefixPath }))} />;
}

// AppErrorBoundary
//  └─ AppLayout            ← 이 컴포넌트
//      ├─ Sidebar
//      └─ MainArea
//          ├─ OptionalTopFilterBar
//          └─ PageContent
//              └─ RouteContentErrorBoundary
//                  └─ Outlet
export function AppLayout() {
  const { pathname } = useLocation();
  return (
    <div className="app-shell">
      <Sidebar />
      <div className="main-area">
        <OptionalTopFilterBar />
        <GlobalAdvertiserFilterScope />
        <div className="page-content">
          <div className="page-content-fade" key={pathname}>
            <MenuSectionTabs pathname={pathname} />
            <RouteContentErrorBoundary>
              <Outlet />
            </RouteContentErrorBoundary>
          </div>
        </div>
      </div>
      <UniversalTableFilterEnhancer />
      <GlobalActionModal />
    </div>
  );
}
