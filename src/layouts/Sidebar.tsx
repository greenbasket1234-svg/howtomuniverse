import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { KakaoSymbol } from '../components/KakaoSymbol';
import {
  BookOpen, CalendarCheck, CalendarDays, Car, ChevronDown, CircleDot, ClipboardList, Database, ExternalLink, FileText, FolderOpen, Gem, History, Image as ImageIcon, Images, Inbox, Wallet,
  LayoutDashboard, LineChart, Link2, Lock, LogOut, Megaphone, Menu, Palette, PanelLeftClose, PanelLeftOpen, Plug,
  Receipt, Settings, ShieldBan, PanelsTopLeft, ShieldCheck, ShoppingBasket, Sparkles, Target, TrendingUp, Users, X, Zap, type LucideIcon,
  MessageCircle, ListTodo, Home, Landmark, MessagesSquare,
  Mail,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { activeUniverseGroup, HQ_GROUP_KEY, HQ_NAME, hqMenu, hqSections, isHqGroupKey, isHqOpenKey, isUniverseItemActive, type HqSection, type UniverseMenuGroup } from '../data/universeMenu';
import { useVisibleMenuGroups } from './useVisibleMenuGroups';
import { PaidPlanModal } from '../features/paidPlan/PaidPlanNotice';
import { MediaLogo } from '../components/MediaLogo';
import { hrApi } from '../control/hrApi';
import { isFullScopeStaff } from '../utils/staffAccess';
import { useTitleBadge } from './useTitleBadge';

const SIDEBAR_COLLAPSED_KEY = 'howtom-universe-v09-sidebar-collapsed';
const OPEN_GROUPS_KEY = 'howtom-universe-v09-open-groups';

const GROUP_ICONS: Record<UniverseMenuGroup['key'], LucideIcon> = {
  home: Megaphone,
  operations: Megaphone,
  insights: LayoutDashboard,
  reports: FileText,
  content: ImageIcon,
  assets: ImageIcon,
  automation: Sparkles,
  plus: Gem,
  advertisers: Users,
  work: ClipboardList,
  settings: Settings,
  admin: Settings,
  howtocar: Car,
  howtoplay: CircleDot,
  greenbasket: ShoppingBasket,
};

/** HQ 대메뉴(홈·소통·업무·재무) 아이콘 */
const HQ_SECTION_ICONS: Record<HqSection['key'], LucideIcon> = {
  'hq-home': Home,
  'hq-talk': MessagesSquare,
  'hq-work': ClipboardList,
  'hq-finance': Landmark,
};

/** 하위 메뉴 아이콘: universeMenu의 icon 값 → 아이콘. (스튜디오 사이드바처럼 메뉴마다 아이콘을 붙입니다) */
const ITEM_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  campaigns: Megaphone,
  'creative-library': Images,
  target: Target,
  'schedule-slots': CalendarDays,
  activity: Database,
  trend: TrendingUp,
  'automation-rules': Sparkles,
  reports: FileText,
  palette: Palette,
  shop: ShoppingBasket,
  folder: FolderOpen,
  link: Link2,
  history: History,
  advertisers: Users,
  settlement: Receipt,
  approval: ShieldCheck,
  'click-guard': ShieldBan,
  homepage: PanelsTopLeft,
  requests: Inbox,
  chat: MessageCircle,
  mail: Mail,
  expense: Wallet,
  ledger: BookOpen,
  calendar: CalendarCheck,
  tasks: ListTodo,
  'ad-accounts': Plug,
  settings: Settings,
};
const itemIcon = (key?: string): LucideIcon => (key && ITEM_ICONS[key]) || FileText;

/** 메뉴 아이콘. brandIcons가 있으면 매체 로고를 나란히(예: 부정클릭차단 = 네이버·구글), 없으면 선 아이콘. */
function MenuItemIcon({ icon, brandIcons }: { icon?: string; brandIcons?: string[] }) {
  if (brandIcons?.length) {
    return (
      <span className="hx-sub-icon hx-sub-brand-icons" aria-hidden="true">
        {brandIcons.map(name => <MediaLogo key={name} name={name} size={14} />)}
      </span>
    );
  }
  const ItemIcon = itemIcon(icon);
  return <ItemIcon size={16} strokeWidth={1.9} aria-hidden="true" className="hx-sub-icon" />;
}

