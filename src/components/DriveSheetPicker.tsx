import { useEffect, useState } from 'react';
import { FilePlus2, FolderOpen, Search } from 'lucide-react';
import { reportDriveApi, type DriveSheet, type ReportDriveState } from '../utils/reportDriveApi';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : '');

/**
 * 시트 주소 입력 칸 옆에 두는 "공유 드라이브에서 고르기"(와 선택해서 "새 보고 시트 만들기").
 * 고르거나 만들면 onPick(시트 주소)만 부릅니다. 연결은 각 화면의 원래 연결 버튼이 합니다.
 * 대표님이 설정에서 공유 드라이브를 정하지 않았으면 아무것도 보이지 않습니다.
 */
export function DriveSheetPicker({ onPick, createFor }: { onPick: (url: string, name: string) => void; createFor?: { advertiserId: string; advertiserName: string } }) {
  const [state, setState] = useState<ReportDriveState | null>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [files, setFiles] = useState<DriveSheet[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');

  useEffect(() => { reportDriveApi.state().then(setState).catch(() => setState(null)); }, []);
  useEffect(() => { setNewName(createFor ? `${createFor.advertiserName} 데일리 보고` : ''); }, [createFor?.advertiserId, createFor?.advertiserName]);

  const search = async (more = false) => {
    setBusy(true); setError('');
    try {
      const r = await reportDriveApi.sheets(q, more ? next || '' : '');
      setFiles(prev => (more && prev ? [...prev, ...r.files] : r.files));
      setNext(r.nextPageToken);
    } catch (err) { setError(err instanceof Error ? err.message : '시트를 불러오지 못했어요.'); }
    finally { setBusy(false); }
  };
  const create = async () => {
    if (!createFor) return;
    setBusy(true); setError('');
    try {
      const r = await reportDriveApi.create(createFor.advertiserId, newName);
      onPick(r.file.url, r.file.name);
      setOpen(false);
    } catch (err) { setError(err instanceof Error ? err.message : '새 보고 시트를 만들지 못했어요.'); }
    finally { setBusy(false); }
  };

  if (!state?.configured || !state.drive) return null;
  const canMake = Boolean(createFor && state.canCreate && state.template);
  return (
    <div style={{ marginTop: 8 }}>
      {!open ? (
        <button type="button" className="btn secondary" onClick={() => { setOpen(true); if (!files) void search(); }}>
          <FolderOpen size={14} /> 공유 드라이브 '{state.drive.name}'에서 고르기{canMake ? ' · 새로 만들기' : ''}
        </button>
      ) : (
        <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 10, maxWidth: 640 }}>
          <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
            <FolderOpen size={15} /><strong style={{ fontSize: 13 }}>{state.drive.name}</strong>
            <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void search(); }} placeholder="시트 이름으로 찾기" style={{ minWidth: 200 }} />
            <button type="button" className="btn secondary" onClick={() => void search()} disabled={busy}><Search size={14} /> 찾기</button>
            <button type="button" className="btn secondary" onClick={() => setOpen(false)}>닫기</button>
          </div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 6 }}>이 공유 드라이브 안의 시트는 서비스 계정에 따로 공유하지 않아도 돼요.</div>
          {error && <div className="db-settings-message bad" style={{ marginTop: 8 }}>{error}</div>}
          {files && (files.length ? (
            <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, maxHeight: 260, overflowY: 'auto' }}>
              {files.map(f => (
                <li key={f.id}>
                  <button type="button" onClick={() => { onPick(f.url, f.name); setOpen(false); }}
                    style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 8, padding: '7px 8px', border: 0, borderBottom: '1px solid #f1f5f9', background: 'transparent', cursor: 'pointer', textAlign: 'left', fontSize: 13 }}>
                    <span>{f.name}</span><span style={{ color: '#94a3b8', flexShrink: 0 }}>{fmt(f.modifiedTime)} 수정</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <div style={{ fontSize: 13, color: '#64748b', marginTop: 8 }}>{q ? '이름에 맞는 시트가 없어요.' : '이 공유 드라이브에 구글 시트가 아직 없어요.'}</div>)}
          {next && <button type="button" className="btn secondary" style={{ marginTop: 6 }} onClick={() => void search(true)} disabled={busy}>더 보기</button>}
          {canMake && (
            <div className="ops-toolbar" style={{ flexWrap: 'wrap', marginTop: 10, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
              <FilePlus2 size={15} />
              <span style={{ fontSize: 13 }}>양식 '{state.template!.name}'으로 새로 만들기</span>
              <input value={newName} onChange={e => setNewName(e.target.value)} style={{ minWidth: 220 }} aria-label="새 시트 이름" />
              <button type="button" className="btn primary" onClick={() => void create()} disabled={busy}>{busy ? '만드는 중…' : '만들기'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
