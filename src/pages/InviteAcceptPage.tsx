import { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { publicAuthApi } from '../control/teamApi';
import { AuthLayout } from './AuthLayout';

/**
 * 팀원 초대 수락 화면(/invite#t=토큰). 초대 내용을 확인하고 비밀번호를 정하면 바로 로그인합니다.
 * 다른 계정으로 로그인된 브라우저에서 열어도, 수락하면 그 계정은 로그아웃되고 새 계정으로 들어갑니다.
 */
export function InviteAcceptPage({ token, onDone }: { token: string | null; onDone?: () => void }) {
  const { user, login, logout } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState<{ email: string; name: string; companyName: string } | null>(null);
  const [checkError, setCheckError] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) { setCheckError('초대 링크가 올바르지 않아요. 받은 링크를 처음부터 끝까지 그대로 열었는지 확인해 주세요.'); return; }
    publicAuthApi.checkInvite(token)
      .then(r => { setInfo(r); setName(r.name); })
      .catch(e => setCheckError(e instanceof Error ? e.message : '초대 링크를 확인하지 못했어요.'));
  }, [token]);

  const goLogin = () => { window.location.replace('/'); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError('비밀번호는 8자 이상이어야 합니다.'); return; }
    if (password !== password2) { setError('비밀번호가 서로 달라요.'); return; }
    if (!token || !info) return;
    setLoading(true);
    try {
      const r = await publicAuthApi.acceptInvite({ token, password, name: name.trim() || undefined });
      if (user) logout();
      await login(r.email, password);
      onDone?.();
      navigate('/home', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '초대를 수락하지 못했어요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      {checkError ? (
        <div className="hx-login-form">
          <div className="hx-login-head"><h2>초대 링크를 열 수 없어요</h2></div>
          <div className="hx-login-error" role="alert"><AlertTriangle size={15} aria-hidden="true" /><span>{checkError}</span></div>
          <button type="button" className="hx-login-submit" onClick={goLogin}>로그인 화면으로</button>
        </div>
      ) : !info ? (
        <div className="hx-login-form"><div className="hx-login-head"><h2>초대 확인 중...</h2></div></div>
      ) : (
        <form className="hx-login-form" onSubmit={submit}>
          <div className="hx-login-head">
            <h2>{info.companyName} 팀에 합류하기</h2>
            <p>{info.email} 계정으로 초대받았어요. 비밀번호를 정하면 바로 로그인돼요.</p>
          </div>
          {user && <div className="hx-login-error" role="status"><AlertTriangle size={15} aria-hidden="true" /><span>지금 {user.email} 계정으로 로그인돼 있어요. 초대를 수락하면 이 계정은 로그아웃돼요.</span></div>}
          <label className="hx-login-field">
            <span>이름</span>
            <input type="text" required autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label className="hx-login-field">
            <span>이메일</span>
            <input type="email" value={info.email} readOnly autoComplete="username" />
          </label>
          <label className="hx-login-field">
            <span>비밀번호</span>
            <span className="hx-login-password">
              <input type={showPw ? 'text' : 'password'} required autoFocus autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="8자 이상" />
              <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? '비밀번호 숨기기' : '비밀번호 표시'}>{showPw ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </span>
          </label>
          <label className="hx-login-field">
            <span>비밀번호 확인</span>
            <input type={showPw ? 'text' : 'password'} required autoComplete="new-password" value={password2} onChange={e => setPassword2(e.target.value)} placeholder="한 번 더 입력" />
          </label>
          {error && <div className="hx-login-error" role="alert"><AlertTriangle size={15} aria-hidden="true" /><span>{error}</span></div>}
          <button type="submit" className="hx-login-submit" disabled={loading}>{loading ? '가입 중...' : '비밀번호 정하고 시작하기'}</button>
        </form>
      )}
    </AuthLayout>
  );
}
