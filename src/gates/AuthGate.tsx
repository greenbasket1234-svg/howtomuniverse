import { ReactNode, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage';
import { IdleLogoutWatcher } from '../components/IdleLogoutWatcher';

type AuthScreen = 'login' | 'signup' | 'forgot-password';

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, token } = useAuth();
  const [screen, setScreen] = useState<AuthScreen>('login');

  // 저장된 토큰을 확인하는 첫 로딩 때만 전체 화면 로딩을 보여줍니다. 로그인 버튼을 누른 동안에도
  // 이 화면으로 바뀌면 로그인 화면이 사라졌다 다시 생기면서 실패 메시지가 지워집니다.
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

  return <>{children}<IdleLogoutWatcher /></>;
}
