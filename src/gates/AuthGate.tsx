import { ReactNode, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage';
import { InviteAcceptPage } from '../pages/InviteAcceptPage';
import { inviteTokenFromLocation } from '../control/teamApi';
import { RentcarPartnerPortal } from '../pages/RentcarPartnerPortal';
import { IdleLogoutWatcher } from '../components/IdleLogoutWatcher';

type AuthScreen = 'login' | 'signup' | 'forgot-password';

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, token } = useAuth();
  const [screen, setScreen] = useState<AuthScreen>(
    // 공유 기획안의 '내 계정 신청하기'(/?signup=1)로 오면 가입 신청 화면부터 엽니다.
    () => (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('signup') === '1' ? 'signup' : 'login'));
  // 팀원 초대 링크(/invite#t=...)로 들어왔으면 로그인 여부와 상관없이 초대 수락 화면을 먼저 보여줍니다.
  const [invite] = useState(() => typeof window !== 'undefined' && /^\/invite\/?$/.test(window.location.pathname)
    ? { token: inviteTokenFromLocation(window.location) } : null);
  const [inviteDone, setInviteDone] = useState(false);

  // 저장된 토큰을 확인하는 첫 로딩 때만 전체 화면 로딩을 보여줍니다. 로그인 버튼을 누른 동안에도
  // 이 화면으로 바뀌면 로그인 화면이 사라졌다 다시 생기면서 실패 메시지가 지워집니다.
  if (invite && !inviteDone) {
    return <InviteAcceptPage token={invite.token} onDone={() => setInviteDone(true)} />;
  }

  if (loading && token) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', flexDirection: 'column', gap: 16,
      }}>
        <div style={{
          width: 36, height: 36,
          border: '3px solid #e5e7eb', borderTop: '3px solid #2563eb',
          borderRadius: '50%', animation: 'spin 0.8s linear infinite',
        }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        <span style={{ fontSize: 13, color: '#9ca3af' }}>로딩 중...</span>
      </div>
    );
  }

  if (!user) {
    if (screen === 'signup') return <SignupPage onSwitchToLogin={() => setScreen('login')} />;
    if (screen === 'forgot-password') return <ForgotPasswordPage onSwitchToLogin={() => setScreen('login')} />;
    return <LoginPage onSwitchToSignup={() => setScreen('signup')} onSwitchToForgotPassword={() => setScreen('forgot-password')} />;
  }

  // 하우투카 상담 업체 계정은 유니버스 화면 대신 자기 상담만 봅니다(서버도 다른 API를 막습니다).
  if (user.rentcarPartnerId) return <><RentcarPartnerPortal /><IdleLogoutWatcher /></>;

  return <>{children}<IdleLogoutWatcher /></>;
}
