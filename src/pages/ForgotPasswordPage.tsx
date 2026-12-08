import { FormEvent, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { publicAuthApi } from '../control/teamApi';
import { AuthLayout } from './AuthLayout';

export function ForgotPasswordPage({ onSwitchToLogin }: { onSwitchToLogin: () => void }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await publicAuthApi.requestPasswordReset(email);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '요청에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      {done ? (
        <div className="hx-login-form">
          <div className="hx-login-head">
            <h2>요청 접수 완료</h2>
          </div>
          <div className="hx-login-success" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>요청이 접수되었습니다. 관리자가 확인 후 새 비밀번호를 직접 전달해 드립니다.</span>
          </div>
          <button type="button" className="hx-login-submit" onClick={onSwitchToLogin}>로그인 화면으로</button>
        </div>
      ) : (
        <form className="hx-login-form" onSubmit={submit}>
          <div className="hx-login-head">
            <h2>비밀번호 찾기</h2>
            <p>가입한 이메일을 입력하시면 관리자가 확인 후 새 비밀번호를 직접 전달해 드립니다.</p>
          </div>

          <label className="hx-login-field">
            <span>이메일</span>
            <input type="email" required autoFocus autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="가입한 이메일" />
          </label>

          {error && <div className="hx-login-error" role="alert"><AlertTriangle size={15} aria-hidden="true" /><span>{error}</span></div>}

          <button type="submit" className="hx-login-submit" disabled={loading}>{loading ? '요청 중...' : '비밀번호 재설정 요청'}</button>

          <p className="hx-login-switch"><button type="button" onClick={onSwitchToLogin}>로그인으로 돌아가기</button></p>
        </form>
      )}
    </AuthLayout>
  );
}
