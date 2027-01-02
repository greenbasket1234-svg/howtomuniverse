import { useEffect, useMemo, useState } from 'react';
import { usePendingApprovalCount } from '../control/advertiserApprovalsApi';
import { useAuth } from '../context/AuthContext';
import { isAdminOnlyPath, isFullyPaidItem, isMainMenuVisible, universeMenuGroups, type UniverseMenuGroup } from '../data/universeMenu';
import { canManageHr, canOpenDashboard, canSeeSettlement, isFullScopeStaff } from '../utils/staffAccess';
import { hrApi, HR_CHANGED } from '../control/hrApi';
import { advertiserGroupsFromKeys, defaultAdvertiserMenuKeys, readMenuKeys } from '../data/advertiserMenu';
import { useHasPublishedAdPlan, withAdPlansKey } from '../utils/adPlansApi';
import { subscriptionApi, SUBSCRIPTION_REQUESTS_CHANGED } from '../utils/subscriptionApi';
import { loadMenuVisibility } from '../control/controlStore';
import { useAutomationPlan } from '../utils/automationPlan';
import { CLICK_GUARD_PLAN_NOTICE, LEADS_PLAN_NOTICE } from '../features/paidPlan/PaidPlanNotice';
import { adRequestsApi, LEDGER_REQUESTS_CHANGED } from '../control/adRequestsApi';
import { loadHubMe } from '../control/hubApi';
import { useAdTalkUnread } from '../utils/adTalkApi';
import { useChat } from '../features/chat/ChatProvider';

/** 광고주 계정(유료 플랜 확인 대상)에게만 보이는 '내 계정 > 구독·플랜' 메뉴. 구독 상품을 비교하고 신청합니다. */
export const MY_PLAN_GROUP: UniverseMenuGroup = {
  key: 'settings', label: '내 계정', path: '/my-plan', planet: 'mercury',
  items: [
    { key: 'my-plan', label: '구독·플랜', path: '/my-plan', icon: 'settlement' },
    // 2027-01-02: 광고주가 자기 매체 계정을 연결(네이버는 본인 키로 바로, 메타·구글·카카오는 요청 후 직원 승인)
    { key: 'my-media', label: '매체 연결', path: '/my-media', icon: 'link' },
  ],
};

/** 직원(구독 상품 관리 권한): 광고주가 보낸 구독 신청 대기 건수. 계약·구독 메뉴 옆 숫자로 보여줍니다. */
function usePendingSubscriptionRequests(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) { setCount(0); return; }
    let alive = true;
    const load = () => subscriptionApi.listPendingRequests()
      .then(items => { if (alive) setCount(items.length); })
      .catch(() => { if (alive) setCount(0); });
    void load();
    window.addEventListener('focus', load);
    window.addEventListener(SUBSCRIPTION_REQUESTS_CHANGED, load);
    return () => { alive = false; window.removeEventListener('focus', load); window.removeEventListener(SUBSCRIPTION_REQUESTS_CHANGED, load); };
  }, [enabled]);
  return count;
}

const PENDING_REFRESH_MS = 60_000;

/** 회사 직원: 업무 > 업무요청의 처리할(요청됨) 건수. 업무요청 메뉴 옆 숫자로 보여줍니다. */
function usePendingLedgerRequests(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) { setCount(0); return; }
    let alive = true;
    const load = () => adRequestsApi.pendingCount()
      .then(r => { if (alive) setCount(r.pending || 0); })
      .catch(() => { if (alive) setCount(0); });
    void load();
    window.addEventListener('focus', load);
    window.addEventListener(LEDGER_REQUESTS_CHANGED, load);
    // 화면을 열어 둔 채여도 새로 들어온 요청이 숫자에 보이게 1분마다 다시 읽어요(창이 보일 때만).
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, PENDING_REFRESH_MS);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('focus', load); window.removeEventListener(LEDGER_REQUESTS_CHANGED, load); };
  }, [enabled]);
  return count;
}

/** 인사 담당: 처리를 기다리는 지출요청·연차 수 */
function usePendingHr(enabled: boolean) {
  const [count, setCount] = useState({ expenses: 0, leaves: 0 });
  useEffect(() => {
    if (!enabled) { setCount({ expenses: 0, leaves: 0 }); return; }
    let alive = true;
    const load = () => hrApi.pendingCount().then(r => { if (alive) setCount({ expenses: r.expenses || 0, leaves: r.leaves || 0 }); }).catch(() => { if (alive) setCount({ expenses: 0, leaves: 0 }); });
    void load();
    window.addEventListener('focus', load);
    window.addEventListener(HR_CHANGED, load);
    // 화면을 열어 둔 채여도 새로 들어온 요청이 숫자에 보이게 1분마다 다시 읽어요(창이 보일 때만).
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, PENDING_REFRESH_MS);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('focus', load); window.removeEventListener(HR_CHANGED, load); };
  }, [enabled]);
  return count;
}

