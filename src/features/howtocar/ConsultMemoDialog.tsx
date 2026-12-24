import { useEffect, useMemo, useRef } from 'react';
import { showToast } from '../../utils/saveToast';
import { buildMemo, memoText } from './consultMemo';
import { phoneText, type LeadBase } from './shared';

/** 상담 준비 메모 한 장. 가격표가 커서 shared.tsx의 MemoButton이 누를 때 불러옵니다. */
export default function ConsultMemoDialog({ lead, onClose }: { lead: LeadBase; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const memo = useMemo(() => buildMemo(lead), [lead]);
  useEffect(() => { ref.current?.showModal(); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(memoText(lead, memo)); showToast('메모를 복사했어요.'); } catch { showToast('복사하지 못했어요.', 'error'); }
  };
  return (
    <dialog ref={ref} className="hc-memo-dialog" aria-labelledby="hc-memo-title" onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current.close(); }}>
      <div className="hc-memo-body">
        <header><h2 id="hc-memo-title">{lead.name} 상담 준비</h2><a className="hc-tel" href={`tel:${lead.phone}`}>{phoneText(lead.phone)}</a></header>
        <p className="hc-memo-head">{memo.headline}</p>
        {memo.sections.map(s => (
          <section key={s.title}><h3>{s.title}</h3><dl>{s.rows.map(r => <div key={r.label}><dt>{r.label}</dt><dd>{r.text}</dd></div>)}</dl></section>
        ))}
        <section><h3>첫 통화 질문</h3><ol>{memo.questions.map(q => <li key={q}>{q}</li>)}</ol></section>
        <p className="hc-sub">{memo.basis}</p>
        <footer><button type="button" className="btn secondary" onClick={() => void copy()}>메모 복사</button><button type="button" className="btn primary" onClick={() => ref.current?.close()}>닫기</button></footer>
      </div>
    </dialog>
  );
}
