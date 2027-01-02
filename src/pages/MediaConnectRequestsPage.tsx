import { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { mediaConnectRequestsApi, MEDIA_REQUEST_STATUS_LABEL, type StaffMediaConnectRequest } from '../utils/myMediaApi';

/**
 * 광고주 > 광고주 목록 > 매체 연결 요청 (직원, 2027-01-02)
 * 광고주 계정이 보낸 메타·구글 애즈·카카오모먼트 연결 요청을 확인합니다. 승인하면 서버가 회사 로그인으로 그 계정을
 * 읽을 수 있는지 확인하고, 다른 광고주에 이미 연결된 계정이 아니어야 연결합니다.
 */
function when(value: string | null) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function MediaConnectRequestsPage() {
  const [all, setAll] = useState(false);
  const [items, setItems] = useState<StaffMediaConnectRequest[] | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => mediaConnectRequestsApi.list(all).then(r => { setItems(r.items); setError(''); }).catch(err => setError(err instanceof Error ? err.message : '불러오지 못했어요.')), [all]);
  useEffect(() => { void load(); }, [load]);

  const approve = async (r: StaffMediaConnectRequest) => {
    const replace = r.channel !== 'meta' && r.currentAccountIds.length > 0;
    if (replace && !window.confirm(`${r.advertiserName}에는 ${r.label} 계정 ${r.currentAccountIds.join(', ')}이(가) 연결돼 있어요. ${r.accountId}(으)로 바꿀까요?`)) return;
    setBusy(r.id); setError(''); setNotice('');
    try { await mediaConnectRequestsApi.approve(r.id); setNotice(`${r.advertiserName} ${r.label} 계정 ${r.accountId}을(를) 연결했어요.`); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : '승인하지 못했어요.'); }
    finally { setBusy(''); }
  };
  const reject = async (r: StaffMediaConnectRequest) => {
    const reason = window.prompt('거절 이유를 적어 주세요. 광고주 화면에 보여요(비워도 돼요).', '');
    if (reason === null) return;
    setBusy(r.id); setError(''); setNotice('');
    try { await mediaConnectRequestsApi.reject(r.id, reason); setNotice('요청을 거절했어요.'); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : '거절하지 못했어요.'); }
    finally { setBusy(''); }
  };

  return (
    <div className="pro26-page mmc-page">
      <PageHeader title="매체 연결 요청" description="광고주가 내 계정에서 보낸 메타·구글 애즈·카카오모먼트 연결 요청이에요. 회사 계정에 파트너 권한이 들어왔는지 확인한 뒤 승인해 주세요. 네이버는 광고주 본인 키로 바로 연결돼 여기에 오지 않아요." />
      <div className="mmc-actions" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className={`btn sm ${all ? 'secondary' : 'primary'}`} onClick={() => setAll(false)}>확인 기다림</button>
        <button type="button" className={`btn sm ${all ? 'primary' : 'secondary'}`} onClick={() => setAll(true)}>전체 기록</button>
      </div>
      {notice && <div className="pro26-notice">{notice}</div>}
      {error && <div className="mmc-error">{error}</div>}
      {items && !items.length && <section className="card pro26-empty">{all ? '아직 받은 요청이 없어요.' : '확인을 기다리는 요청이 없어요.'}</section>}
      {items && items.length > 0 && (
        <section className="card mmc-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>광고주</th><th>매체</th><th>요청 계정</th><th>지금 연결된 계정</th><th>요청</th><th>상태</th><th /></tr></thead>
              <tbody>
                {items.map(r => (
                  <tr key={r.id}>
                    <td>{r.advertiserName}</td>
                    <td>{r.label}</td>
                    <td><b>{r.accountId}</b>{r.note && <div className="mmc-help">{r.note}</div>}</td>
                    <td>{r.currentAccountIds.length ? r.currentAccountIds.join(', ') : '없음'}</td>
                    <td>{r.requestedByName || ''}<div className="mmc-help">{when(r.createdAt)}</div></td>
                    <td>{MEDIA_REQUEST_STATUS_LABEL[r.status] || r.status}{r.decidedByName && <div className="mmc-help">{r.decidedByName} · {when(r.decidedAt)}</div>}{r.rejectReason && <div className="mmc-help">{r.rejectReason}</div>}</td>
                    <td>{r.status === 'pending' && (
                      <span className="mmc-actions">
                        <button type="button" className="btn primary sm" disabled={busy === r.id} onClick={() => approve(r)}><Check size={13} /> {busy === r.id ? '확인 중...' : '승인'}</button>
                        <button type="button" className="btn secondary sm" disabled={busy === r.id} onClick={() => reject(r)}><X size={13} /> 거절</button>
                      </span>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
