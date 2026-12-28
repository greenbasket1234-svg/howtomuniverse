import { FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Clock, Eye, EyeOff } from 'lucide-react';
import { toastSaved, showToast } from '../utils/saveToast';
import { useAuth } from '../context/AuthContext';
import { AuthLayout } from './AuthLayout';
import { API_BASE } from '../config/runtime';
import { KakaoSymbol } from '../components/KakaoSymbol';
import { clearKakaoLoginResult, kakaoLoginMessage, readKakaoLoginResult } from '../utils/kakaoLogin';
import { GoogleSymbol } from '../components/GoogleSymbol';
import { clearGoogleLoginResult, googleLoginMessage, readGoogleLoginResult } from '../utils/googleLogin';
import { IDLE_LOGOUT_REASON, LOGOUT_REASON_KEY } from '../utils/sessionIdle';
import { rememberSsoReturn, takeSsoReturn } from '../control/hubApi';

/** "도입 문의하기" 버튼이 여는 메일 주소입니다. 빌드 시 VITE_INQUIRY_EMAIL로 바꿀 수 있습니다. */
const INQUIRY_EMAIL = (import.meta.env?.VITE_INQUIRY_EMAIL || 'p.team@howtom.co.kr').trim();

export function LoginPage({ onSwitchToSignup, onSwitchToForgotPassword }: { onSwitchToSignup?: () => void; onSwitchToForgotPassword?: () => void }) {
  const { login, finishKakaoLogin, connectKakaoLogin, finishGoogleLogin, connectGoogleLogin } = useAuth();
  const navigate = useNavigate();
  // 알림 링크처럼 특정 화면 주소로 들어왔다가 로그인하면 그 화면으로 돌아가요.
  const [returnTo] = useState(() => {
    if (typeof window === 'undefined') return '/home';
    const { pathname, search } = window.location;
    // 카카오·Google 로그인에서 돌아왔으면, 다른 서비스(콘텐츠제작소 등)로 가던 중이었는지 확인해 그리로 돌아가요.
    if (/(kakao|google)_login=/.test(search)) return takeSsoReturn() || '/home';
    if (pathname === '/' || pathname === '/login' || pathname.startsWith('/invite')) return '/home';
    return pathname + search;
  });
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // 미사용 자동 로그아웃으로 이 화면에 왔으면 안내를 띄웁니다(로그인에 성공하면 지워집니다).
  const [idleNotice] = useState(() => { try { return localStorage.getItem(LOGOUT_REASON_KEY) === IDLE_LOGOUT_REASON; } catch { return false; } });

  const [kakaoEnabled, setKakaoEnabled] = useState(false);
  const [kakaoBusy, setKakaoBusy] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  // 아직 연결 안 된 카카오·Google 계정으로 들어왔으면, 이 화면에서 아이디·비밀번호를 한 번 확인하고 바로 연결합니다.
  const [connecting, setConnecting] = useState<'kakao' | 'google' | null>(null);
  const kakaoHandled = useRef(false);
  const googleHandled = useRef(false);

  // 서버에 카카오 앱 키·Google 로그인 키가 있을 때만 버튼을 보여줍니다.
  useEffect(() => {
    fetch(`${API_BASE}/auth/kakao/config`).then(r => r.json()).then((d: { enabled?: boolean }) => setKakaoEnabled(Boolean(d.enabled))).catch(() => {});
    fetch(`${API_BASE}/auth/google/config`).then(r => r.json()).then((d: { enabled?: boolean }) => setGoogleEnabled(Boolean(d.enabled))).catch(() => {});
  }, []);

  // 카카오에서 돌아왔으면(?kakao_login=...) 로그인을 마치거나 안 된 이유를 보여줍니다.
  useEffect(() => {
    const result = readKakaoLoginResult(window.location.search);
    if (!result || kakaoHandled.current) return;
    kakaoHandled.current = true;
    clearKakaoLoginResult();
    if (result === 'not_linked') { setConnecting('kakao'); return; }
    if (result !== 'ok') { setError(kakaoLoginMessage(result)); return; }
    setKakaoBusy(true);
    finishKakaoLogin()
      .then(() => navigate(returnTo, { replace: true }))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : kakaoLoginMessage('failed')))
      .finally(() => setKakaoBusy(false));
  }, [finishKakaoLogin, navigate, returnTo]);

  useEffect(() => {
    const result = readGoogleLoginResult(window.location.search);
    if (!result || googleHandled.current) return;
    googleHandled.current = true;
    clearGoogleLoginResult();
    if (result === 'not_linked') { setConnecting('google'); return; }
    if (result !== 'ok') { setError(googleLoginMessage(result)); return; }
    setGoogleBusy(true);
    finishGoogleLogin()
      .then(() => navigate(returnTo, { replace: true }))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : googleLoginMessage('failed')))
      .finally(() => setGoogleBusy(false));
  }, [finishGoogleLogin, navigate, returnTo]);

  const startGoogle = async () => {
    setGoogleBusy(true);
    setError('');
    rememberSsoReturn(returnTo);
    try {
      const res = await fetch(`${API_BASE}/auth/google/start`, { method: 'POST' });
      const data = await res.json().catch(() => ({})) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? googleLoginMessage('failed'));
      window.location.assign(data.url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : googleLoginMessage('failed'));
      setGoogleBusy(false);
    }
  };

  const startKakao = async () => {
    setKakaoBusy(true);
    setError('');
    rememberSsoReturn(returnTo);
    try {
      const res = await fetch(`${API_BASE}/auth/kakao/start`, { method: 'POST' });
      const data = await res.json().catch(() => ({})) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? kakaoLoginMessage('failed'));
      window.location.assign(data.url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : kakaoLoginMessage('failed'));
      setKakaoBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      // AuthContext.login()은 이메일/아이디 형식을 가리지 않고 그대로 인증 백엔드로 전달합니다.
      if (!connecting) {
        await login(id, pw);
        navigate(returnTo, { replace: true });
        return;
      }
      if (connecting === 'google') {
        const google = await connectGoogleLogin(id, pw);
        navigate(returnTo, { replace: true });
        if (google === 'linked') toastSaved('회사 Google 계정을 연결했어요. 다음부터 Google 로그인만 누르면 돼요.');
        else showToast(google === 'already_linked' || google === 'staff_only' ? googleLoginMessage(google) : '로그인은 됐지만 Google 계정은 연결하지 못했어요. 다음에 다시 시도해 주세요.', 'error', 6000);
        return;
      }
      const kakao = await connectKakaoLogin(id, pw);
      navigate(returnTo, { replace: true });
      if (kakao === 'linked') toastSaved('카카오계정을 연결했어요. 다음부터 카카오 로그인만 누르면 돼요.');
      else showToast(kakao === 'already_linked' ? kakaoLoginMessage(kakao) : '로그인은 됐지만 카카오계정은 연결하지 못했어요. 다음에 다시 시도해 주세요.', 'error', 6000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '로그인 실패');
    } finally {
      setLoading(false);
    }
  };

  const inquiryHref = INQUIRY_EMAIL
    ? `mailto:${INQUIRY_EMAIL}?subject=${encodeURIComponent('[HOWTOM 유니버스] 도입 문의')}`
    : '';

  return (
    <AuthLayout>
        <form className="hx-login-form" onSubmit={submit}>
          <div className="hx-login-head">
            <h2>{connecting === 'google' ? '회사 Google 계정 연결' : connecting ? '카카오계정 연결' : '로그인'}</h2>
            <p>{connecting ? '처음 한 번만 유니버스 아이디와 비밀번호를 확인할게요. 다음부터는 ' + (connecting === 'google' ? 'Google' : '카카오') + ' 로그인만 누르면 돼요.' : '발급받은 계정으로 로그인하세요.'}</p>
          </div>

          <label className="hx-login-field">
            <span>아이디</span>
            <input
              type="text" required autoFocus autoComplete="username"
              value={id} onChange={e => setId(e.target.value)}
              placeholder="이메일 또는 아이디"
            />
          </label>

          <label className="hx-login-field">
            <span>비밀번호</span>
            <span className="hx-login-password">
              <input
                type={showPw ? 'text' : 'password'} required autoComplete="current-password"
                value={pw} onChange={e => setPw(e.target.value)}
                placeholder="비밀번호"
              />
              <button
                type="button"
                onClick={() => setShowPw(v => !v)}
                aria-label={showPw ? '비밀번호 숨기기' : '비밀번호 표시'}
              >
                {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>

          <div className="hx-login-forgot">
            <button type="button" onClick={onSwitchToForgotPassword}>비밀번호를 잊으셨나요?</button>
          </div>

          {idleNotice && !error && !connecting && (
            <div className="hx-login-error" role="status" style={{ background: 'rgba(59,130,246,.14)', borderColor: 'rgba(147,197,253,.35)', color: '#BFDBFE' }}>
              <Clock size={15} aria-hidden="true" />
              <span>한동안 사용하지 않아 자동으로 로그아웃되었습니다. 다시 로그인해 주세요.</span>
            </div>
          )}

          {error && (
            <div className="hx-login-error" role="alert">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="hx-login-submit" disabled={loading}>
            {loading ? '로그인 중...' : connecting ? `로그인하고 ${connecting === 'google' ? 'Google' : '카카오'} 연결` : '로그인'}
          </button>
          {connecting && <button type="button" className="hx-login-secondary" onClick={() => { setConnecting(null); setError(''); }} disabled={loading}>연결하지 않고 돌아가기</button>}
          {googleEnabled && !connecting && (
            <button type="button" className="hx-login-google" onClick={startGoogle} disabled={loading || googleBusy}>
              <GoogleSymbol /> {googleBusy ? 'Google 로그인 중...' : 'Google 로그인 (직원)'}
            </button>
          )}
          {kakaoEnabled && !connecting && (
            <button type="button" className="hx-login-kakao" onClick={startKakao} disabled={loading || kakaoBusy}>
              <KakaoSymbol /> {kakaoBusy ? '카카오 로그인 중...' : '카카오 로그인'}
            </button>
          )}

          <div className="hx-login-divider"><span>계정이 없으신가요?</span></div>
          {inquiryHref
            ? <a className="hx-login-secondary" href={inquiryHref}>도입 문의하기</a>
            : <button type="button" className="hx-login-secondary" onClick={onSwitchToSignup}>도입 문의하기</button>}

          <p className="hx-login-switch">또는 <button type="button" onClick={onSwitchToSignup}>회원가입 신청</button></p>

          <p className="hx-login-foot">© HOWTOM</p>
        </form>
    </AuthLayout>
  );
}
