/**
 * 설정 > 메일 발송: 유니버스가 광고주·팀원에게 보내는 메일(초대, 확인 요청·공유 자료 알림)의
 * 발송 설정 상태, 시험 메일, 발송 기록과 다시 보내기, 수신 거부 목록을 봐요. 서버 lib/mailer.mjs.
 */
import { useEffect, useState } from 'react';
import { Mail, RefreshCw, Send } from 'lucide-react';
import { ControlEmpty, ControlKpi, ControlPanel, ControlStatus } from './ControlUi';
import { mailApi, type MailLogRow, type MailStatus, type MailSuppression } from './teamApi';

const FILTERS: [string, string][] = [['', '전체'], ['failed', '실패'], ['pending', '보내는 중'], ['sent', '보냄']];

function when(v: string | null) { return v ? new Date(v).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
function tone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  return status === 'sent' ? 'success' : status === 'failed' ? 'danger' : status === 'skipped' ? 'neutral' : 'warning';
}

export function MailPanel() {
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [rows, setRows] = useState<MailLogRow[]>([]);
  const [suppressions, setSuppressions] = useState<MailSuppression[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const refresh = async (f = filter) => {
    setError('');
    try {
      const [s, l, sup] = await Promise.all([mailApi.status(), mailApi.log(f), mailApi.suppressions()]);
      setStatus(s); setRows(l.items); setSuppressions(sup.items);
    } catch (e) { setError(e instanceof Error ? e.message : '불러오지 못했어요.'); }
  };
  useEffect(() => { void refresh(); }, []);

  const sendTest = async () => {
    if (!confirm('내 계정 이메일로 시험 메일을 한 통 보낼까요?')) return;
    setBusy('test'); setNotice('');
    try { const r = await mailApi.test(); setNotice(`${r.to}로 시험 메일을 보냈어요. 받은편지함(또는 스팸함)을 확인해 주세요.`); }
    catch (e) { setNotice(e instanceof Error ? e.message : '보내지 못했어요.'); }
    setBusy(''); await refresh();
  };
  const resend = async (r: MailLogRow) => {
    if (!confirm(`${r.to}에게 "${r.subject}" 메일을 다시 보낼까요?${r.lastError.includes("보낸편지함") ? "\n나갔는지 모르는 메일이에요. 보내는 계정의 보낸편지함에 이미 있으면 다시 보내지 마세요." : ""}`)) return;
    setBusy(r.id);
    try { const out = await mailApi.resend(r.id); setNotice(out.status === 'sent' ? '다시 보냈어요.' : `아직 못 보냈어요. ${out.error || ''}`); }
    catch (e) { setNotice(e instanceof Error ? e.message : '다시 보내지 못했어요.'); }
    setBusy(''); await refresh();
  };
  const unsuppress = async (email: string) => {
    if (!confirm(`${email} 주소로 알림 메일을 다시 보낼까요? 본인이 다시 받겠다고 한 경우에만 켜 주세요.`)) return;
    try { await mailApi.unsuppress(email); await refresh(); } catch (e) { setNotice(e instanceof Error ? e.message : '바꾸지 못했어요.'); }
  };

  return <>
    <ControlPanel title="메일 발송 설정" description="초대, 계정 발급 안내, 확인 요청·공유 자료 알림 메일을 회사 Google 주소로 보내요. 보낸 메일은 보내는 계정의 보낸편지함에도 남아요."
      actions={<button className="btn secondary sm" onClick={() => void refresh()}><RefreshCw size={13} /> 새로고침</button>}>
      {error && <div className="ctrl-form-error">{error}</div>}
      {status && <>
        <div className="ctrl-action-line">
          {status.configured ? <ControlStatus tone="success">메일 발송 켜짐</ControlStatus> : <ControlStatus tone="warning">메일 발송 꺼짐</ControlStatus>}
          {status.via && <small className="ctrl-muted">보내는 방법: {status.via === 'company' ? '회사 Google 주소' : 'Resend'}</small>}
          {status.from && <small className="ctrl-muted">보내는 주소: {status.from}</small>}
          {status.via === 'resend' && status.replyTo && <small className="ctrl-muted">답장 받는 주소: {status.replyTo}</small>}
        </div>
        {!status.configured && <p className="ctrl-muted team-mail-hint"><Mail size={13} /> 대표 계정의 설정 &gt; 내 정보 &gt; '회사 주소로 메일 보내기'를 켜면 이 주소로 나가요. 켜기 전에는 초대 링크를 복사해서 전달하고, 알림은 앱 알림으로만 가요.</p>}
        <div className="ctrl-kpi-grid">
          <ControlKpi label="최근 30일 보냄" value={status.last30Days.sent} />
          <ControlKpi label="실패" value={status.last30Days.failed} />
          <ControlKpi label="보내는 중" value={status.last30Days.pending} />
        </div>
        <div className="ctrl-action-line">
          <button className="btn primary sm" disabled={!status.configured || busy === 'test'} onClick={() => void sendTest()}><Send size={13} /> 내 메일로 시험 보내기</button>
          <small className="ctrl-muted">시험 메일은 누른 사람 본인 주소로만 가요.</small>
        </div>
      </>}
      {notice && <div className="ctrl-notice" role="status">{notice}</div>}
    </ControlPanel>

    <ControlPanel title="발송 기록" description="최근 200통까지 보여요. 보내지 않은 게 확실한 실패(발송 한도 등)만 1분, 5분 뒤 자동으로 다시 보내고(최대 3번), 나갔는지 모르는 실패는 두 번 가지 않게 다시 보내지 않아요. 같은 알림은 같은 사람에게 두 번 가지 않아요.">
      <div className="ctrl-chip-row">
        {FILTERS.map(([k, label]) => <button key={k} type="button" className={`ctrl-chip${filter === k ? ' active' : ''}`} onClick={() => { setFilter(k); void refresh(k); }}>{label}</button>)}
      </div>
      {rows.length === 0 ? <ControlEmpty>아직 보낸 메일이 없어요.</ControlEmpty> :
        <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>시각</th><th>종류</th><th>받는 사람</th><th>제목</th><th>상태</th><th></th></tr></thead><tbody>
          {rows.map(r => <tr key={r.id}>
            <td>{when(r.createdAt)}</td>
            <td>{r.kindLabel}{r.advertiserName ? <><br /><small className="ctrl-muted">{r.advertiserName}</small></> : null}</td>
            <td>{r.toName ? `${r.toName} ` : ''}<small className="ctrl-muted">{r.to}</small></td>
            <td>{r.subject}</td>
            <td><ControlStatus tone={tone(r.status)}>{r.statusLabel}</ControlStatus>{r.lastError && r.status !== 'sent' ? <><br /><small className="ctrl-muted" title={r.lastError}>{r.lastError.slice(0, 80)}</small></> : null}{r.status === 'retry' && r.nextAttemptAt ? <><br /><small className="ctrl-muted">다음 시도 {when(r.nextAttemptAt)}</small></> : null}</td>
            <td>{r.canResend && <button className="btn secondary sm" disabled={busy === r.id} onClick={() => void resend(r)}>다시 보내기</button>}</td>
          </tr>)}
        </tbody></table></div>}
      <p className="ctrl-muted team-mail-hint">초대 메일에는 1회용 링크가 들어 있어서 내용을 저장하지 않아요. 초대 메일이 실패하면 목록에서 '링크 다시 만들기'로 새로 보내 주세요.</p>
    </ControlPanel>

    <ControlPanel title={`알림 메일 수신 거부 (${suppressions.length})`} description="메일 아래 '알림 메일 그만 받기'를 누른 주소예요. 이 주소로는 확인 요청·공유 자료 알림 메일을 보내지 않아요. 광고주 전체를 끄려면 광고주 수정 화면의 '메일 알림'을 끄면 돼요.">
      {suppressions.length === 0 ? <ControlEmpty>수신 거부한 주소가 없어요.</ControlEmpty> :
        <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>주소</th><th>거부한 날</th><th></th></tr></thead><tbody>
          {suppressions.map(x => <tr key={x.email}><td>{x.email}</td><td>{when(x.createdAt)}</td><td><button className="btn secondary sm" onClick={() => void unsuppress(x.email)}>다시 받게 하기</button></td></tr>)}
        </tbody></table></div>}
    </ControlPanel>
  </>;
}
