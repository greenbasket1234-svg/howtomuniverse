import { useEffect, useState } from 'react';
import { Archive } from 'lucide-react';
import { apiFetch } from '../hooks/useApi';
import { reportDriveApi } from '../utils/reportDriveApi';
import { useAuth } from '../context/AuthContext';

type Drive = { id: string; name: string };
type State = {
  configured: boolean; serviceAccountEmail: string; settlement: Drive | null; report: Drive | null;
  lastSaved: { name: string; at: string } | null; lastError: { message: string; at: string } | null;
};
const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

/** 설정 > 연동 > 구글 시트·GA4 안(대표만): 정산 마감 엑셀과 보고서 PDF를 자동 보관할 공유 드라이브 */
export function DriveArchivePanel() {
  const { user } = useAuth();
  const isOwner = Boolean(user?.isOwner);
  const [state, setState] = useState<State | null>(null);
  const [drives, setDrives] = useState<Drive[] | null>(null);
  const [settlementId, setSettlementId] = useState('');
  const [reportId, setReportId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const apply = (s: State) => { setState(s); setSettlementId(s.settlement?.id || ''); setReportId(s.report?.id || ''); };
  useEffect(() => { if (isOwner) apiFetch<State>('/drive-archive').then(apply).catch((e: Error) => setError(e.message)); }, [isOwner]);
  if (!isOwner) return null;

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('');
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : '처리하지 못했어요.'); } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    apply(await apiFetch<State>('/drive-archive', { method: 'PUT', body: JSON.stringify({ settlementId, reportId }) }));
    setNotice('저장했어요.');
  });
  const select = (label: string, value: string, onChange: (v: string) => void) => (
    <label>{label}
      <select value={value} onChange={e => onChange(e.target.value)}>
        <option value="">보관 안 함</option>
        {drives?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
    </label>
  );

  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Archive size={18} /><b>정산·보고서 자동 보관</b></div>
      <p className="ctrl-muted" style={{ margin: 0 }}>정산을 마감하면 엑셀이, 월간 보고서·제안서를 PDF로 저장하거나 메일로 보내면 PDF가 공유 드라이브에 들어가요. 우리 서버에는 저장하지 않아요.</p>
      {notice && <div className="ctrl-notice">{notice}</div>}
      {error && <div className="ctrl-form-error" role="alert">{error}</div>}
      {state && !state.configured && <div className="ctrl-form-error">서버에 구글 서비스 계정이 설정되지 않아 쓸 수 없어요.</div>}
      {state?.configured && (
        <>
          <div className="ctrl-info-list">
            <div><span>정산 엑셀</span><b>{state.settlement?.name || '보관 안 함'}</b></div>
            <div><span>보고서 PDF</span><b>{state.report?.name || '보관 안 함'}</b></div>
            {state.lastSaved && <div><span>마지막 보관</span><b>{state.lastSaved.name} · {kst(state.lastSaved.at)}</b></div>}
          </div>
          {state.lastError && <div className="ctrl-form-error" role="alert">{kst(state.lastError.at)}에 보관하지 못했어요. {state.lastError.message}</div>}
          <ol className="ctrl-muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Google Drive에서 공유 드라이브를 두 개 만들어요. 예: &apos;정산&apos;, &apos;광고주 보고서&apos;. 정산 드라이브에는 정산을 봐도 되는 사람만 넣어 주세요.</li>
            <li>두 드라이브의 멤버 관리에 <b>{state.serviceAccountEmail}</b> 을 콘텐츠 관리자로 추가해요.</li>
            <li>아래에서 드라이브를 골라 저장해요.</li>
          </ol>
          {drives ? (
            <>
              {drives.length === 0 && <span className="ctrl-muted">서비스 계정이 멤버인 공유 드라이브가 없어요. 2번을 먼저 해 주세요.</span>}
              <div className="ctrl-form-grid">{select('정산 엑셀을 둘 곳', settlementId, setSettlementId)}{select('보고서 PDF를 둘 곳', reportId, setReportId)}</div>
              <div className="ctrl-action-line"><button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>저장</button></div>
            </>
          ) : <div><button type="button" className="btn secondary" disabled={busy} onClick={() => void run(async () => {
            const found = (await reportDriveApi.drives()).drives;
            // 지금 고른 드라이브를 목록에서 못 찾아도(멤버에서 빠진 경우) 선택이 조용히 바뀌지 않게 남겨 둡니다.
            const current = [state.settlement, state.report].filter((d): d is Drive => Boolean(d) && !found.some(f => f.id === d!.id));
            setDrives([...found, ...current]);
          })}>공유 드라이브 고르기</button></div>}
        </>
      )}
    </div>
  );
}
