import { useEffect, useState, type FormEvent } from 'react';
import { API_BASE } from '../config/runtime';
import { apiFetch } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { KakaoSymbol } from '../components/KakaoSymbol';
import { clearKakaoLoginResult, kakaoLoginMessage, readKakaoLoginResult } from '../utils/kakaoLogin';
import { ControlPanel } from './ControlUi';

type LinkState = { linked: boolean; linkedAt: string | null; lastLoginAt: string | null };

const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

/** 설정 > 내 정보: 지금 로그인한 계정에 카카오계정을 연결하거나 해제합니다. */
export function KakaoLoginPanel() {
  const { user } = useAuth();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [link, setLink] = useState<LinkState | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result] = useState(() => readKakaoLoginResult(window.location.search));
  const [done, setDone] = useState(result === 'linked' ? '카카오계정을 연결했어요. 다음부터 로그인 화면에서 카카오 로그인을 누르면 돼요.' : '');
  const [error, setError] = useState(result && result !== 'linked' ? kakaoLoginMessage(result) : '');

  useEffect(() => {
    clearKakaoLoginResult();
    void (async () => {
      try {
        const config = await fetch(`${API_BASE}/auth/kakao/config`).then(r => r.json()) as { enabled?: boolean };
        if (config.enabled) setLink(await apiFetch<LinkState>('/auth/kakao/link'));
        setEnabled(Boolean(config.enabled));
      } catch { setError('카카오 연결 상태를 불러오지 못했어요. 새로고침해 주세요.'); }
    })();
  }, []);

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setError(''); setDone('');
    if (!password) { setError('현재 비밀번호를 입력하세요.'); return; }
    setBusy(true);
    try {
      const r = await apiFetch<{ url: string }>('/auth/kakao/link/start', { method: 'POST', body: JSON.stringify({ currentPassword: password }) });
      window.location.assign(r.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : kakaoLoginMessage('failed'));
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setError(''); setDone(''); setBusy(true);
    try {
      await apiFetch('/auth/kakao/link', { method: 'DELETE' });
      setLink({ linked: false, linkedAt: null, lastLoginAt: null });
      setConfirming(false);
      setDone('카카오 연결을 해제했어요. 이제 아이디와 비밀번호로만 로그인할 수 있어요.');
    } catch (err) { setError(err instanceof Error ? err.message : '연결을 해제하지 못했어요.'); }
    finally { setBusy(false); }
  };

  return (
    <ControlPanel title="카카오 로그인" description="카카오계정을 연결해 두면 비밀번호 없이 카카오로 로그인할 수 있어요. 아이디·비밀번호 로그인도 그대로 쓸 수 있어요.">
      {error && <div className="ctrl-form-error" role="alert">{error}</div>}
      {done && <div className="ctrl-notice" role="status">{done}</div>}
      {enabled === null && !error && <div className="ctrl-muted">연결 상태를 확인하고 있어요.</div>}
      {enabled === false && <div className="ctrl-muted">{user?.isOwner ? '서버에 카카오 앱 키(KAKAO_REST_API_KEY)가 없어 아직 쓸 수 없어요.' : '카카오 로그인은 아직 준비 중이에요.'}</div>}
      {enabled && link?.linked && (
        <>
          <div className="ctrl-info-list">
            <div><span>상태</span><b>연결됨</b></div>
            {link.linkedAt && <div><span>연결한 때</span><b>{kst(link.linkedAt)}</b></div>}
            <div><span>마지막 카카오 로그인</span><b>{link.lastLoginAt ? kst(link.lastLoginAt) : '아직 없음'}</b></div>
          </div>
          {confirming
            ? <div className="ctrl-action-line"><span>카카오 연결을 해제할까요?</span><button type="button" className="btn primary" onClick={disconnect} disabled={busy}>해제</button><button type="button" className="btn secondary" onClick={() => setConfirming(false)} disabled={busy}>취소</button></div>
            : <button type="button" className="btn secondary" onClick={() => setConfirming(true)}>연결 해제</button>}
        </>
      )}
      {enabled && link && !link.linked && (
        <form onSubmit={connect}>
          <div className="ctrl-form-grid">
            <label>현재 비밀번호<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
          </div>
          <button type="submit" className="btn" style={{ background: '#FEE500', color: 'rgba(0,0,0,.85)', borderColor: '#FEE500' }} disabled={busy}>
            <KakaoSymbol size={15} /> {busy ? '카카오로 이동 중…' : '카카오계정 연결'}
          </button>
        </form>
      )}
    </ControlPanel>
  );
}