/** '광고주'·'설정'은 운영 메뉴와 성격이 달라 사이드바 아래쪽 "관리" 묶음으로 나눠 보여줍니다. */
const MANAGE_GROUP_KEYS = new Set<UniverseMenuGroup['key']>(['advertisers', 'settings', 'admin']);

/** 하우투카·HOWTO PLAY·그린바스켓은 광고 운영과 별개인 서비스라 맨 아래 "서비스" 묶음에 둡니다. */
const SERVICE_GROUP_KEYS = new Set<UniverseMenuGroup['key']>(['howtocar', 'howtoplay', 'greenbasket']);

const cleanLabel = (label: string) => label.replace(/\s*↗\s*$/, '');

/** HOWTOM 유니버스 브랜드 마크(사이드바용). 콘텐츠 제작소(Studio)와 같은 모양: 그라디언트 글자 마크 + Sora 글꼴 워드마크 */
export function HowtomBrandMark({ compact = false, hq = false }: { compact?: boolean; hq?: boolean }) {
  return (
    <span className={`hx-brand ${compact ? 'is-compact' : ''}`}>
      <span className="hx-brand-mark" aria-hidden="true">{hq ? 'H' : 'U'}</span>
      {!compact && (
        <span className="hx-brand-text">
          <strong>HOWTOM</strong>
          <span>{hq ? 'HQ · 회사 업무' : 'Universe · 광고 성과 플랫폼'}</span>
        </span>
      )}
    </span>
  );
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
  const name = user?.name || user?.email || '사용자';
  const role = isAdmin ? '관리자' : user?.isAdvertiserAccount ? '광고주' : '팀원';
  return (
    <div className="hx-footer">
      <button
        ref={btnRef}
        type="button"
        className="hx-account"
        onClick={(e) => { e.stopPropagation(); setMenuOpen(v => !v); }}
        aria-label="계정 메뉴"
        aria-expanded={menuOpen}
        title={collapsed ? `${name} · ${role}` : undefined}
      >
        <span className="hx-avatar" aria-hidden="true">{name.slice(0, 1)}</span>
        {!collapsed && (
          <span className="hx-account-copy">
            <strong>{name}</strong>
            <span>{user?.email && user.email !== name ? user.email : role}</span>
          </span>
        )}
      </button>
      {!collapsed && (
        <button type="button" className="hx-icon-button hx-logout" onClick={logout} aria-label="로그아웃" title="로그아웃">
          <LogOut size={16} />
        </button>
      )}
      {menuOpen && (
        <div
          className="sidebar-footer-menu"
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'fixed', bottom: menuPos.bottom, left: menuPos.left, zIndex: 9999 }}
        >
          <div className="sidebar-footer-menu-name">{name} · {role}</div>
          <Link to="/settings" className="sidebar-footer-menu-item" onClick={() => setMenuOpen(false)}>
            <Settings size={15} /> 설정
          </Link>
          <Link to="/settings/control/account" className="sidebar-footer-menu-item" onClick={() => setMenuOpen(false)}>
            <KakaoSymbol size={15} /> 카카오 로그인 연결
          </Link>
          {user && !user.isAdvertiserAccount && (user.isOwner || isFullScopeStaff(user)) && (
            <button type="button" className="sidebar-footer-menu-item" onClick={() => { void hrApi.checkOut().catch(() => undefined).finally(logout); }}>
              <LogOut size={15} /> 퇴근하고 나가기
            </button>
          )}
          <button type="button" className="sidebar-footer-menu-item danger" onClick={logout}>
            <LogOut size={15} /> 로그아웃
          </button>
        </div>
      )}
    </div>
  );
}

function loadOpenGroups(): string[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(OPEN_GROUPS_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : [];
  } catch { return []; }
}

