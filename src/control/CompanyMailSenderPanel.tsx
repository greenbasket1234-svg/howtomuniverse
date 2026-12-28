import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { ControlPanel } from './ControlUi';

type State = { enabled: boolean; accountEmail: string; fromEmail: string; fromName: string; setup: { clientId: string | null; scopes: string } };

/** 설정 > 내 정보(대표만): 보고서·초대 메일을 어떤 회사 주소로 보낼지 */
export function CompanyMailSenderPanel() {
  const { user } = useAuth();
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isOwner = Boolean(user?.isOwner);
  useEffect(() => { if (isOwner) apiFetch<State>('/report-mail/settings').then(setState).catch((e: Error) => setError(e.message)); }, [isOwner]);
  if (!isOwner) return null;

  const send = async (enabled: boolean) => {
    if (!state) return;
    setBusy(true); setError('');
    try { setState(await apiFetch<State>('/report-mail/settings', { method: 'PUT', body: JSON.stringify({ ...state, enabled }) })); }
    catch (e) { setError(e instanceof Error ? e.message : '저장하지 못했어요.'); }
    finally { setBusy(false); }
  };
  const field = (key: 'accountEmail' | 'fromEmail' | 'fromName') => ({ value: state?.[key] ?? '', onChange: (e: { target: { value: string } }) => setState(s => s && { ...s, [key]: e.target.value }) });
  return (
    <ControlPanel title="회사 주소로 메일 보내기" description="광고주 보고서와 초대 메일을 회사 주소로 보내요. 보고서는 담당자가 확인하고 누를 때만 나가요.">
      {error && <div className="ctrl-form-error" role="alert">{error}</div>}
      {state && (
        <>
          <div className="ctrl-info-list"><div><span>상태</span><b>{state.enabled ? '켜짐' : '꺼짐'}</b></div></div>
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send(true); }}>
            <div className="ctrl-form-grid">
              <label>보내는 Google 계정<input type="email" {...field('accountEmail')} placeholder="예: howtom@howtom.co.kr"/></label>
              <label>광고주에게 보이는 주소<input type="email" {...field('fromEmail')} placeholder="예: report@howtom.co.kr"/></label>
              <label>보내는 이름<input {...field('fromName')} maxLength={60}/></label>
            </div>
            <div className="ctrl-action-line">
              <button type="submit" className="btn primary" disabled={busy || !state.accountEmail.trim()}>{busy ? '확인하는 중…' : state.enabled ? '저장' : '확인하고 켜기'}</button>
              {state.enabled && <button type="button" className="btn secondary" disabled={busy} onClick={() => void send(false)}>끄기</button>}
            </div>
          </form>
          <p className="ctrl-muted">보낸 메일은 이 Google 계정의 보낸편지함에 남아요. 우리 서버에는 저장하지 않아요.</p>
          <details>
            <summary>처음 한 번 필요한 Google 설정</summary>
            <ol style={{ lineHeight: 1.9, paddingLeft: 20 }}>
              <li>Google 관리 콘솔 &gt; 사용자에서 보내는 계정에 report 같은 별칭 이메일을 추가해요. 따로 계정을 만들지 않아도 돼요.</li>
              <li>그 계정의 Gmail 설정 &gt; 계정 &gt; &apos;다른 주소에서 메일 보내기&apos;에 별칭 주소를 추가해요.</li>
              <li>Google 관리 콘솔의 도메인 전체 위임에서 클라이언트 ID <code>{state.setup.clientId || '서비스 계정의 숫자 ID'}</code>의 범위를 이렇게 넣어요: <code style={{ wordBreak: 'break-all' }}>{state.setup.scopes}</code></li>
            </ol>
          </details>
        </>
      )}
    </ControlPanel>
  );
}
