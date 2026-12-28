import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell, BellOff, Check, Download, EyeOff, FileArchive, LogOut, Paperclip, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { readBoardBackupPosts, type BoardPost } from './adRequestsApi';
import { pushState, sendTestPush, turnOffPush, turnOnPush, type PushState } from '../utils/webPush';
import { PageHeader } from '../components/PageHeader';
import { ProgressSummary } from './CompanyUi';
import { ModalPortal } from '../components/ModalPortal';
import { useAuth } from '../context/AuthContext';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { LeaveCalendarPanel } from './LeaveCalendarPanel';
import {
  ATTENDANCE_STATUS_LABEL, EXPENSE_COMPANY_LABEL, EXPENSE_STATUS_LABEL, LEAVE_KIND_LABEL, LEAVE_STATUS_LABEL, fileToAttachment, hrApi, kstTime, kstToday,
  minutesText, notifyHrChanged, wonText, workedMin,
  type Attendance, type AttendanceStatus, type Expense, type ExpenseCompany, type ExpenseInput, type HrHistory, type HrImportPreview, type HrMe, type HiddenLeavePerson, type Leave, type LeaveInput, type LeaveTotal,
} from './hrApi';

const errorText = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);
const STATUS_TONE = { requested: 'warning', done: 'success', approved: 'success', rejected: 'danger' } as const;
const ATT_TONE: Record<AttendanceStatus, 'success' | 'warning' | 'danger' | 'info' | 'neutral'> = { in: 'info', done: 'success', no_out: 'warning', outside: 'neutral', out_only: 'warning' };

// ---------------- 지출요청 ----------------
const PAGE = 50;
const LEAVE_RECENT = 10;
const emptyExpense = (company: ExpenseCompany): ExpenseInput => ({ company, title: '', amount: '', dueOn: '', payee: '', detail: '', attachments: [] });

