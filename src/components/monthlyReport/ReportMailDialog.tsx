import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../../hooks/useApi';
import { ModalPortal } from '../ModalPortal';

export type ReportMailDraft = { advertiserId: string; advertiserName: string; filename: string; blob: Blob; subject: string; text: string };
type Info = {
  enabled: boolean; from: string | null;
  contacts: { name: string; title: string | null; email: string }[];
  recent: { at: string; by: string; to: string[]; filename: string }[];
};

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(new Error('PDF를 읽지 못했어요.'));
  reader.readAsDataURL(blob);
});
const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

/** 보고서 PDF를 광고주에게 메일로 보내기 전에 받는 사람·내용·파일을 확인하는 창. 여기서 누를 때만 나갑니다. */
export function ReportMailDialog({ draft, onClose, onSent }: { draft: ReportMailDraft; onClose: () => void; onSent: (count: number) => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [extra, setExtra] = useState('');
  const [subject, setSubject] = useState(draft.subject);
  const [text, setText] = useState(draft.text);
  const [fileUrl, setFileUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<Info>(`/report-mail?advertiserId=${encodeURIComponent(draft.advertiserId)}`).then(setInfo).catch((e: Error) => setError(e.message));
  }, [draft.advertiserId]);
  useEffect(() => {
    const url = URL.createObjectURL(draft.blob);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [draft.blob]);

  const to = Array.from(new Set([...picked, ...extra.split(/[\s,;]+/)].map(v => v.trim()).filter(Boolean)));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      await apiFetch('/report-mail', { method: 'POST', body: JSON.stringify({ advertiserId: draft.advertiserId, to, subject, text, filename: draft.filename, pdf: await toBase64(draft.blob) }) });
      onSent(to.length);
    } catch (err) { setError(err instanceof Error ? err.message : '메일을 보내지 못했어요.'); setBusy(false); }
  };
  const close = () => { if (!busy) onClose(); };

  return (
    <ModalPortal onClose={close}>
      <form onSubmit={submit}>
        <div className="modal-head">
          <div><div className="modal-title">{draft.advertiserName}에게 메일로 보내기</div><div className="ctrl-muted">보내는 주소 {info?.from || '확인 중'}</div></div>
          <button type="button" className="icon-btn" aria-label="닫기" onClick={close} disabled={busy}><X size={18} /></button>
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
          <legend style={{ fontWeight: 600, marginBottom: 6 }}>받는 사람</legend>
          {info?.contacts.map(c => (
            <label key={c.email} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0' }}>
              <input type="checkbox" checked={picked.includes(c.email)} onChange={e => setPicked(p => e.target.checked ? [...p, c.email] : p.filter(v => v !== c.email))} />
              <span>{c.name}{c.title ? ` ${c.title}` : ''} · {c.email}</span>
            </label>
          ))}
          {info && info.contacts.length === 0 && <div className="ctrl-muted" style={{ marginBottom: 6 }}>이 광고주에 이메일이 있는 담당자가 없어요. 아래에 직접 입력해 주세요.</div>}
          <label className="field-label" style={{ marginTop: 6 }}><input aria-label="받는 사람 직접 입력" value={extra} onChange={e => setExtra(e.target.value)} placeholder="직접 입력 (여러 명은 쉼표로 구분)" /></label>
        </fieldset>
        <label className="field-label">제목<input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} /></label>
        <label className="field-label" style={{ marginTop: 10 }}>내용<textarea value={text} onChange={e => setText(e.target.value)} rows={7} maxLength={5000} /></label>
        <p style={{ margin: '10px 0 0' }}>첨부: <a href={fileUrl} target="_blank" rel="noreferrer">{draft.filename}</a> ({(draft.blob.size / 1024 / 1024).toFixed(1)}MB)</p>
        {info && info.recent.length > 0 && (
          <div className="ctrl-muted" style={{ marginTop: 10 }}>
            최근 보낸 기록
            {info.recent.map(r => <div key={r.at}>{kst(r.at)} · {r.by} · {r.to.join(', ')} · {r.filename}</div>)}
          </div>
        )}
        {error && <div className="ctrl-form-error" role="alert" style={{ marginTop: 10 }}>{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn secondary" onClick={close} disabled={busy}>취소</button>
          <button type="submit" className="btn primary" disabled={busy || !info?.enabled || to.length === 0}>{busy ? '보내는 중…' : to.length ? `${to.length}명에게 보내기` : '보내기'}</button>
        </div>
      </form>
    </ModalPortal>
  );
}
