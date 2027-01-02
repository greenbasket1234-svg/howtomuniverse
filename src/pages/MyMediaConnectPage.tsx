import { useCallback, useEffect, useState } from 'react';
import { Link2, Send } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { MediaLogo } from '../components/MediaLogo';
import { myMediaApi, MEDIA_REQUEST_STATUS_LABEL, type MediaConnectRequest, type MyMediaChannel } from '../utils/myMediaApi';

/**
 * 광고주 계정 > 내 계정 > 매체 연결 (2027-01-02)
 * 네이버 검색광고는 본인 키를 넣으면 확인 뒤 바로 연결되고, 메타·구글 애즈·카카오모먼트는 계정 번호로 연결을 요청하면
 * 담당자가 확인한 뒤 연결합니다. 같은 계정이 다른 광고주에 연결돼 있으면 서버가 막습니다.
 */
const REQUEST_GUIDE: Record<string, string> = {
  meta: '비즈니스 관리자에서 하우투엠에 광고계정 파트너 권한을 먼저 주신 뒤, 광고계정 ID(act_ 뒤 숫자)를 보내 주세요.',
  google: '구글 애즈에서 하우투엠 관리자 계정(MCC)의 연결 요청을 먼저 수락하신 뒤, 고객 ID(123-456-7890)를 보내 주세요.',
  kakao: '카카오모먼트 광고계정에 하우투엠을 멤버로 먼저 초대하신 뒤, 광고계정 ID를 보내 주세요.',
};