/** 업무 > 지출요청: 직원이 올리고 인사 담당이 완료·반려 */
export function ExpensesPage({ company }: { company?: ExpenseCompany }) {
  const [items, setItems] = useState<Expense[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [me, setMe] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<ExpenseInput | null>(null);
  const [status, setStatus] = useState<'' | 'requested' | 'done' | 'rejected'>('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  // 네이버웍스 알림 링크(?open=요청 id)로 들어오면 그 요청을 펼치고 그 줄로 옮겨요
  const [params, setParams] = useSearchParams();
  const openId = params.get('open') || '';
  const [target, setTarget] = useState('');
  const [scrollTo, setScrollTo] = useState('');
  const load = useCallback(async () => {
    try { const r = await hrApi.expenses(company); setItems(r.items); setCanManage(r.canManage); setMe(r.me); }
    catch (e) { setError(errorText(e, '불러오지 못했어요.')); }
  }, [company]);
  useEffect(() => { void load(); }, [load]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (items ?? []).filter(x => (!status || x.status === status)
      && (!needle || [x.title, x.payee, x.detail, x.requestedBy, x.requestedOn].some(v => String(v || '').toLowerCase().includes(needle))));
  }, [items, status, query]);
  useEffect(() => { setLimit(PAGE); }, [status, query, company]);
  useEffect(() => {
    if (!openId || items === null) return;
    const index = items.findIndex(x => x.id === openId);
    setParams(prev => { const next = new URLSearchParams(prev); next.delete('open'); return next; }, { replace: true });
    if (index < 0) { setNotice('알림의 지출요청을 찾지 못했어요. 지워졌거나 볼 수 없는 요청이에요.'); return; }
    setStatus(''); setQuery('');
    setOpen(o => new Set(o).add(openId));
    setTarget(openId); setScrollTo(openId);
  }, [openId, items, setParams]);
  useEffect(() => {
    if (!scrollTo) return;
    const index = filtered.findIndex(x => x.id === scrollTo);
    if (index >= limit) { setLimit(Math.ceil((index + 1) / PAGE) * PAGE); return; }
    const t = window.setTimeout(() => { document.getElementById(`expense-${scrollTo}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setScrollTo(''); }, 50);
    return () => window.clearTimeout(t);
  }, [scrollTo, limit, filtered]);
  const shown = filtered.slice(0, limit);
  const countOf = (s: Expense['status']) => (items ?? []).filter(x => x.status === s).length;
  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError(''); setNotice('');
    try { await fn(); setNotice(message); notifyHrChanged(); await load(); } catch (e) { setError(errorText(e, '처리하지 못했어요.')); }
  };
  const reject = (x: Expense) => {
    const reason = window.prompt(`"${x.title}" 반려 사유를 적어 주세요.`);
    if (reason && reason.trim()) void act(() => hrApi.handleExpense(x.id, 'rejected', { reason: reason.trim() }), '반려했어요.');
  };
  const done = (x: Expense) => {
    const memo = window.prompt(`"${x.title}"을(를) 완료로 할게요. 남길 말이 있으면 적어 주세요(없으면 비워 두세요).`, '');
    if (memo !== null) void act(() => hrApi.handleExpense(x.id, 'done', { memo }), '완료로 했어요.');
  };
  return <div className="ctrl-page ad-ledger hr" data-no-action-modal>
    <PageHeader title="지출요청" description={canManage ? '직원이 올린 지출요청을 완료하거나 반려해요. 처리를 기다리는 요청이 위에 와요.' : '회사 돈이 나가야 할 일을 올리면 인사 담당이 완료하거나 반려해요. 내가 올린 요청만 보여요.'}/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {notice && <div className="ctrl-notice">{notice}</div>}
    {items !== null && <PushToggle manager={canManage}/>}
    <ProgressSummary waitingKey="requested" active={status} onPick={key => setStatus(key as typeof status)} parts={[
      { key: 'requested', label: EXPENSE_STATUS_LABEL.requested, value: countOf('requested'), tone: 'orange' },
      { key: 'done', label: EXPENSE_STATUS_LABEL.done, value: countOf('done'), tone: 'purple' },
      { key: 'rejected', label: EXPENSE_STATUS_LABEL.rejected, value: countOf('rejected'), tone: 'gray' },
    ]}/>
    <div className="ad-ledger-filters">
      <button type="button" className="btn primary" onClick={() => setForm(emptyExpense(company || 'howtom'))}><Plus size={15}/> 지출요청 올리기</button>
      <select value={status} onChange={e => setStatus(e.target.value as typeof status)} aria-label="상태"><option value="">모든 상태</option>{Object.entries(EXPENSE_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="제목·받는 곳·올린 사람 찾기" aria-label="찾기"/>
      {canManage && <button type="button" className="btn secondary" onClick={() => setImporting(true)}><FileArchive size={15}/> 네이버웍스에서 가져오기</button>}
      {canManage && <ExpenseNaverWorksAlert onMessage={m => { setError(''); setNotice(m); }} onError={setError}/>}
      {items !== null && <span className="ctrl-muted">{filtered.length.toLocaleString('ko-KR')}건</span>}
    </div>
    {items === null ? <ControlEmpty>불러오는 중...</ControlEmpty> : !shown.length ? <ControlEmpty>지출요청이 없어요.</ControlEmpty> :
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide ad-ledger-table">
        <thead><tr><th>상태</th><th>회사</th><th>내용</th><th>금액</th><th>지급일</th><th>받는 곳</th><th>올린 사람</th><th>처리</th><th/></tr></thead>
        <tbody>{shown.map(x => <tr key={x.id} id={`expense-${x.id}`} className={x.id === target ? 'hr-target' : undefined}>
          <td><ControlStatus tone={STATUS_TONE[x.status]}>{EXPENSE_STATUS_LABEL[x.status]}</ControlStatus></td>
          <td>{EXPENSE_COMPANY_LABEL[x.company]}</td>
          <td className="hr-expense-title"><b>{x.title}</b>{x.detail && <span className={`ctrl-cell-sub hr-pre${open.has(x.id) ? '' : ' hr-clamp'}`} onClick={() => setOpen(o => { const n = new Set(o); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n; })} title={open.has(x.id) ? '' : '눌러서 펼치기'}>{x.detail}</span>}
            {x.attachments.map(a => <button key={a.id} type="button" className="hr-file" onClick={() => void hrApi.download(`/hr/expenses/${x.id}/attachments/${a.id}`, a.name).catch(e => setError(errorText(e, '내려받지 못했어요.')))}><Paperclip size={12}/> {a.name}</button>)}</td>
          <td>{wonText(x.amount)}</td><td>{x.dueOn}</td><td className="hr-pre">{x.payee}</td>
          <td>{x.requestedBy}<span className="ctrl-cell-sub">{x.requestedOn}</span></td>
          <td>{x.status === 'rejected' ? <span className="ctrl-cell-sub">반려: {x.rejectReason}</span> : x.status === 'done' ? <span className="ctrl-cell-sub">{x.handledBy}{x.handlerMemo ? ` · ${x.handlerMemo}` : ''}</span> : ''}</td>
          <td><div className="ctrl-row-actions">
            {canManage && x.status === 'requested' && <><button type="button" className="btn primary mini" onClick={() => done(x)}><Check size={13}/> 완료</button><button type="button" className="btn secondary mini" onClick={() => reject(x)}><X size={13}/> 반려</button></>}
            {canManage && x.status !== 'requested' && <button type="button" className="icon-btn" title="다시 요청됨으로" aria-label="다시 요청됨으로" onClick={() => void act(() => hrApi.handleExpense(x.id, 'reopen'), '다시 요청됨으로 돌렸어요.')}><RotateCcw size={14}/></button>}
            {(canManage || (x.requestedByKey === me && x.status === 'requested')) && <button type="button" className="icon-btn danger" title="지우기" aria-label="지우기" onClick={() => { if (window.confirm(`"${x.title}" 요청을 지울까요?`)) void act(() => hrApi.deleteExpense(x.id), '지웠어요.'); }}><Trash2 size={14}/></button>}
          </div></td>
        </tr>)}</tbody></table></div>}
    {filtered.length > shown.length && <div className="hr-more"><button type="button" className="btn secondary" onClick={() => setLimit(n => n + PAGE)}>더 보기 ({(filtered.length - shown.length).toLocaleString('ko-KR')}건 남음)</button></div>}
    {importing && <HrImportModal onClose={() => setImporting(false)} onDone={async message => { setImporting(false); setNotice(message); notifyHrChanged(); await load(); }}/>}
    {form && <ExpenseModal initial={form} onClose={() => setForm(null)} onSaved={async () => { setForm(null); setNotice('지출요청을 올렸어요.'); notifyHrChanged(); await load(); }}/>}
  </div>;
}

/** 지출요청 네이버웍스 대화방 알림: 설정 상태 + 시험 보내기(인사 담당) */
function ExpenseNaverWorksAlert({ onMessage, onError }: { onMessage: (m: string) => void; onError: (m: string) => void }) {
  const [state, setState] = useState<{ ready: boolean; missing: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { hrApi.naverWorks().then(setState).catch(() => setState(null)); }, []);
  if (!state) return null;
  const test = async () => {
    setBusy(true);
    try {
      const r = await hrApi.naverWorksTest();
      if (r.ok) onMessage('네이버웍스 지출요청 대화방에 시험 알림을 보냈어요.');
      else onError(`네이버웍스 설정값이 아직 없어요: ${(r.missing || []).join(', ')}`);
    } catch (e) { onError(errorText(e, '보내지 못했어요.')); } finally { setBusy(false); }
  };
  return <button type="button" className="btn secondary" disabled={busy} title={state.ready ? '새 지출요청이 올라오면 네이버웍스 대화방에 알려요' : `설정값 필요: ${state.missing.join(', ')}`} onClick={() => void test()}>
    {state.ready ? '네이버웍스 알림 시험' : '네이버웍스 알림 꺼짐'}</button>;
}

function ExpenseModal({ initial, onClose, onSaved }: { initial: ExpenseInput; onClose: () => void; onSaved: () => Promise<void> }) {
  const [v, setV] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (files.length > 5) { setError('첨부는 5개까지예요.'); return; }
    if (files.some(f => f.size > 5 * 1024 * 1024)) { setError('파일 하나는 5MB까지예요.'); return; }
    if (files.reduce((t, f) => t + f.size, 0) > 10 * 1024 * 1024) { setError('첨부는 모두 합쳐 10MB까지예요.'); return; }
    setBusy(true); setError('');
    try { await hrApi.createExpense({ ...v, attachments: await Promise.all(files.map(fileToAttachment)) }); await onSaved(); }
    catch (e) { setError(errorText(e, '올리지 못했어요.')); setBusy(false); }
  };
  return <ModalPortal onClose={onClose} wide><form className="ad-ledger-modal" onSubmit={submit} data-no-action-modal>
    <div className="modal-head"><div><h3>지출요청 올리기</h3><p>인사 담당이 확인하고 완료하거나 반려해요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="ctrl-form-grid">
      <label>회사<select value={v.company} onChange={e => setV({ ...v, company: e.target.value as ExpenseCompany })}>{Object.entries(EXPENSE_COMPANY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>금액(원)<input value={v.amount} inputMode="numeric" onChange={e => setV({ ...v, amount: e.target.value })} placeholder="예: 330,000"/></label>
      <label className="ad-ledger-wide">무엇에 쓰나요<input value={v.title} onChange={e => setV({ ...v, title: e.target.value })} placeholder="예: 도메인 연장비용 입금 요청" required/></label>
      <label>지급일<input type="date" value={v.dueOn} onChange={e => setV({ ...v, dueOn: e.target.value })}/></label>
      <label>받는 곳(은행·계좌·예금주)<input value={v.payee} onChange={e => setV({ ...v, payee: e.target.value })}/></label>
      <label className="ad-ledger-wide">자세한 내용<textarea rows={4} value={v.detail} onChange={e => setV({ ...v, detail: e.target.value })}/></label>
      <label className="ad-ledger-wide">첨부(견적서·청구서 등, 5개·10MB까지)<input type="file" multiple onChange={e => setFiles([...(e.target.files || [])])}/></label>
    </div>
    <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose} disabled={busy}>닫기</button><button type="submit" className="btn primary" disabled={busy}>{busy ? '올리는 중…' : '올리기'}</button></div>
  </form></ModalPortal>;
}

// ---------------- 근태관리: 출퇴근 ----------------
function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** 오늘 내 출퇴근과 퇴근 버튼 */
export function MyAttendanceCard({ me, onChanged }: { me: HrMe; onChanged: () => Promise<void> }) {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = me.today;
  const checkOut = async (leave: boolean) => {
    setBusy(true); setError('');
    try { await hrApi.checkOut(); if (leave) { logout(); return; } await onChanged(); }
    catch (e) { setError(errorText(e, '퇴근을 남기지 못했어요.')); }
    finally { setBusy(false); }
  };
  return <ControlPanel title={`오늘 내 근태 · ${me.name}`} description={!me.officeConfigured ? '사무실 IP가 아직 등록되지 않아 출근이 남지 않아요. 인사 담당이 근태관리 > 사무실 IP에서 등록해 주세요.' : me.inOffice ? '지금 사무실에서 접속 중이에요.' : `지금 사무실 밖에서 접속 중이에요(IP ${me.myIp}). 사무실 밖 접속은 출근으로 치지 않아요.`}
    actions={<><button type="button" className="btn secondary" disabled={busy} onClick={() => void checkOut(false)}>퇴근 기록</button><button type="button" className="btn primary" disabled={busy} onClick={() => void checkOut(true)}><LogOut size={15}/> 퇴근하고 나가기</button></>}>
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="settle-kpis">
      <div><span>출근</span><b>{t?.checkInAt ? kstTime(t.checkInAt) : '-'}</b></div>
      <div><span>퇴근</span><b>{t?.checkOutAt ? kstTime(t.checkOutAt) : '-'}</b></div>
      <div><span>처음 접속</span><b>{t?.firstSeenAt ? kstTime(t.firstSeenAt) : '-'}</b></div>
      <div><span>상태</span><b>{t ? ATTENDANCE_STATUS_LABEL[t.status] : '-'}</b></div>
    </div>
  </ControlPanel>;
}

/** 업무 > 근태관리 > 출퇴근 */
export function AttendancePage() {
  const [me, setMe] = useState<HrMe | null>(null);
  const [month, setMonth] = useState(kstToday().slice(0, 7));
  const [items, setItems] = useState<Attendance[] | null>(null);
  const [person, setPerson] = useState('');
  const [error, setError] = useState('');
  const loadMe = useCallback(async () => { try { setMe(await hrApi.me()); } catch (e) { setError(errorText(e, '불러오지 못했어요.')); } }, []);
  const load = useCallback(async () => {
    const { from, to } = monthRange(month);
    try { setItems((await hrApi.attendance(from, to)).items); } catch (e) { setError(errorText(e, '불러오지 못했어요.')); }
  }, [month]);
  useEffect(() => { void loadMe(); }, [loadMe]);
  useEffect(() => { void load(); }, [load]);
  const people = useMemo(() => [...new Map((items ?? []).map(a => [a.userKey, a.userName])).entries()], [items]);
  const shown = (items ?? []).filter(a => !person || a.userKey === person);
  const { from, to } = monthRange(month);
  return <div className="ctrl-page ad-ledger hr" data-no-action-modal>
    <PageHeader title="출퇴근" description="사무실 IP에서 그날 처음 유니버스를 쓴 시각이 출근, 퇴근 버튼을 누른 시각이 퇴근이에요. 퇴근 버튼을 안 누른 날은 '퇴근 미기록'과 마지막으로 쓴 시각을 보여줘요. 기록은 고칠 수 없어요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {me && <PushToggle manager={me.canManage}/>}
    {me && <MyAttendanceCard me={me} onChanged={async () => { await loadMe(); await load(); }}/>}
    <ControlPanel title={me?.canManage ? '직원 출퇴근' : '내 출퇴근'} actions={<>
      <input type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="달" className="hr-month"/>
      {me?.canManage && <select value={person} onChange={e => setPerson(e.target.value)} aria-label="사람"><option value="">모든 사람</option>{people.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}
      {me?.canManage && <button type="button" className="btn secondary" onClick={() => void hrApi.download(`/hr/attendance/export?from=${from}&to=${to}`, `출퇴근_${month}.xlsx`).catch(e => setError(errorText(e, '내려받지 못했어요.')))}><Download size={15}/> 엑셀</button>}
    </>}>
      {items === null ? <ControlEmpty>불러오는 중...</ControlEmpty> : !shown.length ? <ControlEmpty>이 달 기록이 없어요.</ControlEmpty> :
        <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide ad-ledger-table">
          <thead><tr><th>날짜</th><th>이름</th><th>상태</th><th>출근</th><th>퇴근</th><th>근무</th><th>처음 접속</th><th>마지막 사용</th></tr></thead>
          <tbody>{shown.map(a => <tr key={`${a.userKey}-${a.workDate}`}>
            <td>{a.workDate}</td><td>{a.userName}</td>
            <td><ControlStatus tone={ATT_TONE[a.status]}>{ATTENDANCE_STATUS_LABEL[a.status]}</ControlStatus></td>
            <td>{kstTime(a.checkInAt)}<span className="ctrl-cell-sub">{a.checkInIp}</span></td>
            <td>{kstTime(a.checkOutAt)}<span className="ctrl-cell-sub">{a.checkOutIp}</span></td>
            <td>{minutesText(workedMin(a))}</td>
            <td>{kstTime(a.firstSeenAt)}<span className="ctrl-cell-sub">{a.firstSeenIp}</span></td>
            <td>{kstTime(a.lastSeenAt)}<span className="ctrl-cell-sub">{a.lastSeenIp}</span></td>
          </tr>)}</tbody></table></div>}
    </ControlPanel>
  </div>;
}

const dayText = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}일`;

/** 직원: 내 받은 연차·쓴 연차·남은 연차 */
function MyLeaveSummary({ total }: { total?: LeaveTotal }) {
  if (!total) return <ControlEmpty>아직 기록이 없어요.</ControlEmpty>;
  return <div className="hr-leave-summary">
    <div><span>받은 연차</span><b>{total.allotted === null ? '-' : dayText(total.allotted)}</b></div>
    <div><span>쓴 연차</span><b>{dayText(total.days)}</b></div>
    {total.pending > 0 && <div><span>승인 대기</span><b>{dayText(total.pending)}</b></div>}
    <div><span>남은 연차</span><b className={total.remaining !== null && total.remaining < 0 ? 'hr-neg' : ''}>{total.remaining === null ? '-' : dayText(total.remaining)}</b></div>
    {total.allotted === null && <p className="ctrl-muted">받은 연차 개수는 인사 담당이 넣으면 보여요.</p>}
  </div>;
}

/** 인사 담당: 사람마다 받은 연차를 넣으면 승인된 연차·반차가 빠져 남은 연차가 보여요 */
function LeaveTotalsTable({ year, totals, hiddenPeople, onHide, onSaved, onError }: { year: string; totals: LeaveTotal[]; hiddenPeople: HiddenLeavePerson[]; onHide: (p: HiddenLeavePerson, hidden: boolean) => void; onSaved: (message: string) => Promise<void>; onError: (m: string) => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  useEffect(() => { setDraft({}); }, [year, totals]);
  const hiddenNote = hiddenPeople.length > 0 && <details className="ctrl-muted hr-hidden-people"><summary>숨긴 퇴사자 {hiddenPeople.length}명</summary>
    {hiddenPeople.map(p => <div key={p.personKey}>{p.userName} <button type="button" className="btn secondary mini" onClick={() => onHide(p, false)}>다시 보이기</button></div>)}
  </details>;
  if (!totals.length) return <><ControlEmpty>아직 기록이 없어요.</ControlEmpty>{hiddenNote}</>;
  const value = (t: LeaveTotal) => draft[t.personKey] ?? (t.allotted === null ? '' : String(t.allotted));
  const changed = (t: LeaveTotal) => draft[t.personKey] !== undefined && draft[t.personKey] !== (t.allotted === null ? '' : String(t.allotted));
  const save = async (t: LeaveTotal) => {
    setBusy(t.personKey);
    try {
      await hrApi.saveAllotment({ year, personKey: t.personKey, userName: t.userName, days: value(t).trim() });
      await onSaved(value(t).trim() ? `${t.userName}님 ${year}년 받은 연차를 ${value(t).trim()}일로 저장했어요.` : `${t.userName}님 받은 연차를 지웠어요.`);
    } catch (e) { onError(errorText(e, '저장하지 못했어요.')); }
    finally { setBusy(''); }
  };
  return <>
    <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table ad-ledger-table hr-allot">
      <thead><tr><th>이름</th><th>받은 연차</th><th>쓴 연차</th><th>승인 대기</th><th>남은 연차</th><th/></tr></thead>
      <tbody>{totals.map(t => <tr key={t.personKey}>
        <td>{t.userName}{t.title && <span className="ctrl-cell-sub">{t.title}</span>}{!t.userKey && <span className="ctrl-cell-sub">계정 없음(옛 글)</span>}</td>
        <td><form className="hr-allot-form" onSubmit={e => { e.preventDefault(); void save(t); }}>
          <input type="number" min={0} max={60} step={0.5} value={value(t)} placeholder="일수" aria-label={`${t.userName} 받은 연차`} onChange={e => setDraft(d => ({ ...d, [t.personKey]: e.target.value }))}/>
          {changed(t) && <button type="submit" className="btn primary mini" disabled={busy === t.personKey}>저장</button>}
        </form></td>
        <td>{dayText(t.days)}{t.count ? <span className="ctrl-cell-sub">{t.count}번</span> : null}</td>
        <td>{t.pending ? dayText(t.pending) : ''}</td>
        <td><b className={t.remaining !== null && t.remaining < 0 ? 'hr-neg' : ''}>{t.remaining === null ? '-' : dayText(t.remaining)}</b></td>
        <td>{t.canHide && <button type="button" className="icon-btn" title="퇴사자 숨기기" aria-label={`${t.userName} 숨기기`} onClick={() => { if (window.confirm(`${t.userName}님을 연차 표와 연차 요청에서 숨길까요? 기록은 지워지지 않고, 언제든 다시 보이게 할 수 있어요.`)) onHide(t, true); }}><EyeOff size={14}/></button>}</td>
      </tr>)}</tbody></table></div>
    <p className="ctrl-muted">받은 연차를 넣으면 그해 승인된 연차·반차·휴가가 빠져서 남은 연차가 보여요. 직원은 자기 것만 봐요.</p>
    {hiddenNote}
  </>;
}

/** 네이버웍스 지출요청·연차 게시판 백업 zip 가져오기(인사 담당) */
function HrImportModal({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => Promise<void> }) {
  const [posts, setPosts] = useState<BoardPost[] | null>(null);
  const [boards, setBoards] = useState(0);
  const [recent, setRecent] = useState(true);
  const [preview, setPreview] = useState<HrImportPreview | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const recentDays = recent ? 7 : 0;

  const makePreview = async (list: BoardPost[], days: number) => {
    setBusy('미리보기 만드는 중…');
    try { setPreview(await hrApi.importPreview(list, days)); } catch (err) { setError(errorText(err, '미리보기를 만들지 못했어요.')); } finally { setBusy(''); }
  };
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(''); setPreview(null); setBusy('zip 읽는 중…');
    try {
      const r = await readBoardBackupPosts([...files]);
      if (!r.posts.length) { setError('zip에서 게시판 글을 찾지 못했어요. 네이버웍스 게시판 백업 zip인지 확인해 주세요.'); setBusy(''); return; }
      setPosts(r.posts); setBoards(r.boards);
      await makePreview(r.posts, recentDays);
    } catch (err) { setError(errorText(err, 'zip을 읽지 못했어요.')); setBusy(''); }
  };
  const toggleRecent = async (on: boolean) => {
    setRecent(on);
    if (posts) await makePreview(posts, on ? 7 : 0);
  };
  const save = async () => {
    if (!posts) return;
    setBusy('넣는 중…'); setError('');
    try {
      const r = await hrApi.importPosts(posts, recentDays);
      await onDone(`지출요청 ${r.expenses.toLocaleString('ko-KR')}건, 연차 ${r.leaves.toLocaleString('ko-KR')}건을 넣었어요.${r.pending ? ` 최근 글 ${r.pending}건은 요청됨으로 넣었어요.` : ''}${r.already ? ` 이미 있던 글 ${r.already}건은 그대로 뒀어요.` : ''}`);
    } catch (err) { setError(errorText(err, '넣지 못했어요.')); }
    finally { setBusy(''); }
  };
  const fresh = preview ? preview.expenses + preview.leaves : 0;
  return <ModalPortal onClose={onClose} wide>
    <div className="ad-ledger-modal" data-no-action-modal>
      <div className="modal-head"><div><h3>네이버웍스 게시판에서 가져오기</h3><p>지출요청(하우투엠·그린바스켓)과 근태관리(연차) 게시판 백업 zip을 올려 주세요. 여러 개를 한 번에 골라도 돼요. 백업에는 댓글이 없어서 옛 글은 "완료"·"승인"으로 들어가요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      <label className="ad-ledger-zip"><FileArchive size={16}/> zip 고르기<input type="file" accept=".zip,application/zip" multiple disabled={Boolean(busy)} onChange={e => void pick(e.target.files)}/></label>
      <label className="hr-check"><input type="checkbox" checked={recent} disabled={Boolean(busy)} onChange={e => void toggleRecent(e.target.checked)}/> 최근 7일 안에 올라온 글은 처리 전(요청됨)으로 넣기</label>
      {busy && <p className="ctrl-muted">{busy}</p>}
      {preview && <>
        <p className="ctrl-muted">게시판 {boards}개, 글 {preview.total.toLocaleString('ko-KR')}건 · 새로 넣을 글 {fresh.toLocaleString('ko-KR')}건{preview.already ? ` · 이미 있는 글 ${preview.already}건` : ''}</p>
        <p>지출요청 {preview.expenses.toLocaleString('ko-KR')}건 ({(Object.keys(preview.byCompany) as ExpenseCompany[]).filter(c => preview.byCompany[c]).map(c => `${EXPENSE_COMPANY_LABEL[c]} ${preview.byCompany[c]}`).join(' · ') || '없음'}) · 연차 {preview.leaves}건{preview.pending ? ` · 요청됨으로 들어갈 글 ${preview.pending}건` : ''}</p>
        {preview.noAmount > 0 && <p className="ctrl-muted">금액을 찾지 못한 지출요청 {preview.noAmount}건은 금액 없이 들어가요.</p>}
        {preview.unmatched.length > 0 && <p className="ctrl-muted">팀원 계정과 이름이 맞지 않아 이름만 적히는 사람: {preview.unmatched.join(', ')}</p>}
        {preview.expenseSamples.length > 0 && <div className="ctrl-table-wrap ad-ledger-preview" data-no-universal-filter>
          <table className="ctrl-table wide"><thead><tr><th>회사</th><th>제목</th><th>금액</th><th>올린 사람</th><th>상태</th></tr></thead>
            <tbody>{preview.expenseSamples.map((x, i) => <tr key={i}><td>{EXPENSE_COMPANY_LABEL[x.company]}</td><td>{x.title}</td><td>{wonText(x.amount)}</td><td>{x.requestedBy} <span className="ctrl-cell-sub">{x.requestedOn}</span></td><td>{EXPENSE_STATUS_LABEL[x.status]}</td></tr>)}</tbody></table>
        </div>}
        {preview.leaveSamples.length > 0 && <div className="ctrl-table-wrap ad-ledger-preview" data-no-universal-filter>
          <table className="ctrl-table wide"><thead><tr><th>이름</th><th>종류</th><th>날짜</th><th>일수</th><th>상태</th></tr></thead>
            <tbody>{preview.leaveSamples.map((l, i) => <tr key={i}><td>{l.userName}</td><td>{LEAVE_KIND_LABEL[l.kind]}</td><td>{l.startOn}{l.endOn !== l.startOn ? ` ~ ${l.endOn}` : ''}</td><td>{l.days}일</td><td>{LEAVE_STATUS_LABEL[l.status]}</td></tr>)}</tbody></table>
        </div>}
        <p className="ctrl-muted">첨부 파일과 이미지는 가져오지 않아요. 같은 zip을 다시 올리면 없는 글만 들어가요.</p>
      </>}
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>취소</button><button type="button" className="btn primary" disabled={!preview || !fresh || Boolean(busy)} onClick={() => void save()}>{fresh ? `${fresh.toLocaleString('ko-KR')}건 넣기` : '넣기'}</button></div>
    </div>
  </ModalPortal>;
}

// ---------------- 근태관리: 연차 ----------------
export function LeavePage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof hrApi.leaves>> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<LeaveInput>({ kind: 'full', startOn: kstToday(), endOn: kstToday(), reason: '' });
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(LEAVE_RECENT);
  const [importing, setImporting] = useState(false);
  const [year, setYear] = useState('');
  const [params, setParams] = useSearchParams();
  const openId = params.get('open') || '';
  const [target, setTarget] = useState('');
  const load = useCallback(async () => { try { setData(await hrApi.leaves(year)); } catch (e) { setError(errorText(e, '불러오지 못했어요.')); } }, [year]);
  useEffect(() => { void load(); }, [load]);
  // 알림의 '자세히 보기'(?open=요청 id)로 들어오면 그 요청 줄을 보이게 하고 표시해요
  useEffect(() => {
    if (!openId || !data) return;
    const index = data.items.findIndex(l => l.id === openId);
    setParams(prev => { const next = new URLSearchParams(prev); next.delete('open'); return next; }, { replace: true });
    if (index < 0) { setNotice('알림의 연차 요청을 찾지 못했어요. 지워졌거나 볼 수 없는 요청이에요.'); return; }
    if (index >= limit) setLimit(index + 1);
    setTarget(openId);
    window.setTimeout(() => document.getElementById(`leave-${openId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  }, [openId, data, limit, setParams]);
  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError(''); setNotice('');
    try { await fn(); setNotice(message); notifyHrChanged(); await load(); } catch (e) { setError(errorText(e, '처리하지 못했어요.')); }
  };
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setBusy(true);
    await act(() => hrApi.createLeave(form), '연차를 요청했어요.');
    setForm(f => ({ ...f, reason: '' })); setBusy(false);
  };
  const reject = (l: Leave) => {
    const reason = window.prompt(`${l.userName} ${l.startOn} 연차 반려 사유를 적어 주세요.`);
    if (reason && reason.trim()) void act(() => hrApi.handleLeave(l.id, 'rejected', reason.trim()), '반려했어요.');
  };
  // 승인 대기 요청은 서버가 맨 위로 보내요. 10개가 넘어도 모두 보여요.
  const shown = Math.max(limit, data?.items.filter(l => l.status === 'requested').length ?? 0);
  return <div className="ctrl-page ad-ledger hr" data-no-action-modal>
    <PageHeader title="연차" description={data?.canManage ? '직원 연차 요청을 승인하거나 반려해요. 올해 승인된 연차가 사람마다 쌓여 보여요.' : '연차를 요청하면 인사 담당이 승인하거나 반려해요. 내 요청만 보여요.'}/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {notice && <div className="ctrl-notice">{notice}</div>}
    {data && <PushToggle manager={data.canManage}/>}
    <ControlPanel title="연차 요청하기">
      <form className="settle-manual hr-leave-form" onSubmit={submit}>
        <label>종류<select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as LeaveInput['kind'] })}>{Object.entries(LEAVE_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>{form.kind === 'full' ? '시작일' : '날짜'}<input type="date" value={form.startOn} onChange={e => setForm({ ...form, startOn: e.target.value, endOn: form.endOn < e.target.value ? e.target.value : form.endOn })} required/></label>
        {form.kind === 'full' && <label>끝나는 날<input type="date" value={form.endOn} min={form.startOn} onChange={e => setForm({ ...form, endOn: e.target.value })}/></label>}
        <label className="hr-wide">사유<input value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} placeholder="예: 개인 사정"/></label>
        <button type="submit" className="btn primary" disabled={busy}><Plus size={14}/> 요청</button>
      </form>
      <p className="ctrl-muted">연차는 주말을 빼고 셉니다(공휴일은 빼지 않아요). 반차는 0.5일이에요.</p>
    </ControlPanel>
    {data && <ControlPanel title={data.canManage ? `${data.year}년 사람별 연차` : `${data.year}년 내 연차`}
      actions={data.years.length > 1 ? <select value={data.year} onChange={e => setYear(e.target.value)} aria-label="연도">{data.years.map(y => <option key={y} value={y}>{y}년</option>)}</select> : undefined}>
      {data.canManage ? <LeaveTotalsTable year={data.year} totals={data.totals} hiddenPeople={data.hiddenPeople}
        onHide={(p, hidden) => void act(() => hrApi.setLeaveHidden({ personKey: p.personKey, userName: p.userName, hidden }), hidden ? `${p.userName}님을 숨겼어요.` : `${p.userName}님을 다시 보이게 했어요.`)} onSaved={async message => { setError(''); setNotice(message); await load(); }} onError={setError}/>
        : <MyLeaveSummary total={data.totals[0]}/>}
    </ControlPanel>}
    <ControlPanel title={data?.canManage ? '연차 요청' : '내 연차 요청'} actions={data?.canManage ? <button type="button" className="btn secondary mini" onClick={() => setImporting(true)}><FileArchive size={13}/> 네이버웍스에서 가져오기</button> : undefined}>
      {!data ? <ControlEmpty>불러오는 중...</ControlEmpty> : !data.items.length ? <ControlEmpty>연차 요청이 없어요.</ControlEmpty> :
        <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide ad-ledger-table">
          <thead><tr><th>상태</th><th>이름</th><th>종류</th><th>날짜</th><th>일수</th><th>사유</th><th>처리</th><th/></tr></thead>
          <tbody>{data.items.slice(0, shown).map(l => <tr key={l.id} id={`leave-${l.id}`} className={l.id === target ? 'hr-target' : undefined}>
            <td><ControlStatus tone={STATUS_TONE[l.status]}>{LEAVE_STATUS_LABEL[l.status]}</ControlStatus></td>
            <td>{l.userName}</td><td>{LEAVE_KIND_LABEL[l.kind]}</td>
            <td>{l.startOn}{l.endOn !== l.startOn ? ` ~ ${l.endOn}` : ''}</td><td>{l.days}일</td><td>{l.reason}</td>
            <td>{l.status === 'rejected' ? <span className="ctrl-cell-sub">반려: {l.rejectReason}</span> : l.handledBy ? <span className="ctrl-cell-sub">{l.handledBy}</span> : ''}</td>
            <td><div className="ctrl-row-actions">
              {data.canManage && l.status === 'requested' && <><button type="button" className="btn primary mini" onClick={() => void act(() => hrApi.handleLeave(l.id, 'approved'), '승인했어요.')}><Check size={13}/> 승인</button><button type="button" className="btn secondary mini" onClick={() => reject(l)}><X size={13}/> 반려</button></>}
              {data.canManage && l.status !== 'requested' && <button type="button" className="icon-btn" title="다시 요청됨으로" aria-label="다시 요청됨으로" onClick={() => void act(() => hrApi.handleLeave(l.id, 'reopen'), '다시 요청됨으로 돌렸어요.')}><RotateCcw size={14}/></button>}
              {(data.canManage || (l.userKey === data.me && l.status === 'requested')) && <button type="button" className="icon-btn danger" title="지우기" aria-label="지우기" onClick={() => { if (window.confirm('이 연차 요청을 지울까요?')) void act(() => hrApi.deleteLeave(l.id), '지웠어요.'); }}><Trash2 size={14}/></button>}
            </div></td>
          </tr>)}</tbody></table></div>}
      {data && data.items.length > shown && <div className="hr-more"><button type="button" className="btn secondary" onClick={() => setLimit(shown + PAGE)}>더 보기 ({(data.items.length - shown).toLocaleString('ko-KR')}건 남음)</button></div>}
    </ControlPanel>
    <LeaveCalendarPanel/>
    {importing && <HrImportModal onClose={() => setImporting(false)} onDone={async message => { setImporting(false); setNotice(message); notifyHrChanged(); await load(); }}/>}
  </div>;
}

// ---------------- 근태관리: 사무실 IP(인사 담당) ----------------
export function HrSettingsPage() {
  const [ips, setIps] = useState('');
  const [myIp, setMyIp] = useState('');
  const [history, setHistory] = useState<HrHistory[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    try { const r = await hrApi.settings(); setIps(r.officeIps.join('\n')); setMyIp(r.myIp); setHistory((await hrApi.history()).items); }
    catch (e) { setError(errorText(e, '불러오지 못했어요.')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const save = async (list: string[]) => {
    setError(''); setNotice('');
    try { const r = await hrApi.saveSettings(list); setIps(r.officeIps.join('\n')); setNotice(`사무실 IP ${r.officeIps.length}개를 저장했어요. 지금부터 이 IP에서 처음 접속한 시각이 출근으로 남아요.`); setHistory((await hrApi.history()).items); }
    catch (e) { setError(errorText(e, '저장하지 못했어요.')); }
  };
  const list = ips.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
  return <div className="ctrl-page ad-ledger hr" data-no-action-modal>
    <PageHeader title="사무실 IP" description="여기 적힌 IP에서 들어온 것만 출근으로 쳐요. 사무실에서 이 화면을 열고 '지금 IP 넣기'를 누르면 가장 쉬워요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {notice && <div className="ctrl-notice">{notice}</div>}
    <ControlPanel title="사무실 IP" description={`지금 이 컴퓨터의 IP: ${myIp || '알 수 없음'}. 한 줄에 하나씩 적어요. 1.2.3.0/24처럼 범위도 돼요.`}>
      <textarea className="ad-ledger-paste" rows={4} value={ips} onChange={e => setIps(e.target.value)} placeholder="예: 211.234.56.78"/>
      <div className="ctrl-action-line">
        {myIp && !list.includes(myIp) && <button type="button" className="btn secondary" onClick={() => void save([...list, myIp])}>지금 IP 넣기</button>}
        <button type="button" className="btn primary" onClick={() => void save(list)}>저장</button>
      </div>
    </ControlPanel>
    <ControlPanel title="처리 기록" description="지출요청·연차 처리와 사무실 IP 저장 기록이에요.">
      {!history.length ? <ControlEmpty>기록이 없어요.</ControlEmpty> : <div className="ctrl-timeline">{history.map(h => <div key={h.id}>
        <time>{h.createdAt ? new Date(h.createdAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : ''}</time>
        <div><b>{h.title}</b>{h.detail && <small>{h.detail}</small>}</div><span className="ctrl-muted">{h.actor}</span>
      </div>)}</div>}
    </ControlPanel>
  </div>;
}

/** 인사 담당만 볼 화면의 문지기(서버도 같은 기준으로 막아요) */
export function HrManagerGate({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<HrMe | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { hrApi.me().then(setMe).catch(e => setError(errorText(e, '불러오지 못했어요.'))); }, []);
  if (error) return <div className="ctrl-page"><div className="ctrl-form-error">{error}</div></div>;
  if (!me) return <div className="ctrl-page"><ControlEmpty>불러오는 중...</ControlEmpty></div>;
  if (!me.canManage) return <div className="ctrl-page"><PageHeader title="사무실 IP" description=""/><ControlEmpty>'인사 담당' 역할이 있는 사람만 볼 수 있어요.</ControlEmpty></div>;
  return <>{children}</>;
}

/** 알림 받기(웹 푸시): 인사 담당은 새 요청, 직원은 내 요청 처리 결과 */
export function PushToggle({ manager, what: whatText }: { manager: boolean; what?: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const refresh = useCallback(() => { pushState().then(setState).catch(() => setState('unsupported')); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true); setError(''); setMsg('');
    try { await fn(); setMsg(ok); } catch (e) { setError(errorText(e, '알림을 바꾸지 못했어요.')); } finally { setBusy(false); refresh(); }
  };
  if (!state) return null;
  const what = whatText || (manager ? '새 지출요청·연차 요청이 오면' : '내 지출요청·연차가 처리되면');
  return <div className="hr-push">
    <Bell size={16}/>
    <span className="hr-push-text">
      {state === 'on' && `이 브라우저로 알림을 받고 있어요. ${what} 알려 드려요.`}
      {state === 'off' && `${what} 이 브라우저로 알림을 받을 수 있어요.`}
      {state === 'denied' && '이 브라우저에서 알림을 막아 두었어요. 주소창 왼쪽 자물쇠 아이콘에서 알림을 허용해 주세요.'}
      {state === 'ios-home' && '아이폰은 Safari 공유 버튼 → "홈 화면에 추가"로 유니버스를 홈 화면에 넣고, 거기서 연 뒤 알림을 켤 수 있어요.'}
      {state === 'unsupported' && '이 브라우저는 알림을 받을 수 없어요. 크롬이나 엣지에서 열어 주세요.'}
      {msg && <b> {msg}</b>}{error && <span className="hr-push-error"> {error}</span>}
    </span>
    {state === 'off' && <button type="button" className="btn primary mini" disabled={busy} onClick={() => void run(turnOnPush, '알림을 켰어요.')}><Bell size={13}/> 알림 받기</button>}
    {state === 'on' && <>
      <button type="button" className="btn secondary mini" disabled={busy} onClick={() => void run(async () => { const r = await sendTestPush(); if (!r.sent) throw new Error('보내지 못했어요. 알림을 껐다가 다시 켜 주세요.'); }, '시험 알림을 보냈어요.')}>시험 알림</button>
      <button type="button" className="btn secondary mini" disabled={busy} onClick={() => void run(turnOffPush, '알림을 껐어요.')}><BellOff size={13}/> 끄기</button>
    </>}
  </div>;
}
