import { useRef } from 'react';
import { Plus, Wand2, X } from 'lucide-react';
import type { DailyReportSettings } from '../utils/dailyReportText';
import { groupDailyItems, suggestDailyItems, TEMPLATE_TOKENS, unknownTemplateTokens, type DailyReportBreakdown } from '../utils/dailyReportTemplate';

const LEVEL_LABEL: Record<DailyReportSettings['itemLevel'], string> = { campaign: '캠페인', adgroup: '광고세트·광고그룹', ad: '소재' };

/** 데일리 보고 > 직접 쓰는 서식: 문장과 {칸}을 적고, 차종 같은 항목을 이름으로 나눕니다. */
export function DailyReportTemplateEditor({ settings, breakdown, today, onChange }: {
  settings: DailyReportSettings; breakdown: DailyReportBreakdown | null; today: string; onChange: (patch: Partial<DailyReportSettings>) => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const insert = (token: string) => {
    const el = area.current;
    const at = el?.selectionStart ?? settings.template.length;
    const end = el?.selectionEnd ?? at;
    const text = `{${token}}`;
    onChange({ template: settings.template.slice(0, at) + text + settings.template.slice(end) });
    window.requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + text.length, at + text.length); });
  };
  const names = (breakdown?.names ?? []).filter(n => !settings.hiddenChannels.includes(n.channel));
  const { groups, unmatched } = groupDailyItems(names, settings.items);
  const unknown = unknownTemplateTokens(settings.template);
  const setItem = (index: number, patch: Partial<DailyReportSettings['items'][number]>) => onChange({ items: settings.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) });

  return <>
    <label className="daily-kakao-field">서식 <small>카톡에 보낼 모양 그대로 적고, 숫자가 들어갈 자리에 아래 칸을 넣어요</small>
      <textarea ref={area} rows={Math.min(26, Math.max(12, settings.template.split('\n').length + 1))} maxLength={3000} value={settings.template} onChange={e => onChange({ template: e.target.value })}/></label>
    {unknown.length > 0 && <p className="daily-kakao-hint">모르는 칸이 있어요: {unknown.map(t => `{${t}}`).join(', ')}. 아래 목록에 있는 이름으로 적어 주세요.</p>}
    <details className="daily-kakao-tokens"><summary>넣을 수 있는 칸 보기</summary>
      {TEMPLATE_TOKENS.map(g => <div key={g.title}><b>{g.title}</b><div className="ctrl-chip-row">{g.tokens.map(t => <button key={t} type="button" className="ctrl-chip" onClick={() => insert(t)}>{t}</button>)}</div></div>)}
    </details>
    <label className="daily-kakao-field daily-kakao-short">누적 시작일 <small>비우면 이번 달 1일부터예요</small>
      <input type="date" value={settings.cumulativeFrom} max={today} onChange={e => onChange({ cumulativeFrom: e.target.value })}/></label>
    <div>
      <b>항목 나누기 <small>차종·상품·지점처럼 이름으로 나눠 보고할 때 써요</small></b>
      <div className="daily-kakao-items">
        <label>나누는 기준 <select value={settings.itemLevel} onChange={e => onChange({ itemLevel: e.target.value as DailyReportSettings['itemLevel'] })}>
          {(Object.keys(LEVEL_LABEL) as DailyReportSettings['itemLevel'][]).map(k => <option key={k} value={k}>{LEVEL_LABEL[k]} 이름</option>)}
        </select></label>
        {settings.items.map((item, i) => <div key={i} className="daily-kakao-item">
          <input value={item.label} maxLength={40} placeholder="항목 이름 (예: 벤츠)" aria-label={`항목 ${i + 1} 이름`} onChange={e => setItem(i, { label: e.target.value })}/>
          <input value={item.keywords} maxLength={200} placeholder={`이름에 든 글자 (비우면 "${item.label || '항목 이름'}")`} aria-label={`항목 ${i + 1} 찾을 글자`} onChange={e => setItem(i, { keywords: e.target.value })}/>
          <span className="ctrl-muted">{groups.find(g => g.label === item.label.trim())?.names.length ?? 0}개</span>
          <button type="button" className="icon-btn" aria-label={`${item.label || `항목 ${i + 1}`} 빼기`} onClick={() => onChange({ items: settings.items.filter((_, x) => x !== i) })}><X size={15}/></button>
        </div>)}
        <div className="ctrl-chip-row">
          <button type="button" className="btn secondary" onClick={() => onChange({ items: [...settings.items, { label: '', keywords: '' }] })}><Plus size={15}/> 항목 추가</button>
          <button type="button" className="btn secondary" disabled={!names.length} onClick={() => onChange({ items: suggestDailyItems(names) })}><Wand2 size={15}/> 이름에서 자동으로 만들기</button>
        </div>
        {unmatched.length > 0 && <p className="ctrl-muted">항목에 안 들어간 {LEVEL_LABEL[settings.itemLevel]}: {unmatched.slice(0, 12).map(n => n.name || '(이름 없음)').join(', ')}{unmatched.length > 12 ? ` 외 ${unmatched.length - 12}개` : ''}</p>}
      </div>
    </div>
  </>;
}
