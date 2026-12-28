import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { API_BASE } from '../config/runtime';
import {
  LOGOUT_REASON_KEY, clearSessionActivity, isSameUserToken, readLastActivity, recordActivity,
  setLogoutReason, storeIdleSeconds, storedSessionIdleExpired,
} from '../utils/sessionIdle';

export type UserRole = 'admin' | 'advertiser' | 'member';

export type AuthUser = {
  id: number | string;
  email: string;
  name: string;
  nickname?: string;
  role: UserRole;
  advertiser_id: number | null;
  advertiser_name?: string;
  // 실제 팀원 계정(권한 분리 1단계)에서만 채워집니다. 최초 관리자(owner) 계정은
  // isOwner=true로 항상 모든 권한을 가진 것으로 취급합니다.
  isOwner?: boolean;
  permissionKeys?: string[];
  advertiserIds?: string[] | null;
  // 광고주 본인 계정(내부 직원이 아님)인지 여부. true면 프론트에서 메뉴를 대폭
  // 단순화해서 보여줍니다. tier는 이 광고주의 현재 구독 등급입니다(0=미설정,
  // 1=VIEW, 2=INSIGHT, 3=CONTENT PRO).
  isAdvertiserAccount?: boolean;
  tier?: number | null;
  tierLabel?: string | null;
  /** 하우투카 상담 업체 계정이면 업체 번호. 유니버스 메뉴 대신 업체용 상담 화면만 봅니다. */
  rentcarPartnerId?: string | null;
};

type AuthState = {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
};

type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<void>;
  /** 카카오에서 돌아온 직후, 서버가 남긴 1분짜리 쿠키로 로그인을 마칩니다. */
  finishKakaoLogin: () => Promise<void>;
  /** 아이디·비밀번호로 로그인하면서 방금 확인한 카카오계정도 연결합니다. 연결 결과 코드('linked' 등)를 돌려줍니다. */
  connectKakaoLogin: (email: string, password: string) => Promise<string>;
  /** 회사 Google 로그인도 카카오와 같은 순서로 마치거나(finish), 처음 한 번 비밀번호를 확인하고 연결합니다(connect). */
  finishGoogleLogin: () => Promise<void>;
  connectGoogleLogin: (email: string, password: string) => Promise<string>;
  /** reason='idle'이면 로그인 화면에 "사용하지 않아 로그아웃되었습니다" 안내를 띄웁니다. */
  logout: (reason?: unknown) => void;
  /** 사용 중일 때 서버에서 토큰을 새로 받아 로그인을 연장합니다(미사용 자동 로그아웃용). */
  refreshSession: () => Promise<void>;
  isAdmin: boolean;
  /** 세부 기능 단위 권한 확인이 필요할 때 씁니다. owner 계정은 항상 true입니다. */
  hasPermission: (key: string) => boolean;
  /** 서버에서 최신 사용자 정보(구독 등급 포함)를 다시 받아옵니다. 광고주 계정은
   * 관리자가 구독 등급을 바꾸면 재로그인 없이 반영되어야 하는데, 로그인 시점에
   * 받은 값이 화면엔 그대로 남아있을 수 있어 화면 이동 시 이걸로 다시 확인합니다. */
  refreshUser: () => Promise<void>;
  /** 비밀번호를 바꾼 뒤 서버가 새로 내려준 토큰으로 지금 로그인을 이어 갑니다. */
  replaceToken: (token: string) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const TOKEN_KEY = 'acc_token';
const USER_KEY  = 'acc_user';

function storedToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function storedUser(): AuthUser | null {
  try { const r = localStorage.getItem(USER_KEY); return r ? (JSON.parse(r) as AuthUser) : null; }
  catch { return null; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: storedUser(),
    token: storedToken(),
    loading: !!storedToken(), // 토큰 있으면 검증 중
  });

  // 앱 시작 시 토큰 유효성을 항상 서버에서 검증합니다 (로컬·운영 동일).
  useEffect(() => {
    const token = storedToken();
    if (!token) { setState(s => ({ ...s, loading: false })); return; }

    // 브라우저를 닫아 둔 사이에 미사용 시간이 지났으면 서버에 묻기 전에 바로 로그아웃합니다.
    if (storedSessionIdleExpired()) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      clearSessionActivity();
      setLogoutReason('idle');
      setState({ user: null, token: null, loading: false });
      return;
    }

    fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async r => {
        if (!r.ok) throw new Error(`인증 확인 실패 (${r.status})`);
        const data = await r.json().catch(() => null) as { user?: AuthUser; session?: { idleTimeoutSeconds?: number } } | AuthUser | null;
        const verifiedUser = data && 'user' in data ? data.user : data;
        if (!verifiedUser || typeof verifiedUser !== 'object' || !('role' in verifiedUser)) {
          throw new Error('인증 서버 응답에 사용자 정보가 없습니다.');
        }
        if (data && 'session' in data) storeIdleSeconds(data.session?.idleTimeoutSeconds);
        if (readLastActivity() === null) recordActivity();
        localStorage.setItem(USER_KEY, JSON.stringify(verifiedUser));
        setState({ user: verifiedUser as AuthUser, token, loading: false });
      })
      .catch(() => {
        // 운영 모드에서는 서버 검증에 실패한 토큰을 신뢰하지 않습니다.
        // 네트워크가 끊겼다고 해서 로컬에 남은 관리자 토큰으로 계속 통과하면 보안 경계가 무너질 수 있습니다.
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        setState({ user: null, token: null, loading: false });
      });
  }, []);

  // 같은 브라우저의 다른 탭에서 로그아웃하거나 다른 계정으로 로그인하면 저장된 토큰이 바뀝니다.
  // 이 탭은 이전 계정으로 불러온 화면(캠페인 목록 등)을 그대로 둔 채 새 계정 토큰으로 요청하게 되어
  // "이 광고주에 접근할 권한이 없습니다"가 간헐적으로 뜹니다. 토큰이 바뀌면 이 탭도 새로 불러옵니다.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== TOKEN_KEY) return;
      const next = e.key === null ? storedToken() : e.newValue;
      if (next === state.token) return;
      // 다른 탭이 같은 로그인을 연장(토큰 재발급)한 경우엔 새로고침 없이 토큰만 바꿉니다.
      if (next && isSameUserToken(state.token, next)) { setState(s => ({ ...s, token: next })); return; }
      window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [state.token]);

  const requestLogin = useCallback(async (path: string, body: Record<string, string>) => {
    setState(s => ({ ...s, loading: true }));
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({ error: `인증 서버 응답 오류 (${res.status})` })) as { token?: string; user?: AuthUser; error?: string; kakao?: string; google?: string; session?: { idleTimeoutSeconds?: number } };
      if (!res.ok) throw new Error(data.error ?? '로그인 실패');
      if (!data.token || !data.user) throw new Error('인증 서버가 토큰 또는 사용자 정보를 반환하지 않았습니다.');
      storeIdleSeconds(data.session?.idleTimeoutSeconds);
      recordActivity();
      try { localStorage.removeItem(LOGOUT_REASON_KEY); } catch { /* ignore */ }
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      setState({ user: data.user, token: data.token, loading: false });
      return data.kakao ?? data.google ?? '';
    } catch (e) {
      setState(s => ({ ...s, loading: false }));
      throw e;
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => { await requestLogin('/auth/login', { email, password }); }, [requestLogin]);
  const finishKakaoLogin = useCallback(async () => { await requestLogin('/auth/kakao/finish', {}); }, [requestLogin]);
  const connectKakaoLogin = useCallback((email: string, password: string) => requestLogin('/auth/kakao/connect', { email, password }), [requestLogin]);

  const finishGoogleLogin = useCallback(async () => { await requestLogin('/auth/google/finish', {}); }, [requestLogin]);
  const connectGoogleLogin = useCallback((email: string, password: string) => requestLogin('/auth/google/connect', { email, password }), [requestLogin]);

  const logout = useCallback((reason?: unknown) => {
    // 버튼의 onClick={logout}처럼 이벤트가 들어올 수 있어 문자열일 때만 사유로 씁니다.
    if (reason === 'idle') setLogoutReason('idle');
    // 직접 누른 로그아웃이면 서버에도 알려, 이 로그인으로 들어간 콘텐츠제작소·그린바스켓 관리자도 끊습니다.
    // 자동 로그아웃(idle)은 다른 서비스를 쓰는 중일 수 있어 알리지 않습니다. 실패해도 화면 로그아웃은 그대로 합니다.
    const current = localStorage.getItem(TOKEN_KEY);
    if (reason !== 'idle' && current) {
      fetch(`${API_BASE}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${current}` }, keepalive: true }).catch(() => {});
    }
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    clearSessionActivity();
    setState({ user: null, token: null, loading: false });
  }, []);

  const refreshSession = useCallback(async () => {
    const token = storedToken();
    if (!token) return;
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    } catch { return; } // 네트워크 오류는 다음 조작 때 다시 시도합니다.
    if (res.status === 401) {
      // 그 사이 다른 탭이 이미 연장했다면 그 토큰을 그대로 씁니다.
      if (storedToken() !== token) return;
      logout();
      return;
    }
    if (!res.ok) return;
    const data = await res.json().catch(() => null) as { token?: string; session?: { idleTimeoutSeconds?: number } } | null;
    if (!data?.token) return;
    if (storedToken() !== token) return; // 로그아웃했거나 다른 탭이 먼저 바꿨으면 덮어쓰지 않습니다.
    storeIdleSeconds(data.session?.idleTimeoutSeconds);
    localStorage.setItem(TOKEN_KEY, data.token);
    setState(s => ({ ...s, token: data.token as string }));
  }, [logout]);

  const refreshUser = useCallback(async () => {
    const token = storedToken();
    if (!token) return;
    try {
      const r = await fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return; // 조용히 무시 - 이건 배경 새로고침이라 실패해도 기존 화면을 그대로 둡니다.
      const data = await r.json().catch(() => null) as { user?: AuthUser } | AuthUser | null;
      const verifiedUser = data && 'user' in data ? data.user : data;
      if (!verifiedUser || typeof verifiedUser !== 'object' || !('role' in verifiedUser)) return;
      localStorage.setItem(USER_KEY, JSON.stringify(verifiedUser));
      setState(s => ({ ...s, user: verifiedUser as AuthUser }));
    } catch { /* 네트워크 오류는 조용히 무시 */ }
  }, []);

  const replaceToken = useCallback((token: string) => {
    if (!token) return;
    localStorage.setItem(TOKEN_KEY, token);
    recordActivity();
    setState(s => ({ ...s, token }));
  }, []);

  const hasPermission = useCallback((key: string) => Boolean(state.user?.isOwner || state.user?.permissionKeys?.includes(key)), [state.user]);

  return (
    <AuthContext.Provider value={{ ...state, login, finishKakaoLogin, connectKakaoLogin, finishGoogleLogin, connectGoogleLogin, logout, refreshSession, hasPermission, refreshUser, replaceToken, isAdmin: Boolean(state.user?.isOwner || state.user?.permissionKeys?.includes('admin.system.manage')) }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth는 AuthProvider 안에서 사용해야 합니다.');
  return ctx;
}
