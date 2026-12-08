import { FormEvent, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { publicAuthApi } from '../control/teamApi';
import { AuthLayout } from './AuthLayout';

export function SignupPage({ onSwitchToLogin }: { onSwitchToLogin: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError('비밀번호는 8자 이상이어야 합니다.'); return; }
    setLoading(true);
    try {
      await publicAuthApi.signup({ email, name, password });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '가입 신청에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      {done ? (
        <div className="hx-login-form">
          <div className="hx-login-head">
            <h2>가입 신청 완료</h2>
          </div>
          <div className="hx-login-success" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>가입 신청이 접수되었습니다. 관리자 승인 후 로그인하실 수 있습니다.</span>
          </div>
          <button type="button" className="hx-login-submit" onClick={onSwitchToLogin}>로그인 화면으로</button>
        </div>
      ) : (
        <form className="hx-login-form" onSubmit={submit}>
          <div className="hx-login-head">
            <h2>가입 신청</h2>
            <p>가입 신청 후 관리자 승인이 필요합니다.</p>
          </div>

          <label className="hx-login-field">
            <span>이름</span>
            <input type="text" required autoFocus autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="이름" />
          </label>
          <label className="hx-login-field">
            <span>이메일</span>
            <input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.com" />
          </label>
          <label className="hx-login-field">
            <span>비밀번호</span>
            <span className="hx-login-password">
              <input type={showPw ? 'text' : 'password'} required autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="8자 이상" />
              <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? '비밀번호 숨기기' : '비밀번호 표시'}>
                {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>

          {error && <div className="hx-login-error" role="alert"><AlertTriangle size={15} aria-hidden="true" /><span>{error}</span></div>}

          <button type="submit" className="hx-login-submit" disabled={loading}>{loading ? '신청 중...' : '가입 신청'}</button>

          <p className="hx-login-switch">이미 계정이 있으신가요? <button type="button" onClick={onSwitchToLogin}>로그인</button></p>
        </form>
      )}
    </AuthLayout>
  );
}
