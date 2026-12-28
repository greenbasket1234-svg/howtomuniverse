import { useCallback, useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { reportDriveApi, type DriveSheet, type ReportDriveState } from '../utils/reportDriveApi';

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/**
 * 설정 > 연동 > 구글 시트·GA4 안: 보고 시트를 두는 회사 공유 드라이브와 새 보고 시트 양식(대표만 바꿈).
 * 서비스 계정이 공유 드라이브 멤버이면 그 안의 시트는 시트마다 공유하지 않아도 유니버스가 읽고 씁니다.
 */
export function ReportDrivePanel() {
  const [state, setState] = useState<ReportDriveState | null>(null);
  const [drives, setDrives] = useState<{ id: string; name: string }[] | null>(null);
  const [driveId, setDriveId] = useState('');
  const [sheets, setSheets] = useState<DriveSheet[] | null>(null);
  const [templateId, setTemplateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => reportDriveApi.state().then(s => { setState(s); setDriveId(s.drive?.id || ''); setTemplateId(s.template?.id || ''); }).catch(e => setError(errText(e, '설정을 불러오지 못했어요.'))), []);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); if (done) setNotice(done); } catch (e) { setError(errText(e, '처리하지 못했어요.')); } finally { setBusy(false); }
  };
  const loadDrives = () => run(async () => { const r = await reportDriveApi.drives(); setDrives(r.drives); if (!driveId && r.drives[0]) setDriveId(r.drives[0].id); }, '');
  const loadSheets = () => run(async () => { const r = await reportDriveApi.sheets(); setSheets(r.files); }, '');
  const saveDrive = () => run(async () => { await reportDriveApi.save(driveId, driveId === state?.drive?.id ? templateId : ''); setSheets(null); await load(); }, '공유 드라이브를 정했어요.');
  const saveTemplate = () => run(async () => { await reportDriveApi.save(state!.drive!.id, templateId); await load(); }, templateId ? '양식 시트를 정했어요.' : '양식을 뺐어요.');
  const clear = () => { if (window.confirm('보고 시트 공유 드라이브 설정을 지울까요? 이미 연결한 시트는 그대로 작동해요.')) void run(async () => { await reportDriveApi.clear(); setDrives(null); setSheets(null); await load(); }, '설정을 지웠어요.'); };

  if (!state) return error ? <div className="ctrl-form-error">{error}</div> : null;
  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <FolderOpen size={18} />
        <b>보고 시트 공유 드라이브</b>
        <span className="ctrl-muted">{state.drive ? `${state.drive.name}${state.template ? ` · 양식 '${state.template.name}'` : ' · 양식 없음'}` : '정하지 않음'}</span>
      </div>
      <p className="ctrl-muted" style={{ margin: 0 }}>
        회사 공유 드라이브에 서비스 계정을 넣어 두면, 그 안의 시트는 시트마다 공유하지 않아도 돼요. 시트 데일리 보고·메타 잠재고객 화면에서 드라이브의 시트를 고르고, 양식으로 새 보고 시트를 만들 수 있어요.
      </p>
      {notice && <div className="ctrl-notice">{notice}</div>}
      {error && <div className="ctrl-form-error">{error}</div>}
      {!state.configured && <div className="ctrl-form-error">서버에 구글 서비스 계정이 설정되지 않아 쓸 수 없어요.</div>}
      {state.canManage && state.configured && (
        <>
          <ol className="ctrl-muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>서비스 계정이 있는 Google Cloud 프로젝트에서 Google Drive API를 사용 설정해요.</li>
            <li>Google Drive에서 공유 드라이브를 만들고, 멤버 관리에 <b>{state.serviceAccountEmail}</b> 을 콘텐츠 관리자로 추가해요.</li>
            <li>아래에서 그 드라이브를 고르고, 새 보고 시트에 쓸 양식 시트를 골라요.</li>
            <li>회사 계정(@howtom.co.kr)이 가진 보고 시트는 이 드라이브로 옮겨요. 옮겨도 주소가 같아서 다시 연결할 필요가 없어요. 개인 Gmail 계정이 가진 시트는 회사 공유 드라이브로 옮길 수 없으니, 그 자리에 두고 지금처럼 서비스 계정(과 회사 계정)에 편집자로 공유해요.</li>
          </ol>
          <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
            {drives ? (
              drives.length ? (
                <select value={driveId} onChange={e => setDriveId(e.target.value)} aria-label="공유 드라이브">
                  {drives.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              ) : <span className="ctrl-muted">서비스 계정이 멤버인 공유 드라이브가 없어요. 2번을 먼저 해 주세요.</span>
            ) : <button type="button" className="btn secondary" onClick={() => void loadDrives()} disabled={busy}>공유 드라이브 불러오기</button>}
            {drives && drives.length > 0 && <button type="button" className="btn primary" onClick={() => void saveDrive()} disabled={busy || !driveId}>이 드라이브로 정하기</button>}
            {state.drive && <button type="button" className="btn secondary" onClick={clear} disabled={busy}>설정 지우기</button>}
          </div>
          {state.drive && (
            <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
              {sheets ? (
                <>
                  <select value={templateId} onChange={e => setTemplateId(e.target.value)} aria-label="양식 시트">
                    <option value="">양식 없음(새로 만들기 끔)</option>
                    {state.template && !sheets.some(f => f.id === state.template!.id) && <option value={state.template.id}>{state.template.name}</option>}
                    {sheets.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                  <button type="button" className="btn primary" onClick={() => void saveTemplate()} disabled={busy}>양식 정하기</button>
                </>
              ) : <button type="button" className="btn secondary" onClick={() => void loadSheets()} disabled={busy}>양식 시트 고르기</button>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