function when(value: string | null) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${time}`;
}

function NaverForm({ connected, onDone }: { connected: boolean; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open) return <button type="button" className="mmc-link" onClick={() => setOpen(true)}>{connected ? '키 바꾸기' : '키 넣고 연결'}</button>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await myMediaApi.connectNaver({ customerId, apiKey, secretKey });
      setApiKey(''); setSecretKey(''); setOpen(false);
      onDone('네이버 검색광고가 연결됐어요. 다음 자동 수집부터 성과가 들어와요.');
    } catch (err) { setError(err instanceof Error ? err.message : '연결하지 못했어요.'); }
    finally { setBusy(false); }
  };
  return (
    <form className="mmc-form" onSubmit={submit}>
      <p className="mmc-help">네이버 검색광고 관리 화면의 도구 &gt; API 사용 관리에서 값을 복사해 넣어 주세요. 키가 맞는지 네이버에 확인한 뒤에만 저장하고, 저장한 키는 다시 보여주지 않아요.</p>
      <label>CUSTOMER_ID<input inputMode="numeric" value={customerId} onChange={e => setCustomerId(e.target.value.trim())} placeholder="숫자" required /></label>
      <label>API Key(액세스 라이선스)<input value={apiKey} onChange={e => setApiKey(e.target.value.trim())} autoComplete="off" required /></label>
      <label>Secret Key(비밀 키)<input type="password" value={secretKey} onChange={e => setSecretKey(e.target.value.trim())} autoComplete="new-password" required /></label>
      {error && <div className="mmc-error">{error}</div>}
      <div className="mmc-actions">
        {connected && <button type="button" className="btn secondary sm" onClick={() => setOpen(false)}>닫기</button>}
        <button type="submit" className="btn primary sm" disabled={busy}><Link2 size={14} /> {busy ? '네이버에 확인하는 중...' : '확인하고 연결'}</button>
      </div>
    </form>
  );
}

function RequestForm({ channel, pending, onDone }: { channel: MyMediaChannel; pending: boolean; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open) return <button type="button" className="mmc-link" onClick={() => setOpen(true)}>{channel.connected || pending ? '다른 계정 요청' : '연결 요청'}</button>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await myMediaApi.request({ channel: channel.channel, accountId, note });
      setAccountId(''); setNote(''); setOpen(false);
      onDone(`${channel.label} 연결을 요청했어요. 담당자가 확인한 뒤 연결해요.`);
    } catch (err) { setError(err instanceof Error ? err.message : '요청하지 못했어요.'); }
    finally { setBusy(false); }
  };
  return (
    <form className="mmc-form" onSubmit={submit}>
      <p className="mmc-help">{REQUEST_GUIDE[channel.channel]}</p>
      <label>계정 번호<input value={accountId} onChange={e => setAccountId(e.target.value)} required /></label>
      <label>메모(선택)<input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="예: 새로 만든 광고계정이에요" /></label>
      {error && <div className="mmc-error">{error}</div>}
      <div className="mmc-actions">
        <button type="button" className="btn secondary sm" onClick={() => setOpen(false)}>닫기</button>
        <button type="submit" className="btn primary sm" disabled={busy}><Send size={14} /> {busy ? '보내는 중...' : '요청 보내기'}</button>
      </div>
    </form>
  );
}

export function MyMediaConnectPage() {
  const [data, setData] = useState<{ advertiserName: string; encryptionReady: boolean; channels: MyMediaChannel[]; requests: MediaConnectRequest[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => myMediaApi.get().then(d => { setData(d); setError(''); }).catch(err => setError(err instanceof Error ? err.message : '불러오지 못했어요.')), []);
  useEffect(() => { void load(); }, [load]);
  const done = (msg: string) => { setNotice(msg); void load(); };
  const cancel = async (id: string) => {
    try { await myMediaApi.cancel(id); done('요청을 취소했어요.'); } catch (err) { setError(err instanceof Error ? err.message : '취소하지 못했어요.'); }
  };
  return (
    <div className="pro26-page mmc-page">
      <PageHeader title="매체 연결" description="광고 성과를 가져올 매체 계정을 연결해요. 네이버 검색광고는 키를 넣으면 바로, 메타·구글 애즈·카카오모먼트는 요청하면 담당자가 확인한 뒤 연결해요." />
      {notice && <div className="pro26-notice">{notice}</div>}
      {error && <div className="mmc-error">{error}</div>}
      {data && (
        <section className="card mmc-panel">
          <div className="mmc-panel-head">
            <span>연결된 매체</span>
            <b>{data.channels.filter(c => c.connected).length} / {data.channels.length}</b>
          </div>
          {data.channels.map(ch => {
            const pending = data.requests.filter(r => r.channel === ch.channel && r.status === 'pending');
            const state = ch.connected ? 'on' : pending.length ? 'wait' : 'off';
            const sub = ch.connected
              ? [`계정 ${ch.accountHints.join(', ')}`, ch.lastSyncedAt ? `${when(ch.lastSyncedAt)} 수집` : '수집 전'].join(' · ')
              : ch.mode === 'key' ? '본인 키를 넣으면 바로 연결돼요' : '계정 번호를 보내면 담당자가 연결해요';
            return (
              <div key={ch.channel} className="mmc-row">
                <div className="mmc-row-main">
                  <MediaLogo name={ch.channel} size={36} />
                  <div className="mmc-row-text">
                    <b>{ch.label}</b>
                    <span>{sub}</span>
                  </div>
                  <em className={`mmc-pill ${state}`}>{state === 'on' ? '연결됨' : state === 'wait' ? '확인 중' : '연결 전'}</em>
                </div>
                {ch.connected && ch.lastSyncError && <p className="mmc-note warn">최근 수집이 잘 안 됐어요: {ch.lastSyncError}</p>}
                {pending.map(r => (
                  <p key={r.id} className="mmc-note">
                    계정 {r.accountId} 연결을 담당자가 확인하고 있어요 · {when(r.createdAt)}
                    <button type="button" className="mmc-link muted" onClick={() => cancel(r.id)}>요청 취소</button>
                  </p>
                ))}
                <div className="mmc-row-action">
                  {ch.mode === 'key'
                    ? (data.encryptionReady ? <NaverForm connected={ch.connected} onDone={done} /> : <p className="mmc-help">지금은 키를 저장할 수 없어요. 담당자에게 알려 주세요.</p>)
                    : <RequestForm channel={ch} pending={pending.length > 0} onDone={done} />}
                </div>
              </div>
            );
          })}
        </section>
      )}
      {data && data.requests.some(r => r.status !== 'pending') && (
        <section className="card mmc-panel mmc-past">
          <div className="mmc-panel-head"><span>지난 요청</span></div>
          <ul className="mmc-history">
            {data.requests.filter(r => r.status !== 'pending').map(r => (
              <li key={r.id}><b>{r.label}</b> {r.accountId} · {MEDIA_REQUEST_STATUS_LABEL[r.status] || r.status}{r.rejectReason ? ` (${r.rejectReason})` : ''} · {when(r.decidedAt || r.createdAt)}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
