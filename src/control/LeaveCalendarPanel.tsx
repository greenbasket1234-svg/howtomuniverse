import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { ControlPanel } from './ControlUi';

type State = {
  enabled: boolean; calendarId: string; ownEmail: string | null; lastSyncedAt: string | null; lastError: string | null;
  setup: { clientId: string | null; clientEmail: string | null; scopes: string }; unlinked: string[];
};

/** 근태관리 > 연차(대표만): 승인된 연차와 일정·할 일을 Google 캘린더에 자동으로 넣는 설정 */
export function LeaveCalendarPanel() {
  const { user } = useAuth();
  const [state, setState] = useState<State | null>(null);
  const [calendarId, setCalendarId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isOwner = Boolean(user?.isOwner);
  const apply = (s: State) => { setState(s); setCalendarId(s.calendarId); };
  useEffect(() => { if (isOwner) apiFetch<State>('/hr/google-calendar').then(apply).catch((e: Error) => setError(e.message)); }, [isOwner]);
  if (!isOwner) return null;

  const send = async (enabled: boolean) => {
    setBusy(true); setError('');
    try { apply(await apiFetch<State>('/hr/google-calendar', { method: 'PUT', body: JSON.stringify({ enabled, calendarId }) })); }
    catch (e) { setError(e instanceof Error ? e.message : '저장하지 못했어요.'); }
    finally { setBusy(false); }
  };
  return (
    <ControlPanel title="Google 캘린더 연동" description="연차와 일정·할 일이 Google 캘린더에 자동으로 들어가요. Google에서 고친 내용은 HQ로 돌아오지 않아요.">
      {error && <div className="ctrl-form-error" role="alert">{error}</div>}
      {state && (
        <>
          <ul className="ctrl-muted" style={{ lineHeight: 1.8, paddingLeft: 20, margin: '0 0 12px' }}>
            <li>승인된 연차: 공용 캘린더와 본인 캘린더(사유는 넣지 않아요)</li>
            <li>직원 모두의 회사 일정: 공용 캘린더</li>
            <li>참석자를 고른 일정: 참석자 본인 캘린더에만</li>
            <li>마감일이 있는 할 일: 담당자 본인 캘린더에만</li>
          </ul>
          <div className="ctrl-info-list">
            <div><span>상태</span><b>{state.enabled ? '켜짐' : '꺼짐'}</b></div>
            {state.lastSyncedAt && <div><span>마지막으로 맞춘 때</span><b>{new Date(state.lastSyncedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' })}</b></div>}
          </div>
          {state.enabled && state.lastError && <div className="ctrl-form-error" role="alert">{state.lastError}</div>}
          {!state.ownEmail && <p className="ctrl-muted">먼저 대표 계정으로 Google 로그인을 한 번 해 주세요. 그 회사 계정으로 공용 캘린더에 일정을 넣어요.</p>}
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send(true); }}>
            <div className="ctrl-form-grid"><label>공용 캘린더 ID<input value={calendarId} onChange={e => setCalendarId(e.target.value)} placeholder="예: c_abc123@group.calendar.google.com"/></label></div>
            <div className="ctrl-action-line">
              <button type="submit" className="btn primary" disabled={busy || !state.ownEmail || !calendarId.trim()}>{busy ? '맞추는 중…' : state.enabled ? '저장하고 지금 맞추기' : '켜기'}</button>
              {state.enabled && <button type="button" className="btn secondary" disabled={busy} onClick={() => void send(false)}>끄기</button>}
            </div>
          </form>
          {state.enabled && state.unlinked.length > 0 && <p className="ctrl-muted">아직 Google 로그인을 하지 않아 본인 캘린더에는 넣지 못하는 직원: {state.unlinked.join(', ')}</p>}
          <details>
            <summary>처음 한 번 필요한 Google 설정</summary>
            <ol style={{ lineHeight: 1.9, paddingLeft: 20 }}>
              <li>Google 캘린더에서 회사 공용 캘린더를 만들고 직원들과 공유한 뒤, 설정의 &apos;캘린더 통합&apos;에 있는 캘린더 ID를 위에 넣어요.</li>
              <li>서비스 계정 <b>{state.setup.clientEmail || '(서버에 없음)'}</b>이 있는 Google Cloud 프로젝트에서 Google Calendar API를 사용 설정해요.</li>
              <li>Google 관리 콘솔의 도메인 전체 위임에서 클라이언트 ID <code>{state.setup.clientId || '서비스 계정의 숫자 ID'}</code>의 범위를 이렇게 넣어요(메일 범위도 함께): <code style={{ wordBreak: 'break-all' }}>{state.setup.scopes}</code></li>
            </ol>
          </details>
        </>
      )}
    </ControlPanel>
  );
}
