import { useEffect, useState } from 'react';
import { apiFetch } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';

/** 서버(GET /api/me/automation-plan)가 알려주는 내 계정의 유료(자동화) 플랜 상태 */
export type AutomationPlanStatus = {
  /** 유료 플랜 확인 대상 계정인지(광고주 포털 계정, 광고주 한 곳만 보는 팀원 계정) */
  gated: boolean;
  /** 자동화 메뉴를 쓸 수 있는지(확인 대상이 아니면 항상 true) */
  allowed: boolean;
  /** 광고주 계정이 DB 데이터(메타 잠재고객)를 쓸 수 있는지. 유료 플랜이거나 직원이 직접 열어준 경우 true */
  leadsAllowed: boolean;
  /** 부정클릭차단을 쓸 수 있는지('부정클릭차단' 구독이 있거나 확인 대상이 아닌 계정) */
  clickGuardAllowed: boolean;
};

/** 대표·관리자처럼 확인 대상이 아닌 계정, 또는 아직 모를 때 쓰는 값(잠그지 않음) */
const OPEN: AutomationPlanStatus = { gated: false, allowed: true, leadsAllowed: true, clickGuardAllowed: true };
const CACHE_MS = 60_000;

let cache: { userKey: string; at: number; value: AutomationPlanStatus } | null = null;
let inflight: { userKey: string; promise: Promise<AutomationPlanStatus> } | null = null;

function load(userKey: string, force = false): Promise<AutomationPlanStatus> {
  if (!force && cache && cache.userKey === userKey && Date.now() - cache.at < CACHE_MS) return Promise.resolve(cache.value);
  if (inflight && inflight.userKey === userKey) return inflight.promise;
  const promise = apiFetch<{ gated?: boolean; allowed?: boolean; leadsAllowed?: boolean; clickGuardAllowed?: boolean }>('/me/automation-plan')
    .then(r => {
      const value = { gated: Boolean(r.gated), allowed: r.allowed !== false, leadsAllowed: r.leadsAllowed !== false, clickGuardAllowed: r.clickGuardAllowed !== false };
      cache = { userKey, at: Date.now(), value };
      return value;
    })
    .finally(() => { if (inflight?.promise === promise) inflight = null; });
  inflight = { userKey, promise };
  return promise;
}

/** 시험용: 저장해 둔 상태를 지웁니다. */
export function resetAutomationPlanCache() { cache = null; inflight = null; }

/**
 * 내 계정이 유료(자동화) 메뉴를 쓸 수 있는지. 좌측 메뉴 잠금과 화면 진입 안내가 함께 씁니다.
 * 관리자가 구독을 바꿀 수 있어 창으로 돌아올 때 다시 확인합니다.
 */
export function useAutomationPlan(): AutomationPlanStatus & { loading: boolean } {
  const { user } = useAuth();
  // 대표 계정은 서버도 확인하지 않으므로 묻지 않습니다.
  const userKey = user && !user.isOwner ? `${user.id ?? user.email ?? ''}` : '';
  const [state, setState] = useState<{ key: string; value: AutomationPlanStatus } | null>(() =>
    cache && cache.userKey === userKey ? { key: userKey, value: cache.value } : null);

  useEffect(() => {
    if (!userKey) return;
    let alive = true;
    const run = (force = false) => load(userKey, force)
      .then(value => { if (alive) setState({ key: userKey, value }); })
      .catch(() => { /* 확인 실패 시 메뉴는 잠그지 않습니다. 화면 API는 서버가 402로 막습니다. */ });
    void run();
    const onFocus = () => { void run(true); };
    window.addEventListener('focus', onFocus);
    return () => { alive = false; window.removeEventListener('focus', onFocus); };
  }, [userKey]);

  if (!userKey) return { ...OPEN, loading: false };
  if (!state || state.key !== userKey) return { ...OPEN, loading: true };
  return { ...state.value, loading: false };
}
