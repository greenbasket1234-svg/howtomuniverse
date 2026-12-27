import { createContext, useContext, useState } from 'react';

/** 회사 업무 화면 안인지. AppLayout이 켜 주고, 제목·칸의 긴 설명을 한 문장으로 줄이는 데 씁니다. */
export const CompanyScope = createContext(false);

/** 설명의 첫 문장과 나머지. 한 문장이면 나머지는 빈 글자 */
export function splitDescription(text: string): [string, string] {
  const m = text.match(/^(.*?[가-힣)][.!?])\s+(\S[\s\S]*)$/);
  return m ? [m[1], m[2]] : [text, ''];
}

/** 설명 문구. 회사 업무 화면에서는 첫 문장만 보이고 나머지는 '더보기'를 눌러 펼칩니다. 다른 메뉴는 예전 그대로예요. */
export function Description({ text }: { text: string }) {
  const company = useContext(CompanyScope);
  const [open, setOpen] = useState(false);
  const [first, rest] = splitDescription(text);
  if (!company || !rest) return <p>{text}</p>;
  return <p>{open ? text : first} <button type="button" className="co-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? '접기' : '더보기'}</button></p>;
}

export type BarPart = { key: string; label: string; value: number; tone: 'blue' | 'green' | 'orange' | 'purple' | 'gray'; text?: string };

/** 비율 막대 하나 */
export function StackBar({ parts, label }: { parts: BarPart[]; label: string }) {
  const shown = parts.filter(p => p.value > 0);
  return <div className="co-bar" role="img" aria-label={label}>{shown.map(p => <i key={p.key} className={p.tone} style={{ flexGrow: p.value }}/>)}</div>;
}

/** 처리율: 처리할 일이 남아 있으면 100%로 올림하지 않아요 */
export function handledPercent(total: number, waiting: number): number {
  return total > 0 ? Math.floor(((total - waiting) / total) * 100) : 0;
}

/** 요청 목록 위의 진행 요약: 처리율 → 막대 → 상태별 건수(누르면 그 상태만 보기) */
export function ProgressSummary({ parts, waitingKey, active, onPick }: { parts: BarPart[]; waitingKey: string; active: string; onPick: (key: string) => void }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return null;
  const percent = handledPercent(total, parts.find(p => p.key === waitingKey)?.value || 0);
  return <section className="co-progress">
    <div className="co-progress-head"><b className="co-big">{percent}%</b><span>처리율</span></div>
    <StackBar parts={parts} label={parts.map(p => `${p.label} ${p.value}건`).join(', ')}/>
    <div className="co-counts">{parts.map(p => <button key={p.key} type="button" className={active === p.key ? 'active' : ''} aria-pressed={active === p.key} onClick={() => onPick(active === p.key ? '' : p.key)}>
      <i className={p.tone}/>{p.label} <b>{p.value.toLocaleString('ko-KR')}</b>
    </button>)}</div>
  </section>;
}