export function Sidebar() {
  const { pathname } = useLocation();
  const { user, refreshUser } = useAuth();
  const groups = useVisibleMenuGroups();
  // 확인할 일(안 읽은 채팅·처리할 요청) 합계를 브라우저 탭 제목 앞에 붙여요. 같은 메뉴가 두 번 나와도 한 번만 세요.
  const waitingTotal = useMemo(() => {
    const seen = new Map<string, number>();
    for (const g of groups) for (const item of g.items) if (item.badge) seen.set(item.key, parseInt(item.badge, 10) || 0);
    return [...seen.values()].reduce((a, b) => a + b, 0);
  }, [groups]);
  useTitleBadge(waitingTotal);
  const currentGroup = activeUniverseGroup(pathname);

  // 광고주 계정은 로그인 후 관리자가 등급을 바꿨을 수 있어, 화면을 옮길 때마다 최신 등급을 다시 확인합니다.
  useEffect(() => { if (user?.isAdvertiserAccount) void refreshUser(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // 모바일(좁은 화면)에서는 사이드바를 화면 밖에 두고, 상단 햄버거 버튼으로 여닫습니다.
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'; }
    catch { return false; }
  });
  const setCollapsedPersist = (next: boolean) => {
    setCollapsed(next);
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next)); } catch { /* ignore */ }
  };

  // 펼쳐진 대메뉴: 지금 화면이 속한 메뉴는 항상 펼치고, 사용자가 연 메뉴도 함께 유지합니다.
  const [openGroups, setOpenGroups] = useState<string[]>(loadOpenGroups);
  const persistOpen = (next: string[]) => {
    setOpenGroups(next);
    try { sessionStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  // HQ(회사 업무·서비스)에서는 다른 대메뉴로 옮기면 지금 보는 대메뉴만 펼쳐 둡니다.
  const hqSectionList = hqSections(groups.find(group => group.key === HQ_GROUP_KEY)?.items ?? []);
  const currentHqSection = currentGroup === HQ_GROUP_KEY
    ? hqSectionList.find(section => section.items.some(item => isUniverseItemActive(pathname, item, hqSectionList.flatMap(other => other.items))))?.key
    : undefined;
  const currentOpenKey = currentHqSection ?? currentGroup;
  useEffect(() => {
    if (currentOpenKey === 'home') return;
    setOpenGroups(prev => {
      const next = isHqOpenKey(currentOpenKey)
        ? [...prev.filter(key => !isHqOpenKey(key)), currentOpenKey]
        : prev.includes(currentOpenKey) ? prev : [...prev, currentOpenKey];
      if (next.length === prev.length && next.every(key => prev.includes(key))) return prev;
      try { sessionStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [currentOpenKey]);

  const onGroupClick = (group: { key: string }) => {
    // 접힌(아이콘만 보이는) 상태에서 누르면 사이드바를 펼치고 그 메뉴를 엽니다.
    if (collapsed && !mobileOpen) {
      setCollapsedPersist(false);
      if (!openGroups.includes(group.key)) persistOpen([...openGroups, group.key]);
      return;
    }
    persistOpen(openGroups.includes(group.key)
      ? openGroups.filter(key => key !== group.key)
      : [...openGroups, group.key]);
  };

  // 잠긴 유료(자동화) 메뉴를 누르면 화면을 옮기지 않고 유료 플랜 안내 창을 띄웁니다.
  const [paidNotice, setPaidNotice] = useState<{ label: string; notice?: { title: string; body: string }; separate?: boolean } | null>(null);

  const rail = collapsed && !mobileOpen;
  // HOWTOM HQ(회사 업무·서비스)에 있을 때는 HQ 메뉴만, 유니버스에 있을 때는 HQ를 뺀 메뉴만 보여 줍니다(왼쪽 위 앱 전환 메뉴로 오감).
  const hqData = hqMenu(groups);
  const hqOn = Boolean(hqData.entryPath);
  const hq = hqOn && isHqGroupKey(currentGroup) ? hqData : null;
  const homePath = hq?.entryPath || '/home';
  const homeLabel = hq ? `${HQ_NAME} 첫 화면` : 'HOWTOM 유니버스 홈';
  const universeGroups = groups.filter(group => group.key !== HQ_GROUP_KEY && !(hqOn && isHqGroupKey(group.key)));
  const operateGroups = universeGroups.filter(group => !MANAGE_GROUP_KEYS.has(group.key) && !SERVICE_GROUP_KEYS.has(group.key));
  const manageGroups = universeGroups.filter(group => MANAGE_GROUP_KEYS.has(group.key));
  const serviceGroups = universeGroups.filter(group => SERVICE_GROUP_KEYS.has(group.key));

  const renderGroup = (group: UniverseMenuGroup | HqSection) => {
    const Icon = { ...GROUP_ICONS, ...HQ_SECTION_ICONS }[group.key] ?? Megaphone;
    const isCurrent = currentOpenKey === group.key;
    const isOpen = !rail && openGroups.includes(group.key);
    const subId = `hx-sub-${group.key}`;
    // 메뉴 묶음이 닫혀 있거나 사이드바를 접었을 때도 안에 확인할 일이 있으면 보이게 해요.
    const waiting = group.items.reduce((sum, item) => sum + (parseInt(item.badge || '', 10) || 0), 0);
    return (
      <div key={group.key} className={`hx-group ${isCurrent ? 'is-current' : ''} ${isOpen ? 'is-open' : ''}`}>
        <button
          type="button"
          className="hx-group-button"
          onClick={() => onGroupClick(group)}
          aria-expanded={rail ? undefined : isOpen}
          aria-controls={rail ? undefined : subId}
          title={rail ? group.label : undefined}
        >
          <Icon size={18} strokeWidth={1.8} aria-hidden />
          {!rail && <span className="hx-group-label">{group.label}</span>}
          {!rail && 'pro' in group && group.pro && <em className="hx-pro-chip" aria-label="유료 기능 묶음">PRO</em>}
          {!rail && !isOpen && waiting > 0 && <em className="hx-sub-badge" aria-label={`확인할 일 ${waiting}건`}>{waiting > 99 ? '99+' : waiting}</em>}
          {rail && waiting > 0 && <span className="hx-rail-dot" role="img" aria-label={`확인할 일 ${waiting}건`} />}
          {!rail && <ChevronDown size={15} className="hx-chevron" aria-hidden />}
        </button>
        {isOpen && (
          <ul className="hx-sub" id={subId}>
            {group.items.map(item => {
              const label = `${cleanLabel(item.label)}${item.planned ? ' (준비 중)' : ''}`;
              if (item.external) {
                return (
                  <li key={item.key}>
                    <a href={item.path} target="_blank" rel="noreferrer" className="hx-sub-item">
                      <MenuItemIcon icon={item.icon} brandIcons={item.brandIcons} />
                      <span>{label}</span>
                      <ExternalLink size={13} aria-hidden="true" className="hx-sub-ext" />
                    </a>
                  </li>
                );
              }
              if (item.locked) {
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className="hx-sub-item is-locked"
                      onClick={() => setPaidNotice({ label: cleanLabel(item.label), notice: item.lockNotice, separate: item.key === 'click-guard' })}
                      title={item.key === 'click-guard' ? '구독하면 쓸 수 있어요' : '유니버스 PRO에서 쓸 수 있어요'}
                    >
                      <MenuItemIcon icon={item.icon} brandIcons={item.brandIcons} />
                      <span>{label}</span>
                      {/* 2026-12-31: 자물쇠만 덩그러니 두지 않고, 다른 메뉴와 같은 글씨에 작은 PRO(부정클릭차단은 '구독') 표시를 붙입니다. */}
                      <em className="hx-sub-lock" aria-label={item.key === 'click-guard' ? '구독하면 쓸 수 있어요' : '유니버스 PRO에서 쓸 수 있어요'}><Lock size={10} aria-hidden="true" />{item.key === 'click-guard' ? '구독' : 'PRO'}</em>
                    </button>
                  </li>
                );
              }
              const active = isUniverseItemActive(pathname, item, group.items);
              return (
                <li key={item.key}>
                  <Link
                    to={item.path}
                    className={`hx-sub-item ${active ? 'is-active' : ''} ${item.planned ? 'is-planned' : ''}`}
                    aria-current={active ? 'page' : undefined}
                  >
                    <MenuItemIcon icon={item.icon} brandIcons={item.brandIcons} />
                    <span>{label}</span>
                    {item.badge && <em className="hx-sub-badge" aria-label={item.key === 'advertiser-subscription' ? `처리할 구독 신청 ${item.badge}건` : item.key === 'work-requests' ? `처리할 업무요청 ${item.badge}건` : undefined}>{item.badge}</em>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  return (
    <Fragment>
      <header className="hx-mobilebar">
        <Link to={homePath} className="hx-mobilebar-brand" aria-label={homeLabel}>
          <HowtomBrandMark hq={Boolean(hq)} />
        </Link>
        <button
          type="button"
          className="hx-icon-button"
          onClick={() => setMobileOpen(v => !v)}
          aria-label={mobileOpen ? '메뉴 닫기' : '메뉴 열기'}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>
      {mobileOpen && <div className="hx-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />}

      <aside className={`hx-sidebar ${rail ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`} aria-label="주 메뉴">
        <div className="hx-brand-row">
          <Link to={homePath} className="hx-brand-link" aria-label={homeLabel} title={rail ? (hq ? HQ_NAME : '홈') : undefined}>
            <HowtomBrandMark compact={rail} hq={Boolean(hq)} />
          </Link>
          <button
            type="button"
            className="hx-icon-button hx-collapse"
            onClick={() => setCollapsedPersist(!collapsed)}
            aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'}
            title={collapsed ? '사이드바 펼치기' : '사이드바 접기'}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        <nav className="hx-nav">
          {hq ? <>
          {/* 사이드바를 접으면 대메뉴 대신 메뉴 아이콘을 그대로 둬서 한 번에 이동합니다(대메뉴 사이는 선으로 구분). */}
          {rail ? hqSectionList.map((section, index) => <Fragment key={section.key}>
            {index > 0 && <div className="hx-divider" />}
            <ul className="hx-sub hx-hq-list" aria-label={section.label}>{section.items.map(item => {
              const active = isUniverseItemActive(pathname, item, hq.items);
              const label = cleanLabel(item.label);
              return <li key={item.key}><Link to={item.path} className={`hx-sub-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} aria-label={label} title={item.badge ? `${label} (${item.badge})` : label}>
                <MenuItemIcon icon={item.icon} brandIcons={item.brandIcons} />
                {item.badge && <span className="hx-rail-dot" role="img" aria-label={`확인할 일 ${item.badge}건`} />}
              </Link></li>;
            })}</ul>
          </Fragment>) : hqSectionList.map(renderGroup)}
          {hq.services.length > 0 && (rail ? <div className="hx-divider" /> : <div className="hx-section-label">서비스</div>)}
          {hq.services.map(renderGroup)}
          </> : <>
          {operateGroups.length > 0 && !rail && <div className="hx-section-label">운영</div>}
          {operateGroups.map(renderGroup)}
          {manageGroups.length > 0 && (rail ? <div className="hx-divider" /> : <div className="hx-section-label">관리</div>)}
          {manageGroups.map(renderGroup)}
          {serviceGroups.length > 0 && (rail ? <div className="hx-divider" /> : <div className="hx-section-label">서비스</div>)}
          {serviceGroups.map(renderGroup)}
          </>}
        </nav>

        <SidebarFooter collapsed={rail} />
      </aside>
      {paidNotice !== null && <PaidPlanModal menuLabel={paidNotice.label} title={paidNotice.notice?.title} body={paidNotice.notice?.body} showFeatures={!paidNotice.separate} onClose={() => setPaidNotice(null)} />}
    </Fragment>
  );
}
