import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Settings2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ModalPortal } from '../components/ModalPortal';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel } from './ControlUi';
import { checkKey, REPORT_CHECK_SOURCE_LABEL, reportChecksApi, shiftMonth, visibleDates, type ReportCheck, type ReportCheckColumn, type ReportCheckView } from './reportChecksApi';

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}
function monthTitle(month: string) {
  const [y, m] = month.split('-').map(Number);
  return `${y}년 ${m}월`;
}
function dayTitle(date: string, weekdayLabel: string) {
  const [, m, d] = date.split('-').map(Number);
  return `${m}월 ${d}일 (${weekdayLabel})`;
}
function checkTitle(c: ReportCheck) {
  const when = c.checkedAt ? new Date(c.checkedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return [REPORT_CHECK_SOURCE_LABEL[c.source], c.checkedBy, when].filter(Boolean).join(' · ');
}

/** 업무 > 보고 체크: 날짜 × 광고주 일일 보고 체크표. 데일리 보고(카톡)를 완료하거나 시트 데일리 보고를 보내면 그날 칸이 자동으로 체크됩니다. */
export function ReportChecksPage() {
  const [month, setMonth] = useState('');
  const [view, setView] = useState<ReportCheckView | null>(null);
  const [error, setError] = useState('');
  const [showWeekends, setShowWeekends] = useState(false);
  const [busyCell, setBusyCell] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [memoDraft, setMemoDraft] = useState<Record<string, string>>({});

  const load = useCallback(async (m: string) => {
    setError('');
    try {
      const v = await reportChecksApi.get(m);
      setView(v);
      setMemoDraft({});
      if (!m) setMonth(v.month);
    } catch (err) { setError(errorText(err, '보고 체크를 불러오지 못했어요.')); }
  }, []);
  useEffect(() => { void load(month); }, [load, month]);

  const checkMap = useMemo(() => {
    const map = new Map<string, ReportCheck>();
    for (const c of view?.checks ?? []) map.set(checkKey(c.advertiserId, c.date), c);
    return map;
  }, [view]);
  const rows = useMemo(() => (view ? visibleDates(view, showWeekends) : []), [view, showWeekends]);
  const thisMonth = view ? view.today.slice(0, 7) : '';
  const remainingToday = useMemo(() => (view ? view.columns.filter(c => c.included && !checkMap.has(checkKey(c.id, view.today))) : []), [view, checkMap]);

  const toggle = async (col: ReportCheckColumn, date: string) => {
    if (!view) return;
    const key = checkKey(col.id, date);
    const checked = !checkMap.has(key);
    setBusyCell(key);
    // 바로 보이게 먼저 바꾸고, 실패하면 다시 읽습니다.
    setView(v => v && {
      ...v,
      checks: checked ? [...v.checks, { advertiserId: col.id, date, source: 'manual', checkedBy: '나', checkedAt: new Date().toISOString() }] : v.checks.filter(c => checkKey(c.advertiserId, c.date) !== key),
    });
    try { await reportChecksApi.setCell(col.id, date, checked); }
    catch (err) { setError(errorText(err, '체크를 저장하지 못했어요.')); }
    finally { setBusyCell(''); void load(view.month); }
  };

  const saveMemo = async (date: string) => {
    if (!view || memoDraft[date] === undefined) return;
    const next = memoDraft[date];
    if (next === (view.memos[date] || '')) return;
    try {
      const r = await reportChecksApi.setMemo(date, next);
      setView(v => v && { ...v, memos: { ...v.memos, [date]: r.memo } });
    } catch (err) { setError(errorText(err, '비고를 저장하지 못했어요.')); }
  };

  return <div className="ctrl-page report-checks">
    <PageHeader title="보고 체크" description="광고주별 일일 보고를 날짜마다 체크해요. 데일리 보고에서 '보고 완료'를 누르거나 시트 데일리 보고를 보내면 오늘 칸이 자동으로 체크되고, 다른 방법으로 보고한 광고주는 칸을 눌러 체크해요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {view && <div className="report-checks-today card">
      <div>
        <span>오늘 보고</span>
        <strong>{view.todaySummary.total ? `${view.todaySummary.done} / ${view.todaySummary.total}` : '-'}</strong>
      </div>
      <p>{!view.todaySummary.total ? '체크표에 넣은 광고주가 아직 없어요.'
        : remainingToday.length ? <>남은 광고주: {remainingToday.map((c, i) => <span key={c.id}>{i > 0 && ', '}<Link to={`/daily-report?advertiserId=${c.id}`} title="데일리 보고 쓰기">{c.name}</Link></span>)}</>
        : '오늘 보고를 모두 마쳤어요.'}</p>
    </div>}
    <ControlPanel
      title={view ? monthTitle(view.month) : '보고 체크'}
      description="칸에 마우스를 올리면 누가 언제 체크했는지 보여요. '카톡'·'시트'라고 적힌 칸은 보고하면서 자동 체크된 칸이에요."
      actions={<>
        <button type="button" className="btn secondary" aria-label="이전 달" onClick={() => view && setMonth(shiftMonth(view.month, -1))}><ChevronLeft size={15}/></button>
        {view && view.month !== thisMonth && <button type="button" className="btn secondary" onClick={() => setMonth(thisMonth)}>이번 달</button>}
        <button type="button" className="btn secondary" aria-label="다음 달" disabled={!view || view.month >= thisMonth} onClick={() => view && setMonth(shiftMonth(view.month, 1))}><ChevronRight size={15}/></button>
        <label className="ad-ledger-toggle"><input type="checkbox" checked={showWeekends} onChange={e => setShowWeekends(e.target.checked)}/> 주말 보기</label>
        {view?.canChooseAdvertisers && <button type="button" className="btn secondary" onClick={() => setChoosing(true)}><Settings2 size={15}/> 광고주 고르기</button>}
      </>}
    >
      {!view && !error && <ControlEmpty>불러오는 중...</ControlEmpty>}
      {view && !view.columns.length && <ControlEmpty>
        체크표에 넣을 광고주가 아직 없어요. {view.canChooseAdvertisers ? '광고주 고르기에서 매일 보고하는 광고주를 골라 주세요. ' : ''}
        <Link to="/daily-report">데일리 보고</Link>를 완료하면 그 광고주도 자동으로 들어와요.
      </ControlEmpty>}
      {view && view.columns.length > 0 && <div className="ctrl-table-wrap report-checks-wrap" data-no-universal-filter>
        <table className="ctrl-table report-checks-table">
          <thead><tr>
            <th className="report-checks-date">날짜</th>
            {view.columns.map(c => <th key={c.id} title={c.included ? c.name : `${c.name} (체크표에서 뺀 광고주, 이 달 기록만 보여요)`} className={c.included ? '' : 'excluded'}>{c.name}</th>)}
            <th className="report-checks-memo">비고</th>
          </tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={view.columns.length + 2}><span className="ctrl-muted">이 달에 보여줄 날짜가 없어요.</span></td></tr>}
            {rows.map(d => {
              const isToday = d.date === view.today;
              return <tr key={d.date} className={`${isToday ? 'today' : ''}${d.weekend ? ' weekend' : ''}`}>
                <th className="report-checks-date" scope="row">{dayTitle(d.date, d.weekdayLabel)}{isToday && <em>오늘</em>}</th>
                {view.columns.map(c => {
                  const key = checkKey(c.id, d.date);
                  const check = checkMap.get(key);
                  return <td key={c.id} className="report-checks-cell" title={check ? checkTitle(check) : '눌러서 체크'}>
                    <label>
                      <input type="checkbox" checked={Boolean(check)} disabled={busyCell === key} onChange={() => void toggle(c, d.date)} aria-label={`${c.name} ${dayTitle(d.date, d.weekdayLabel)} 보고`}/>
                      {check?.source === 'sheet' && <span className="report-checks-sheet">시트</span>}
                      {check?.source === 'kakao' && <span className="report-checks-sheet kakao">카톡</span>}
                      {check?.source === 'report' && <span className="report-checks-sheet">확정</span>}
                    </label>
                  </td>;
                })}
                <td className="report-checks-memo">
                  <input
                    value={memoDraft[d.date] ?? view.memos[d.date] ?? ''}
                    maxLength={300}
                    placeholder=""
                    onChange={e => setMemoDraft(m => ({ ...m, [d.date]: e.target.value }))}
                    onBlur={() => void saveMemo(d.date)}
                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    aria-label={`${dayTitle(d.date, d.weekdayLabel)} 비고`}
                  />
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>}
    </ControlPanel>
    {choosing && view && <ChooseAdvertisers view={view} onClose={() => setChoosing(false)} onSaved={() => { setChoosing(false); void load(view.month); }}/>}
  </div>;
}

function ChooseAdvertisers({ view, onClose, onSaved }: { view: ReportCheckView; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState(() => new Set(view.allAdvertisers.filter(a => a.included).map(a => a.id)));
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const list = view.allAdvertisers.filter(a => !query.trim() || a.name.toLowerCase().includes(query.trim().toLowerCase()));
  const flip = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const save = async () => {
    setSaving(true); setError('');
    try { await reportChecksApi.setAdvertisers([...picked]); onSaved(); }
    catch (err) { setError(errorText(err, '저장하지 못했어요.')); setSaving(false); }
  };
  return <ModalPortal onClose={onClose}>
    <div>
      <div className="modal-head"><div><h3>체크표에 넣을 광고주</h3><p>매일 보고하는 광고주를 골라 주세요. 빼도 이미 체크한 기록은 그 달 표에 남아요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="ad-ledger-filters"><input value={query} onChange={e => setQuery(e.target.value)} placeholder="광고주 찾기"/><span className="ctrl-muted">{picked.size}곳 골랐어요</span></div>
      <div className="ctrl-check-list ctrl-scroll-list">
        {list.map(a => <label key={a.id}><input type="checkbox" checked={picked.has(a.id)} onChange={() => flip(a.id)}/><span>{a.name}</span></label>)}
        {!list.length && <ControlEmpty>맞는 광고주가 없어요.</ControlEmpty>}
      </div>
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>취소</button><button type="button" className="btn primary" disabled={saving} onClick={() => void save()}>{saving ? '저장 중…' : '저장'}</button></div>
    </div>
  </ModalPortal>;
}