/**
 * 회사 직원: 설정 > 조직·사업 권한에서 받은 사업 코드 목록. 허브가 준비되지 않았거나 못 읽었으면 null(예전처럼 모두 보임).
 */
function useHubUnitCodes(enabled: boolean): Set<string> | null {
  const [codes, setCodes] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!enabled) { setCodes(null); return; }
    let alive = true;
    loadHubMe().then(r => { if (alive) setCodes(r.ready ? new Set(r.units.map(u => u.code)) : null); }).catch(() => { if (alive) setCodes(null); });
    return () => { alive = false; };
  }, [enabled]);
  return codes;
}
/** 사업 권한이 있어야 보이는 대메뉴(key → 사업 코드). 서버(/api/rentcar, /api/howtoplay)도 같은 기준으로 막아요. */
export const UNIT_MENU_GROUPS: Record<string, string> = { howtocar: 'car', howtoplay: 'play' };

/** 어드민 전용 메뉴 항목 key 목록 — 비어드민 계정에서는 숨깁니다. */
export const ADMIN_ONLY_ITEM_KEYS = new Set(['advertiser-permission']);

/**
 * 사업 권한이 있어야 보이는 메뉴 항목(key → 사업 코드). 대메뉴와 달리 허브를 못 읽으면 숨깁니다(대표는 항상 보임).
 * 그린바스켓 관리자는 처음부터 대표만 들어갈 수 있었으므로, 권한 확인 전에는 보여 주지 않습니다.
 */
export const UNIT_MENU_ITEMS: Record<string, string> = { greenbasket: 'gb', 'greenbasket-admin': 'gb' };
export function canSeeUnitItem(itemKey: string, opts: { isOwner: boolean; isAdvertiser: boolean; hubUnits: Set<string> | null }): boolean {
  const unit = UNIT_MENU_ITEMS[itemKey];
  if (!unit) return true;
  if (opts.isAdvertiser) return false;
  if (opts.isOwner) return true;
  return Boolean(opts.hubUnits?.has(unit));
}

/** 회사 직원(관리자·전체 광고주 담당)이 아니면 staffOnly 탭을 뺍니다. */
export function withoutStaffOnlyTabs<T extends { tabs?: Array<{ staffOnly?: boolean }> }>(item: T, isStaff: boolean): T {
  if (isStaff || !item.tabs?.some(tab => tab.staffOnly)) return item;
  return { ...item, tabs: item.tabs.filter(tab => !tab.staffOnly) };
}

/**
 * 회사 업무 메뉴 안에서 권한이 따로 있는 항목(2026-12-26 '회사 전체'를 합칠 때 예전 기준 그대로 옮김).
 * - 정산(지급액·수수료율·영업수당), 원장·손익: 대표(최고관리자)와 '정산 담당'
 * - 통합 대시보드: 대표, '정산 담당', '통합 대시보드' 권한 직원(예전 '회사 전체' 대메뉴 기준)
 */
export function canSeeCompanyWorkItem(itemKey: string, opts: { canSettle: boolean; canDashboard: boolean }): boolean {
  if (itemKey === 'commission-settlement' || itemKey === 'finance-ledger') return opts.canSettle;
  if (itemKey === 'company-dashboard') return opts.canDashboard;
  return true;
}

/**
 * 지금 로그인한 계정이 볼 수 있는 대메뉴 목록입니다. 사이드바와 상단 메뉴 검색이 같이 씁니다.
 * - 광고주 계정: 관리자와 같은 메뉴에서 관리자가 열어준 메뉴만(없으면 구독 등급별 기본 메뉴)
 * - 내부 계정: universeMenuGroups 중 관리자 전용·메뉴 노출 설정을 반영한 것
 * 유료(자동화) 메뉴·탭은 유료 플랜이 없는 광고주 계정·광고주 한 곳만 보는 팀원 계정에서 locked로 표시합니다.
 */
