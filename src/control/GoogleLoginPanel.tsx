import { useCallback, useEffect, useState } from 'react';
import { API_BASE } from '../config/runtime';
import { apiFetch } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { ControlPanel } from './ControlUi';

type LinkState = { linked: boolean; email: string | null; linkedAt: string | null; lastLoginAt: string | null };
type Policy = { staffGoogleOnly: boolean; staff: { name: string; email: string; googleEmail: string | null }[] };

const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

/** 설정 > 내 정보: 회사 Google 계정 연결 상태. 대표에게는 직원별 연결 상태와 "직원은 Google로만 로그인" 설정도 보여줍니다. */
export function GoogleLoginPanel() {
  const { user } = useAuth();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [link, setLink] = useState<LinkState | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [confirming, setConfirming] = useState<'unlink' | 'policy' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isOwner = Boolean(user?.isOwner);

  const load = useCallback(async () => {
    try {
      const config = await fetch(`${API_BASE}/auth/google/config`).then(r => r.json()) as { enabled?: boolean };
      if (config.enabled) {
        setLink(await apiFetch<LinkState>('/auth/google/link'));
        if (isOwner) setPolicy(await apiFetch<Policy>('/auth/google/policy'));
      }
      setEnabled(Boolean(config.enabled));
    } catch { setError('Google 연결 상태를 불러오지 못했어요. 새로고침해 주세요.'); }
  }, [isOwner]);
  useEffect(() => { void load(); }, [load]);

  // 광고주·업체 계정은 쓸 수 없는 기능이고, 서버 설정 전에는 대표에게만 안내합니다.
  if (user?.isAdvertiserAccount || (enabled === false && !isOwner)) return null;

  const run = async (work: () => Promise<unknown>) => {
    setError(''); setBusy(true);
    try { await work(); setConfirming(null); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : '처리하지 못했어요. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };
  const waiting = policy?.staff.filter(s => !s.googleEmail).length ?? 0;

  return (
    <ControlPanel title="Google 로그인" description="회사 메일(@howtom.co.kr) 계정으로 비밀번호 없이 로그인해요. 직원과 대표만 쓸 수 있어요.">
      {error && <div className="ctrl-form-error" role="alert">{error}</div>}
      {enabled === null && !error && <div className="ctrl-muted">연결 상태를 확인하고 있어요.</div>}
      {enabled === false && <div className="ctrl-muted">서버에 Google 로그인 키(GOOGLE_LOGIN_CLIENT_ID, GOOGLE_LOGIN_CLIENT_SECRET)가 없어 아직 쓸 수 없어요.</div>}
      {enabled && link && (link.linked ? (
        <>
          <div className="ctrl-info-list">
            <div><span>연결된 계정</span><b>{link.email}</b></div>
            {link.linkedAt && <div><span>연결한 때</span><b>{kst(link.linkedAt)}</b></div>}
            <div><span>마지막 Google 로그인</span><b>{link.lastLoginAt ? kst(link.lastLoginAt) : '아직 없음'}</b></div>
          </div>
          {confirming === 'unlink'
            ? <div className="ctrl-action-line"><span>Google 연결을 해제할까요?</span><button type="button" className="btn primary" disabled={busy} onClick={() => run(() => apiFetch('/auth/google/link', { method: 'DELETE' }))}>해제</button><button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirming(null)}>취소</button></div>
            : <button type="button" className="btn secondary" onClick={() => setConfirming('unlink')}>연결 해제</button>}
        </>
      ) : <div className="ctrl-muted">아직 연결되지 않았어요. 로그아웃한 뒤 로그인 화면에서 Google 로그인을 누르면 연결돼요.</div>)}

      {policy && (
        <div style={{ marginTop: 20 }}>
          <div className="ctrl-info-list">
            <div><span>직원은 Google로만 로그인</span><b>{policy.staffGoogleOnly ? '켜짐' : '꺼짐'}</b></div>
            {policy.staff.map(s => <div key={s.email}><span>{s.name} ({s.email})</span><b>{s.googleEmail || '아직 연결 안 함'}</b></div>)}
          </div>
          <p className="ctrl-muted">켜면 직원의 비밀번호·카카오 로그인이 막혀요. 대표 계정은 비상용으로 비밀번호 로그인이 계속 돼요. 광고주 로그인은 바뀌지 않아요.</p>
          {confirming === 'policy'
            ? <div className="ctrl-action-line"><span>{policy.staffGoogleOnly ? '비밀번호 로그인을 다시 허용할까요?' : waiting ? `아직 연결하지 않은 직원이 ${waiting}명 있어요. 그래도 켤까요?` : '직원은 Google로만 로그인하게 할까요?'}</span><button type="button" className="btn primary" disabled={busy} onClick={() => run(() => apiFetch('/auth/google/policy', { method: 'PUT', body: JSON.stringify({ staffGoogleOnly: !policy.staffGoogleOnly }) }))}>{policy.staffGoogleOnly ? '끄기' : '켜기'}</button><button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirming(null)}>취소</button></div>
            : <button type="button" className="btn secondary" onClick={() => setConfirming('policy')}>{policy.staffGoogleOnly ? 'Google 전용 로그인 끄기' : 'Google 전용 로그인 켜기'}</button>}
        </div>
      )}
    </ControlPanel>
  );
}
