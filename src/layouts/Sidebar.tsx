import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, LogOut, Menu, Settings, X } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { activeUniverseGroup, isUniverseItemActive, universeMenuGroups, CONTENT_STUDIO_URL, type UniverseMenuGroup } from '../data/universeMenu';
import { HowtomUniverseLogo } from '../components/HowtomUniverseLogo';
import { loadMenuVisibility } from '../control/controlStore';
const SIDEBAR_COLLAPSED_KEY = 'howtom-universe-v08-sidebar-collapsed';
const ACTIVE_SECTION_KEY = 'howtom-universe-v08-active-section';

function PlanetIcon({ planet }: { planet: UniverseMenuGroup['planet'] }) {
  return <span className={`universe-planet-icon planet-${planet}`} aria-hidden="true"><i /></span>;
}

function SidebarFooter({ collapsed }: { collapsed: boolean }) {
  const { user, logout, isAdmin } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ bottom: number; left: number }>({ bottom: 60, left: 16 });
  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpen]);
  useEffect(() => {
    if (menuOpen && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setMenuPos({ bottom: window.innerHeight - r.top + 8, left: r.left });
    }
  }, [menuOpen]);
  return (
    <div className={`sidebar-footer ${collapsed ? 'collapsed' : ''}`} style={{ position: 'relative' }}>
      <button
        ref={btnRef}
        type="button"
        className="sidebar-avatar"
        onClick={(e) => { e.stopPropagation(); setMenuOpen(v => !v); }}
        aria-label="계정 메뉴"
        aria-expanded={menuOpen}
      >
        {(user?.name || '관').slice(0, 1)}
      </button>
      {!collapsed && (
        <div className="sidebar-footer-copy">
          <div className="sidebar-footer-name">{user?.name || user?.email || '사용자'}</div>
          <div className="sidebar-footer-role">{isAdmin ? '관리자' : '광고주'}</div>
        </div>
      )}
      {menuOpen && (
        <div
          className="sidebar-footer-menu"
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'fixed', bottom: menuPos.bottom, left: menuPos.left, zIndex: 9999 }}
        >
          <div className="sidebar-footer-menu-name">{user?.name || user?.email || '사용자'} · {isAdmin ? '관리자' : '광고주'}</div>
          <Link to="/settings" className="sidebar-footer-menu-item" onClick={() => setMenuOpen(false)}>
            <Settings size={15} /> 설정
          </Link>
          <button type="button" className="sidebar-footer-menu-item danger" onClick={logout}>
            <LogOut size={15} /> 로그아웃
          </button>
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  const { pathname } = useLocation();
  const { isAdmin, user, refreshUser } = useAuth();
  // 어드민 전용 메뉴 항목 key 목록 — 비어드민 계정에서는 숨깁니다.
  const ADMIN_ONLY_ITEM_KEYS = new Set(['advertiser-permission']);
  const currentGroup = activeUniverseGroup(pathname);
  // 광고주 계정은 로그인 시점의 구독 등급이 화면에 그대로 남아있을 수 있습니다
  // (관리자가 그 사이에 등급을 바꿨을 수 있음) - 화면을 이동할 때마다 최신 등급을
  // 다시 확인해서 메뉴가 항상 지금 등급을 반영하도록 합니다.
  useEffect(() => { if (user?.isAdvertiserAccount) void refreshUser(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  // 모바일(좁은 화면)에서는 사이드바 전체를 화면 밖에 숨겨두고, 상단 햄버거 버튼을 눌렀을 때만
  // 오프캔버스 드로어로 슬라이드해 들어오게 합니다. 데스크톱 사이드바를 그냥 축소한 아이콘
  // 레일만으로는(72px) 실제 스마트폰 화면에서 여전히 콘텐츠 폭을 크게 잡아먹기 때문입니다.
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  // 관리자 > 메뉴 노출 설정을 실제로 반영합니다. 라우트 자체는 지우지 않고 사이드바
  // 목록에서만 숨기는 방식이라(관리자 설정 화면 설명과 동일한 원칙), 관리자가 직접 주소로
  // 들어가면 여전히 화면은 열립니다 - 이건 "노출 정책"이지 "접근 차단"이 아니기 때문입니다.
  const [menuRevision, setMenuRevision] = useState(0);
  useEffect(() => {
    const bump = () => setMenuRevision(v => v + 1);
    window.addEventListener('howtom:control-changed', bump);
    return () => window.removeEventListener('howtom:control-changed', bump);
  }, []);
  const menuVisibility = useMemo(() => loadMenuVisibility(), [menuRevision]);
  // 광고주 계정: 구독 등급(tier)에 따라 접근 가능한 그룹·항목만 보여줍니다.
  // tier 1(VIEW) → 기본 운영 데이터, tier 2(INSIGHT) → 분석·AI, tier 3(CONTENT PRO) → 콘텐츠 제작
  const advertiserGroups = useMemo((): UniverseMenuGroup[] => {
    const tier = user?.tier ?? 0;
    const groups: UniverseMenuGroup[] = [];

    // 홈 (모든 tier)
    groups.push({
      key: 'home', label: '홈', path: '/home', planet: 'earth',
      items: [
        { key: 'home-overview', label: '통합 홈', path: '/home', icon: 'dashboard' },
      ],
    });

    // 운영센터 (tier 1+)
    if (tier >= 1) {
      const opItems: UniverseMenuGroup['items'] = [
        { key: 'dashboard',   label: '대시보드',      path: '/dashboard',   icon: 'dashboard' },
        { key: 'kpi-goals',   label: 'KPI 관리',      path: '/kpi-goals',   icon: 'target' },
        { key: 'campaigns',   label: '캠페인 관리',   path: '/campaigns',   icon: 'campaigns' },
        { key: 'keywords',    label: '키워드 관리',   path: '/keywords',    icon: 'keyword-analysis' },
        { key: 'creatives',   label: '소재 관리',     path: '/creatives',   icon: 'creative-library' },
      ];
      groups.push({ key: 'operations', label: '광고 운영', path: '/dashboard', planet: 'jupiter', items: opItems });
      groups.push({
        key: 'reports', label: '보고서', path: '/report-center', planet: 'pluto',
        items: [
          { key: 'report-center', label: '보고서', path: '/report-center', prefixPath: '/report-center', icon: 'reports' },
          { key: 'ad-data',       label: '일간 광고 데이터', path: '/reports', icon: 'reports' },
        ],
      });
    }

    // 인사이트 (tier 2+)
    if (tier >= 2) {
      const insightItems: UniverseMenuGroup['items'] = [
        { key: 'integrated-performance',   label: '통합 성과 분석', path: '/insights/performance',           icon: 'trend' },
        { key: 'media-analysis',           label: '매체별 분석',    path: '/insights/media',                 icon: 'trend' },
        { key: 'campaign-analysis',        label: '캠페인 분석',    path: '/insights/campaigns',             icon: 'campaigns' },
        { key: 'creative-analysis',        label: '소재 분석',      path: '/insights/creatives',             icon: 'creative-library' },
        { key: 'budget-recommendations',   label: '예산 추천',      path: '/budget-recommendations',          icon: 'trend' },
        { key: 'ai-recommendations',       label: 'AI 추천',        path: '/insights/ai-recommendations',    icon: 'automation-rules' },
      ];
      groups.push({ key: 'insights', label: '분석·AI', path: '/insights', planet: 'neptune', items: insightItems });
    }

    // 콘텐츠 (tier 3+)
    if (tier >= 3) {
      groups.push({
        key: 'content', label: '콘텐츠', path: '/content', planet: 'saturn',
        items: [
          { key: 'content-studio', label: '콘텐츠 제작소 ↗', path: CONTENT_STUDIO_URL, icon: 'dashboard', external: true },
        ],
      });
    }

    // AI 자동화 (tier 2+)
    if (tier >= 2) {
      groups.push({
        key: 'automation', label: '자동화', path: '/automation/overview', planet: 'mars',
        items: [
          { key: 'automation-overview', label: '자동화 현황', path: '/automation/overview', icon: 'automation-rules' },
        ],
      });
    }

    return groups;
  }, [user?.tier]);
  const groups = useMemo(
    () => user?.isAdvertiserAccount
      ? advertiserGroups
      : universeMenuGroups
      .filter(group => !group.adminOnly || isAdmin)
      // 설정 메뉴는 관리자 메뉴 노출 화면 설명대로 "메인 메뉴 마지막 유지" 대상이라 항상 보여줍니다.
      .filter(group => menuVisibility[group.label] !== false),
    [isAdmin, menuVisibility, user?.isAdvertiserAccount, advertiserGroups],
  );

  const [manualCollapsed, setManualCollapsed] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'; }
    catch { return false; }
  });
  const [activeSectionKey, setActiveSectionKey] = useState<string | null>(() => {
    try {
      const saved = sessionStorage.getItem(ACTIVE_SECTION_KEY);
      return saved && groups.some(group => group.key === saved) ? saved : null;
    } catch { return null; }
  });

  useEffect(() => {
    if (pathname === '/home') {
      setActiveSectionKey(null);
      setManualCollapsed(false);
      try {
        sessionStorage.removeItem(ACTIVE_SECTION_KEY);
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false');
      } catch { /* ignore */ }
      return;
    }
    // 실제로 다른 페이지로 이동했을 때만(주소가 바뀌었을 때만) 열려있던 메뉴판을 그 페이지가
    // 속한 그룹으로 다시 맞춥니다. 그렇지 않으면 예전에 클릭해서 열어뒀던 메뉴판이 계속 "눌린"
    // 상태로 남아, 실제 위치인 다른 메뉴와 함께 2개가 활성화된 것처럼 보이는 버그가 생깁니다.
    // (메인 메뉴 버튼만 눌러서 그 메뉴판을 미리 열어보는 동작은 페이지 이동이 없으므로 영향받지 않습니다.)
    const resolved = activeUniverseGroup(pathname);
    setActiveSectionKey(prev => {
      if (prev === resolved) return prev;
      try { sessionStorage.setItem(ACTIVE_SECTION_KEY, resolved); } catch { /* ignore */ }
      return resolved;
    });
  }, [pathname]);

  const activeSection = groups.find(group => group.key === activeSectionKey) ?? null;
  const railMode = manualCollapsed || Boolean(activeSection);

  // 서브메뉴는 닫히는 동안에도 내용을 유지해야 자연스럽게 접힙니다.
  // (바로 언마운트하면 폭이 줄기 전에 글자가 사라져 끊겨 보입니다.)
  const [renderedSection, setRenderedSection] = useState<UniverseMenuGroup | null>(activeSection);
  useEffect(() => {
    if (activeSection) setRenderedSection(activeSection);
  }, [activeSection]);

  const selectMainMenu = (group: UniverseMenuGroup) => {
    setActiveSectionKey(group.key);
    setManualCollapsed(false);
    try {
      sessionStorage.setItem(ACTIVE_SECTION_KEY, group.key);
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false');
    } catch { /* ignore */ }
  };

  const toggleMainSidebar = () => {
    if (activeSection) {
      setActiveSectionKey(null);
      setManualCollapsed(false);
      try {
        sessionStorage.removeItem(ACTIVE_SECTION_KEY);
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false');
      } catch { /* ignore */ }
      return;
    }
    setManualCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const resetToHome = () => {
    setActiveSectionKey(null);
    setManualCollapsed(false);
    try {
      sessionStorage.removeItem(ACTIVE_SECTION_KEY);
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false');
    } catch { /* ignore */ }
  };

  return (
    <Fragment>
      <header className="mobile-topbar">
        <Link to="/home" className="mobile-topbar-brand" aria-label="HOWTOM 유니버스 통합 홈" onClick={resetToHome}>
          <HowtomUniverseLogo compact />
        </Link>
        <button
          type="button"
          className="mobile-topbar-toggle"
          onClick={() => setMobileOpen(v => !v)}
          aria-label={mobileOpen ? '메뉴 닫기' : '메뉴 열기'}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </header>
      {mobileOpen && <div className="mobile-sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />}
      <aside className={`sidebar universe-sidebar universe-primary-sidebar ${railMode ? 'is-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="universe-brand-row">
          <Link to="/home" className="universe-brand universe-brand-css-link" aria-label="HOWTOM 유니버스 통합 홈" onClick={resetToHome}>
            <HowtomUniverseLogo compact={railMode} />
          </Link>
          <button
            type="button"
            className="sidebar-collapse-button"
            onClick={toggleMainSidebar}
            aria-label={railMode ? '메인메뉴 펼치기' : '메인메뉴 접기'}
            title={railMode ? '메인메뉴 펼치기' : '메인메뉴 접기'}
          >
            {railMode ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        </div>

        <nav className="sidebar-nav universe-main-nav">
          {groups.map(group => {
            const isActiveGroup = currentGroup === group.key || activeSectionKey === group.key;
            return (
              <div key={group.key} className={`universe-menu-group ${isActiveGroup ? 'active-group' : ''}`}>
                <button
                  type="button"
                  className={`universe-group-button ${isActiveGroup ? 'active' : ''}`}
                  onClick={() => selectMainMenu(group)}
                  title={railMode ? group.label : undefined}
                  aria-pressed={activeSectionKey === group.key}
                >
                  <PlanetIcon planet={group.planet} />
                  <span className="universe-group-label">{group.label}</span>
                </button>
              </div>
            );
          })}
        </nav>
        <SidebarFooter collapsed={railMode} />
      </aside>

      {renderedSection && (
        <aside
          className={`universe-secondary-sidebar ${activeSection ? 'is-open' : 'is-closed'} ${mobileOpen ? 'mobile-open' : ''}`}
          aria-label={`${renderedSection.label} 서브메뉴`}
          aria-hidden={activeSection ? undefined : true}
        >
          <div className="universe-secondary-head">
            <button type="button" className="universe-secondary-back" onClick={() => setActiveSectionKey(null)} aria-label="메인 메뉴로 돌아가기">
              <ChevronLeft size={17} />
            </button>
            <span>메뉴</span>
            <strong>{renderedSection.label}</strong>
          </div>
          <nav className="universe-secondary-nav" key={renderedSection.key}>
            {renderedSection.items.filter(item => isAdmin || !ADMIN_ONLY_ITEM_KEYS.has(item.key)).map((item, index) => {
              const active = isUniverseItemActive(pathname, item, renderedSection.items);
              const label = `${item.label}${item.planned ? ' (미구현)' : ''}`;
              // 콘텐츠 제작소처럼 완전히 다른 배포 서비스로 이동하는 항목은 내부 라우팅(Link)이 아니라
              // 새 탭에서 여는 일반 링크로 처리합니다(Link는 이 앱 안에서의 이동만 위한 것입니다).
              if (item.external) {
                return (
                  <a
                    key={item.key}
                    href={item.path}
                    target="_blank"
                    rel="noreferrer"
                    style={{ '--stagger': index } as CSSProperties}
                    className="universe-secondary-item"
                  >
                    {label}
                  </a>
                );
              }
              return (
                <Link
                  key={item.key}
                  to={item.path}
                  style={{ '--stagger': index } as CSSProperties}
                  className={`universe-secondary-item ${active ? 'active' : ''} ${item.planned ? 'planned' : ''}`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
        </aside>
      )}
    </Fragment>
  );
}
