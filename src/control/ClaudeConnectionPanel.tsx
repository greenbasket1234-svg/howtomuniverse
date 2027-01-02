import { useEffect, useState } from 'react';
import { apiFetch } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { ControlPanel } from './ControlUi';

type Connection = { id: string; connectedAt: string; lastUsedAt: string | null };

const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

/** 설정 > 내 정보: Claude에서 유니버스 성과를 물어볼 수 있게 하는 연결 주소와, 내가 만든 연결 목록입니다. */
export function ClaudeConnectionPanel() {
  const { user } = useAuth();
  const staff = Boolean(user && !user.isAdvertiserAccount);
  const [url, setUrl] = useState('');
  const [items, setItems] = useState<Connection[] | null>(null);
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!staff) return;
    apiFetch<{ url: string; items: Connection[] }>('/claude-connections')
      .then(r => { setUrl(r.url); setItems(r.items); })
      .catch(() => setError('Claude 연결 상태를 불러오지 못했어요. 새로고침해 주세요.'));
  }, [staff]);

  if (!staff) return null;

  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { setError('주소를 복사하지 못했어요. 주소를 직접 선택해 복사해 주세요.'); }
  };
  const disconnect = async (id: string) => {
    setBusy(true); setError('');
    try {
      await apiFetch(`/claude-connections/${id}`, { method: 'DELETE' });
      setItems(list => (list || []).filter(x => x.id !== id));
      setConfirming('');
    } catch (err) { setError(err instanceof Error ? err.message : '연결을 끊지 못했어요.'); }
    finally { setBusy(false); }
  };

  return (
    <ControlPanel title="Claude 연결" description="Claude에서 내가 볼 수 있는 광고주의 성과를 물어보고, 대화로 만든 운영 기획안·월간 보고서 문장·광고 문구를 유니버스에 저장할 수 있어요(보고서 > 운영 기획안, 클로드 초안). 광고 설정은 바뀌지 않고, 저장한 글은 직원이 직접 공개하거나 넣기 전까지 광고주에게 보이지 않아요.">
      {error && <div className="ctrl-form-error" role="alert">{error}</div>}
      {items === null && !error && <div className="ctrl-muted">연결 상태를 확인하고 있어요.</div>}
      {items && (
        <>
          <div className="ctrl-form-grid">
            <label>커넥터 주소<input readOnly value={url} onFocus={e => e.target.select()} /></label>
          </div>
          <button type="button" className="btn secondary" onClick={copy}>{copied ? '복사했어요' : '주소 복사'}</button>
          <p className="ctrl-muted">Claude 설정의 커넥터에서 커스텀 커넥터를 추가해 이 주소를 넣고, 연결을 눌러 유니버스 계정으로 로그인하세요.</p>
          {items.length === 0 && <div className="ctrl-muted">아직 연결한 Claude가 없어요.</div>}
          {items.map(c => (
            <div key={c.id}>
              <div className="ctrl-info-list">
                <div><span>연결한 때</span><b>{kst(c.connectedAt)}</b></div>
                <div><span>마지막 사용</span><b>{c.lastUsedAt ? kst(c.lastUsedAt) : '아직 없음'}</b></div>
              </div>
              {confirming === c.id
                ? <div className="ctrl-action-line"><span>이 연결을 끊을까요?</span><button type="button" className="btn primary" onClick={() => disconnect(c.id)} disabled={busy}>끊기</button><button type="button" className="btn secondary" onClick={() => setConfirming('')} disabled={busy}>취소</button></div>
                : <button type="button" className="btn secondary" onClick={() => setConfirming(c.id)}>연결 끊기</button>}
            </div>
          ))}
        </>
      )}
    </ControlPanel>
  );
}