export function useVisibleMenuGroups(): UniverseMenuGroup[] {
  const { isAdmin, user, hasPermission } = useAuth();
  const staff = isFullScopeStaff(user);
  const plan = useAutomationPlan();
  const paidLocked = plan.gated && !plan.allowed;
  // 광고주 계정의 DB 데이터(메타 잠재고객): 유료 플랜이 없으면 잠그고 '구독해야 쓸 수 있어요' 안내를 띄웁니다.
  const leadsLocked = Boolean(user?.isAdvertiserAccount) && !plan.leadsAllowed;
  // 부정클릭차단: '부정클릭차단' 구독이 없는 광고주 계정·광고주 한 곳 팀원은 잠그고 구독 안내를 띄웁니다.
  const clickGuardLocked = plan.gated && !plan.clickGuardAllowed;
  const canSettle = canSeeSettlement(user);
  const canDashboard = canOpenDashboard(user);
  const hrManager = canManageHr(user);
  const pendingHr = usePendingHr(hrManager);
  const pendingLedgerRequests = usePendingLedgerRequests(Boolean(user && !user.isAdvertiserAccount && (isAdmin || staff)));
  const hubUnits = useHubUnitCodes(Boolean(user && !user.isAdvertiserAccount && !user.isOwner));
  // 사내 채팅: 서버가 켜져 있고 쓸 수 있는 직원에게만 메뉴를 보여주고, 안 읽은 수를 숫자로
  const chat = useChat();
  const chatAllowed = Boolean(chat.me?.enabled && chat.me.allowed);
  const chatTotal = chat.total;
  // 광고 소통방: 상대가 남긴 글 중 아직 안 본 요청 수(광고주 계정·직원 모두)
  const talkUnread = useAdTalkUnread(Boolean(user));
  const pendingRequests = usePendingSubscriptionRequests(Boolean(user && !plan.gated && !user.isAdvertiserAccount && hasPermission('admin.plans.manage')));

  // 관리자 > 메뉴 노출 설정을 실제로 반영합니다. 라우트 자체는 지우지 않고 사이드바
  // 목록에서만 숨기는 방식입니다("노출 정책"이지 "접근 차단"이 아님).
  const [menuRevision, setMenuRevision] = useState(0);
  useEffect(() => {
    const bump = () => setMenuRevision(v => v + 1);
    window.addEventListener('howtom:control-changed', bump);
    return () => window.removeEventListener('howtom:control-changed', bump);
  }, []);
  const menuVisibility = useMemo(() => loadMenuVisibility(), [menuRevision]);

  // 광고주 계정: 관리자가 계약·구독 화면에서 체크한 메뉴(menuKeys)를 우선 쓰고,
  // 한 번도 고르지 않았으면 구독 등급별 기본 메뉴를 보여줍니다.
  const ownAdvertiserId = user?.isAdvertiserAccount && user.advertiserIds?.length === 1 ? user.advertiserIds[0] : null;
  const [customMenuKeys, setCustomMenuKeys] = useState<string[] | null>(null);
  useEffect(() => {
    if (!ownAdvertiserId) { setCustomMenuKeys(null); return; }
    let alive = true;
    const load = () => subscriptionApi.getSubscription(ownAdvertiserId)
      .then(sub => { if (alive) setCustomMenuKeys(readMenuKeys(sub.entitlements)); })
      .catch(() => { if (alive) setCustomMenuKeys(null); });
    void load();
    // 관리자가 메뉴를 바꾼 뒤 광고주가 창으로 돌아오면 다시 확인합니다.
    window.addEventListener('focus', load);
    return () => { alive = false; window.removeEventListener('focus', load); };
  }, [ownAdvertiserId]);

  // 광고주 계정: 확인 기다리는 승인 요청 수를 '승인·공유 자료' 옆 숫자로
  const pendingApprovals = usePendingApprovalCount(ownAdvertiserId || '');
  // 광고주 계정: 공개한 운영 기획안이 있을 때만 보고서에 '운영 기획안'을 보여줍니다
  const hasPublishedPlan = useHasPublishedAdPlan(ownAdvertiserId || '');
  const advertiserGroups = useMemo(
    () => advertiserGroupsFromKeys(withAdPlansKey(customMenuKeys ?? defaultAdvertiserMenuKeys(user?.tier), hasPublishedPlan)),
    [customMenuKeys, user?.tier, hasPublishedPlan],
  );

  return useMemo(() => {
    const groups = user?.isAdvertiserAccount
      ? advertiserGroups
      : universeMenuGroups
        .filter(group => !group.adminOnly || isAdmin)
        .filter(group => !group.staffOnly || isAdmin || staff)
        .filter(group => !hubUnits || !UNIT_MENU_GROUPS[group.key] || hubUnits.has(UNIT_MENU_GROUPS[group.key]))
        .filter(group => canSeeUnitItem(group.key, { isOwner: Boolean(user?.isOwner), isAdvertiser: Boolean(user?.isAdvertiserAccount), hubUnits }))
        // 새 대메뉴 이름으로 저장한 적이 없으면 예전 이름(광고 운영·자동화 등)의 노출 설정을 이어받습니다.
        .filter(group => isMainMenuVisible(menuVisibility, group.label));
    const withPlan = plan.gated ? [...groups.filter(group => group.key !== MY_PLAN_GROUP.key), MY_PLAN_GROUP] : groups;
    return withPlan.map(group => ({
      ...group,
      items: group.items
        .filter(item => !item.advertiserOnly || Boolean(user?.isAdvertiserAccount))
        .filter(item => isAdmin || !ADMIN_ONLY_ITEM_KEYS.has(item.key))
        .filter(item => canSeeUnitItem(item.key, { isOwner: Boolean(user?.isOwner), isAdvertiser: Boolean(user?.isAdvertiserAccount), hubUnits }))
        .filter(item => item.key !== 'work-chat' || chatAllowed)
        // 회사 업무 > 정산·원장·손익은 대표와 정산 담당만, 통합 대시보드는 대표·정산 담당·'통합 대시보드' 권한 직원만. 서버도 같은 기준으로 막아요.
        .filter(item => canSeeCompanyWorkItem(item.key, { canSettle, canDashboard }))
        // 직원에게는 /admin 화면(시스템·권한 묶음·구독 상품 등)을 메뉴와 탭에서 뺍니다.
        .filter(item => isAdmin || user?.isAdvertiserAccount || !isAdminOnlyPath(item.path))
        .map(item => (isAdmin || user?.isAdvertiserAccount || !item.tabs ? item : { ...item, tabs: item.tabs.filter(tab => !isAdminOnlyPath(tab.path)) }))
        // 보고서 > 보고 체크처럼 회사 직원 전용 탭은 광고주 계정·광고주 한 곳만 보는 팀원에게 숨깁니다(예전 회사 업무 메뉴와 같은 기준).
        .map(item => withoutStaffOnlyTabs(item, isAdmin || staff))
        .map(item => (paidLocked && isFullyPaidItem(item) ? { ...item, locked: true } : item))
        // 메뉴 안 일부 탭만 유료면(AI 추천의 조치·규칙 등) 그 탭에 자물쇠를 붙입니다. 화면은 안내로 바뀝니다.
        .map(item => (paidLocked && !item.locked && item.tabs?.some(tab => tab.paid) ? { ...item, tabs: item.tabs.map(tab => (tab.paid ? { ...tab, locked: true } : tab)) } : item))
        .map(item => (item.key === 'db-data' && leadsLocked ? { ...item, locked: true, lockNotice: LEADS_PLAN_NOTICE } : item))
        .map(item => (item.key === 'click-guard' && clickGuardLocked ? { ...item, locked: true, lockNotice: CLICK_GUARD_PLAN_NOTICE } : item))
        .map(item => (item.key === 'advertiser-subscription' && pendingRequests > 0 ? { ...item, badge: String(pendingRequests) } : item))
        .map(item => (item.key === 'my-approvals' && (pendingApprovals ?? 0) > 0 ? { ...item, badge: String(pendingApprovals) } : item))
        .map(item => (item.key === 'operations-calendar' && talkUnread > 0 ? { ...item, badge: talkUnread > 99 ? '99+' : String(talkUnread) } : item))
        .map(item => (item.key === 'work-requests' && pendingLedgerRequests > 0 ? { ...item, badge: String(pendingLedgerRequests) } : item))
        .map(item => (item.key === 'work-chat' && chatTotal > 0 ? { ...item, badge: chatTotal > 99 ? '99+' : String(chatTotal) } : item))
        // 근태관리 > 사무실 IP는 인사 담당만, 처리 기다리는 지출요청·연차 수는 인사 담당에게 숫자로
        .map(item => (item.key === 'attendance' && !hrManager && item.tabs ? { ...item, tabs: item.tabs.filter(tab => tab.key !== 'attendance-settings') } : item))
        .map(item => (item.key === 'expense-requests' && pendingHr.expenses > 0 ? { ...item, badge: String(pendingHr.expenses) } : item))
        .map(item => (item.key === 'attendance' && pendingHr.leaves > 0 ? { ...item, badge: String(pendingHr.leaves) } : item)),
    }));
  }, [isAdmin, staff, canSettle, canDashboard, hrManager, pendingHr, menuVisibility, user?.isAdvertiserAccount, advertiserGroups, paidLocked, leadsLocked, clickGuardLocked, plan.gated, pendingRequests, pendingLedgerRequests, pendingApprovals, talkUnread, hubUnits, chatAllowed, chatTotal]);
}
