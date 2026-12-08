import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, FileText, LayoutDashboard, LineChart, Zap } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { HowtomBrandMark } from '../layouts/Sidebar';

/** "도입 문의하기" 버튼이 여는 메일 주소입니다. 빌드 시 VITE_INQUIRY_EMAIL로 바꿀 수 있습니다. */
const INQUIRY_EMAIL = (import.meta.env?.VITE_INQUIRY_EMAIL || 'p.team@howtom.co.kr').trim();

const FEATURES = [
  { icon: LayoutDashboard, title: '매체 통합 대시보드', body: '광고비, 전환, CPA, ROAS를 매체별로 나눠 매일 자동으로 집계합니다.' },
  { icon: FileText, title: '자동 보고서', body: '일간·월간 보고서와 다음달 제안서를 PDF로 바로 받아볼 수 있습니다.' },
  { icon: LineChart, title: 'AI 성과 분석', body: '잘되는 점, 점검이 필요한 점, 추천 조치를 매일 정리해 드립니다.' },
  { icon: Zap, title: '운영 자동화', body: '예약 작업과 알림으로 반복되는 확인 업무를 줄여 줍니다.' },
];

const MEDIA = ['Meta', '네이버', 'Google', '카카오', '당근', 'TikTok'];

export function LoginPage({ onSwitchToSignup, onSwitchToForgotPassword }: { onSwitchToSignup?: () => void; onSwitchToForgotPassword?: () => void }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      // AuthContext.login()은 이메일/아이디 형식을 가리지 않고 그대로 인증 백엔드로 전달합니다.
      await login(id, pw);
      navigate('/home', { replace: true });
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
    <div className="hx-login">
      <section className="hx-login-intro" aria-label="HOWTOM 유니버스 소개">
        <HowtomBrandMark />
        <div className="hx-login-hero">
          <span className="hx-login-eyebrow">광고주 전용 성과 관리 플랫폼</span>
          <h1>흩어진 광고 성과를<br />한 화면에서 확인하세요</h1>
          <p>메타, 네이버, 구글, 카카오 광고 데이터를 매일 자동으로 모아 대시보드와 보고서, AI 분석까지 한 번에 보여드립니다.</p>
        </div>
        <ul className="hx-login-features">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li key={title}>
              <span className="hx-login-feature-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.8} /></span>
              <strong>{title}</strong>
              <span>{body}</span>
            </li>
          ))}
        </ul>
        <div className="hx-login-media">
          <span>연동 매체</span>
          <div>{MEDIA.map(name => <span key={name}>{name}</span>)}</div>
        </div>
      </section>

      <main className="hx-login-main">
        <form className="hx-login-form" onSubmit={submit}>
          <div className="hx-login-head">
            <h2>로그인</h2>
            <p>발급받은 계정으로 로그인하세요.</p>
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

          {error && (
            <div className="hx-login-error" role="alert">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="hx-login-submit" disabled={loading}>
            {loading ? '로그인 중...' : '로그인'}
          </button>

          <div className="hx-login-divider"><span>계정이 없으신가요?</span></div>
          {inquiryHref
            ? <a className="hx-login-secondary" href={inquiryHref}>도입 문의하기</a>
            : <button type="button" className="hx-login-secondary" onClick={onSwitchToSignup}>도입 문의하기</button>}

          <p className="hx-login-foot">© HOWTOM</p>
        </form>
      </main>
    </div>
  );
}
