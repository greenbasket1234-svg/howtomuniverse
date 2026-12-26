import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, FileSpreadsheet, Lock, LockOpen, Plus, RefreshCw } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import {
  currentPeriod, ENTITY_LABEL, financeApi, shiftPeriod,
  type FinanceEntry, type FinanceOverview, type FinanceRun, type FinanceSheet, type ManualEntryInput, type PnlEntity,
} from './financeApi';
import { monthLabel, num, won } from './settlementApi';

export type FinanceView = 'pnl' | 'entries' | 'periods';
const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const rangeLabel = (from: string, to: string) => (from === to ? monthLabel(from) : `${monthLabel(from)} ~ ${monthLabel(to)}`);
const STATE_TONE = { connected: 'success', manual: 'info', not_connected: 'neutral', error: 'danger' } as const;
const STATE_LABEL = { connected: '연결됨', manual: '직접 입력', not_connected: '연동 전', error: '읽기 실패' } as const;

/** 업무 > 원장·손익: 사업별 매출·비용·공헌이익(확정한 줄만). 하우투엠과 안나앤컴퍼니는 따로. */
export function FinancePage({ view = 'pnl' }: { view?: FinanceView }) {
  const [to, setTo] = useState(shiftPeriod(currentPeriod(), -1));
  const [from, setFrom] = useState(shiftPeriod(currentPeriod(), -1));
  const [data, setData] = useState<FinanceOverview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setData(await financeApi.overview(from, to)); } catch (e) { setError(errorText(e, '원장을 불러오지 못했어요.')); }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  return <div className="ctrl-page ad-ledger settlement" data-no-action-modal>
    <PageHeader title="원장·손익" description="회사 업무 > 정산을 마감한 달, 완료한 지출요청, 그린바스켓 스마트스토어 매출 시트가 원장 초안으로 들어와요. 정산 담당이 확정한 줄만 손익에 들어가고, 하우투엠과 안나앤컴퍼니는 따로 계산해요. 공통비는 사업에 나누지 않아요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="settle-months">
      <span className="ctrl-muted">기간</span>
      <span className="settle-open" style={{ marginLeft: 0 }}>
        <input type="month" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} aria-label="시작 달"/>
        <span>~</span>
        <input type="month" value={to} onChange={e => { if (!e.target.value) return; setTo(e.target.value); if (from > e.target.value) setFrom(e.target.value); }} aria-label="끝 달"/>
      </span>
      {[0, -1, -2].map(k => { const p = shiftPeriod(currentPeriod(), k); return <button key={p} type="button" className={`ctrl-chip${from === p && to === p ? ' active' : ''}`} onClick={() => { setFrom(p); setTo(p); }}>{monthLabel(p)}</button>; })}
    </div>
    {!data && !error && <ControlEmpty>불러오는 중...</ControlEmpty>}
    {data && view === 'pnl' && <PnlView data={data}/>}
    {data && view === 'entries' && <EntriesView data={data} onChanged={load}/>}
    {data && view === 'periods' && <PeriodsView data={data} onChanged={load}/>}
  </div>;
}

function PnlView({ data }: { data: FinanceOverview }) {
  const [error, setError] = useState('');
  const { pnl, counts } = data;
  return <>
    {error && <div className="ctrl-form-error">{error}</div>}
    {(counts.draft > 0 || pnl.unclassified.count > 0) && <div className="ctrl-notice">
      확정 전 줄 {num(counts.draft)}개{counts.review ? ` (확인 필요 ${num(counts.review)}개)` : ''}{pnl.unclassified.count ? `, 법인을 정하지 않은 줄 ${num(pnl.unclassified.count)}개(비용 ${won(pnl.unclassified.cost)})` : ''}가 있어요. 원장 탭에서 확인하고 확정하면 손익에 들어가요.
    </div>}
    {pnl.entities.map(en => <EntityPnl key={en.code} en={en} from={data.from} to={data.to} onError={setError}/>)}
    {data.recon.length > 0 && <ControlPanel title="정산 대조" description="마감한 정산의 합계와 원장에 들어온 HOWTOM AD 줄(초안 포함, 조정 줄은 원래 달로)이 원 단위까지 같은지 봐요.">
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr><th>달</th><th>수수료 매출(정산 / 원장)</th><th>수수료 지급</th><th>영업수당</th><th>결과</th></tr></thead>
        <tbody>{data.recon.map(r => {
          const same = r.settlement.revenue === r.ledger.revenue && r.settlement.payouts === r.ledger.payouts && r.settlement.allowances === r.ledger.allowances;
          return <tr key={r.month}><td>{monthLabel(r.month)}</td><td>{num(r.settlement.revenue)} / {num(r.ledger.revenue)}</td><td>{num(r.settlement.payouts)} / {num(r.ledger.payouts)}</td><td>{num(r.settlement.allowances)} / {num(r.ledger.allowances)}</td>
            <td>{same ? <ControlStatus tone="success">일치</ControlStatus> : <ControlStatus tone="warning">차이 있음</ControlStatus>}</td></tr>;
        })}</tbody></table></div>
    </ControlPanel>}
    <ControlPanel title="어디서 들어오나요" description="연결되지 않은 곳은 숫자를 만들지 않고 '연동 전'으로 둬요.">
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr><th>원본</th><th>상태</th><th>내용</th><th>마지막 가져오기</th></tr></thead>
        <tbody>{data.sources.map(s => <tr key={s.key}><td>{s.name}</td><td><ControlStatus tone={STATE_TONE[s.state]}>{STATE_LABEL[s.state]}</ControlStatus></td><td>{s.detail}</td>
          <td>{s.last ? <>{new Date(s.last.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}{s.last.error ? <div className="ctrl-form-error">{s.last.error}</div> : null}</> : '-'}</td></tr>)}</tbody></table></div>
    </ControlPanel>
  </>;
}

function EntityPnl({ en, from, to, onError }: { en: PnlEntity; from: string; to: string; onError: (m: string) => void }) {
  const rows = [...en.units.filter(u => u.status !== 'paused' || u.revenue || u.cost || u.draftRevenue || u.draftCost)];
  return <ControlPanel title={`${en.name} · ${rangeLabel(from, to)}`} description="공헌이익 = 매출 − 그 사업의 비용(공급가 기준). 공통비는 나누지 않고 아래에 따로 보여요."
    actions={<button type="button" className="btn secondary" onClick={() => void financeApi.exportXlsx(en.code, from, to).catch(e => onError(errorText(e, '내려받지 못했어요.')))}><FileSpreadsheet size={15}/> 세무사용 엑셀</button>}>
    <div className="settle-kpis">
      <div><span>매출</span><b>{won(en.total.revenue)}</b></div>
      <div><span>비용</span><b>{won(en.total.cost)}</b></div>
      <div><span>사업 공헌이익 합</span><b>{won(en.contributionSum)}</b></div>
      <div><span>공통비 뺀 이익</span><b>{won(en.net)}</b></div>
    </div>
    <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr><th>사업</th><th>매출</th><th>비용</th><th>공헌이익</th><th>확정 전(매출 / 비용)</th><th>계정과목</th></tr></thead>
      <tbody>
        {rows.map(u => <tr key={u.code || 'x'}><td>{u.name}</td><td>{num(u.revenue)}</td><td>{num(u.cost)}</td><td><b>{num(u.contribution)}</b></td><td>{u.draftRevenue || u.draftCost ? `${num(u.draftRevenue)} / ${num(u.draftCost)}` : '-'}</td>
          <td>{u.accounts.map(a => `${a.label} ${num(a.amount)}`).join(' · ') || '-'}</td></tr>)}
        <tr><td>{en.common.name}</td><td>-</td><td>{num(en.common.cost)}</td><td>{num(-en.common.cost)}</td><td>{en.common.draftCost ? `- / ${num(en.common.draftCost)}` : '-'}</td><td>{en.common.accounts.map(a => `${a.label} ${num(a.amount)}`).join(' · ') || '-'}</td></tr>
        <tr><td><b>합계</b></td><td><b>{num(en.total.revenue)}</b></td><td><b>{num(en.total.cost)}</b></td><td><b>{num(en.total.contribution)}</b></td><td>{en.total.draftRevenue || en.total.draftCost ? `${num(en.total.draftRevenue)} / ${num(en.total.draftCost)}` : '-'}</td><td/></tr>
      </tbody></table></div>
  </ControlPanel>;
}

const emptyForm = (period: string): ManualEntryInput => ({ legalEntityCode: 'howtom', unitCode: 'car', period, account: 'car_commission', supply: '', vat: '', counterparty: '', memo: '' });

function EntriesView({ data, onChanged }: { data: FinanceOverview; onChanged: () => Promise<void> }) {
  const [items, setItems] = useState<FinanceEntry[] | null>(null);
  const [filter, setFilter] = useState({ entity: '', unit: '', status: '', source: '', review: '' });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<ManualEntryInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const unitsOf = (entity: string) => data.units.filter(u => u.entity === entity);
  const load = useCallback(async () => {
    setError('');
    try { const r = await financeApi.entries({ from: data.from, to: data.to, ...filter }); setItems(r.items); setPicked(new Set()); }
    catch (e) { setError(errorText(e, '원장 줄을 불러오지 못했어요.')); }
  }, [data.from, data.to, filter]);
  useEffect(() => { void load(); }, [load]);
  const drafts = useMemo(() => (items || []).filter(e => e.status === 'draft'), [items]);
  const act = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(message); await load(); await onChanged(); } catch (e) { setError(errorText(e, '처리하지 못했어요.')); } finally { setBusy(false); }
  };
  const confirmPicked = () => {
    const ids = [...picked];
    if (!ids.length || !window.confirm(`${ids.length}줄을 확정할까요? 확정하면 금액을 바꿀 수 없고, 바로잡을 때는 조정 줄을 더해요.`)) return;
    void act(async () => { const r = await financeApi.confirm(ids); if (r.skipped.length) setError(`확정하지 못한 줄 ${r.skipped.length}개: ${[...new Set(r.skipped.map(s => s.reason))].join(', ')}`); }, `${ids.length}줄을 확정했어요.`);
  };
  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!form) return;
    await act(() => financeApi.create(form), '직접 입력한 줄을 넣었어요(초안).');
    setForm(null);
  };
  const acctOptions = Object.entries(data.accounts);
  return <>
    <ControlPanel title={`원장 줄 · ${rangeLabel(data.from, data.to)}`} description="초안은 확정해야 손익에 들어가요. 정산·지출요청에서 온 줄의 금액은 원본에서 고치면 다시 맞춰지고, 확정한 줄은 조정 줄이 생겨요."
      actions={<>
        <button type="button" className="btn secondary" onClick={() => setForm(form ? null : emptyForm(data.to))}><Plus size={15}/> 직접 입력</button>
        <button type="button" className="btn primary" disabled={busy || !picked.size} onClick={confirmPicked}><CheckCircle2 size={15}/> 고른 {picked.size}줄 확정</button>
      </>}>
      {notice && <div className="ctrl-notice">{notice}</div>}
      {error && <div className="ctrl-form-error">{error}</div>}
      {form && <form className="settle-manual" onSubmit={submit} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <select value={form.legalEntityCode} onChange={e => setForm({ ...form, legalEntityCode: e.target.value, unitCode: unitsOf(e.target.value)[0]?.code || '' })} aria-label="법인">
          {data.entities.map(en => <option key={en.code} value={en.code}>{en.name}</option>)}
        </select>
        <select value={form.unitCode} onChange={e => setForm({ ...form, unitCode: e.target.value })} aria-label="사업">
          {unitsOf(form.legalEntityCode).map(u => <option key={u.code} value={u.code}>{u.name}</option>)}
          <option value="">공통비(사업 없음)</option>
        </select>
        <input type="month" value={form.period} onChange={e => setForm({ ...form, period: e.target.value })} aria-label="달"/>
        <select value={form.account} onChange={e => setForm({ ...form, account: e.target.value })} aria-label="계정과목">
          {acctOptions.map(([k, a]) => <option key={k} value={k}>{a.direction === 'revenue' ? '매출' : '비용'} · {a.label}</option>)}
        </select>
        <input inputMode="numeric" placeholder="공급가(원)" value={form.supply} onChange={e => setForm({ ...form, supply: e.target.value })} aria-label="공급가"/>
        <input inputMode="numeric" placeholder="부가세(원)" value={form.vat} onChange={e => setForm({ ...form, vat: e.target.value })} aria-label="부가세"/>
        <input placeholder="거래처" value={form.counterparty} onChange={e => setForm({ ...form, counterparty: e.target.value })} aria-label="거래처"/>
        <input placeholder="내용" value={form.memo} onChange={e => setForm({ ...form, memo: e.target.value })} aria-label="내용" style={{ minWidth: 200 }}/>
        {form.adjustsEntryId && <span className="ctrl-muted">조정 줄(원래 줄에 더하거나 빼요. 빼려면 음수로)</span>}
        <button type="submit" className="btn primary mini" disabled={busy}>넣기</button>
      </form>}
      <div className="ctrl-chip-row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <select value={filter.entity} onChange={e => setFilter({ ...filter, entity: e.target.value, unit: '' })} aria-label="법인 거르기">
          <option value="">모든 법인</option>{data.entities.map(en => <option key={en.code} value={en.code}>{en.name}</option>)}<option value="none">법인 미정</option>
        </select>
        <select value={filter.unit} onChange={e => setFilter({ ...filter, unit: e.target.value })} aria-label="사업 거르기">
          <option value="">모든 사업</option>{data.units.filter(u => !filter.entity || u.entity === filter.entity).map(u => <option key={u.code} value={u.code}>{u.name}</option>)}<option value="common">공통비</option>
        </select>
        <select value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })} aria-label="상태 거르기">
          <option value="">무효 빼고 전체</option><option value="draft">확정 전</option><option value="confirmed">확정</option><option value="all">무효 포함</option>
        </select>
        <select value={filter.source} onChange={e => setFilter({ ...filter, source: e.target.value })} aria-label="출처 거르기">
          <option value="">모든 출처</option>{Object.entries(data.sourceLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <label className="ctrl-muted"><input type="checkbox" checked={filter.review === '1'} onChange={e => setFilter({ ...filter, review: e.target.checked ? '1' : '' })}/> 확인 필요만</label>
      </div>
    </ControlPanel>
    {!items ? <ControlEmpty>불러오는 중...</ControlEmpty> : !items.length ? <ControlEmpty>이 기간에 원장 줄이 없어요. 정산을 마감했는데 안 보이면 '마감·가져오기' 탭에서 다시 가져오기를 눌러 주세요.</ControlEmpty> :
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr>
        <th><input type="checkbox" aria-label="확정 전 모두 고르기" checked={drafts.length > 0 && drafts.every(d => picked.has(d.id))} onChange={e => setPicked(e.target.checked ? new Set(drafts.filter(d => d.legalEntityCode).map(d => d.id)) : new Set())}/></th>
        <th>달</th><th>법인 · 사업</th><th>구분 · 계정과목</th><th>거래처 · 내용</th><th>공급가</th><th>부가세</th><th>상태</th><th>출처</th><th/>
      </tr></thead><tbody>{items.map(e => <EntryRow key={e.id} e={e} data={data} picked={picked.has(e.id)} busy={busy}
        onPick={on => setPicked(prev => { const n = new Set(prev); if (on) n.add(e.id); else n.delete(e.id); return n; })}
        onClassify={(entity, unit) => void act(() => financeApi.update(e.id, { legalEntityCode: entity, unitCode: unit }), '법인·사업을 바꿨어요.')}
        onVoid={() => { const reason = window.prompt('이 줄을 원장에서 빼는 이유를 적어 주세요(다시 가져와도 들어오지 않아요).'); if (reason?.trim()) void act(() => financeApi.voidEntry(e.id, reason.trim()), '줄을 뺐어요.'); }}
        onAdjust={() => { setForm({ legalEntityCode: e.legalEntityCode || 'howtom', unitCode: e.unitCode || '', period: data.to, account: e.account, supply: '', vat: '', counterparty: e.counterparty, memo: `조정: ${e.memo}`.slice(0, 200), adjustsEntryId: e.id }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
      />)}</tbody></table></div>}
  </>;
}

function EntryRow({ e, data, picked, busy, onPick, onClassify, onVoid, onAdjust }: { e: FinanceEntry; data: FinanceOverview; picked: boolean; busy: boolean; onPick: (on: boolean) => void; onClassify: (entity: string, unit: string) => void; onVoid: () => void; onAdjust: () => void }) {
  const [entity, setEntity] = useState(e.legalEntityCode || '');
  const draft = e.status === 'draft';
  const canClassify = draft && e.sourceSystem === 'expense_request';
  const unitName = e.unitCode ? data.units.find(u => u.code === e.unitCode)?.name || e.unitCode : '공통비';
  return <tr className={e.status === 'void' ? 'ctrl-muted' : ''}>
    <td>{draft && e.legalEntityCode ? <input type="checkbox" checked={picked} onChange={ev => onPick(ev.target.checked)} aria-label="확정할 줄 고르기"/> : null}</td>
    <td>{monthLabel(e.period)}{e.originalPeriod ? <div className="ctrl-muted">원래 {monthLabel(e.originalPeriod)}</div> : null}</td>
    <td>{canClassify ? <>
      <select value={entity} onChange={ev => setEntity(ev.target.value)} aria-label="법인"><option value="">법인 고르기</option>{data.entities.map(en => <option key={en.code} value={en.code}>{en.name}</option>)}</select>
      <select value={entity === e.legalEntityCode ? e.unitCode || '' : ''} disabled={!entity || busy} onChange={ev => onClassify(entity, ev.target.value)} aria-label="사업">
        <option value="">공통비</option>{data.units.filter(u => u.entity === entity).map(u => <option key={u.code} value={u.code}>{u.name}</option>)}
      </select>
      {entity && entity !== e.legalEntityCode && <button type="button" className="btn secondary mini" disabled={busy} onClick={() => onClassify(entity, '')}>공통비로</button>}
    </> : <>{e.legalEntityCode ? ENTITY_LABEL[e.legalEntityCode] || e.legalEntityCode : '법인 미정'} · {unitName}</>}</td>
    <td>{e.direction === 'revenue' ? '매출' : '비용'} · {data.accounts[e.account]?.label || e.account}</td>
    <td>{e.counterparty}{e.memo ? <div className="ctrl-muted">{e.memo}</div> : null}</td>
    <td>{num(e.supply)}</td><td>{num(e.vat)}</td>
    <td>{e.status === 'confirmed' ? <ControlStatus tone="success">확정</ControlStatus> : e.status === 'void' ? <ControlStatus tone="neutral">무효</ControlStatus> : <ControlStatus tone="warning">확정 전</ControlStatus>}
      {e.needsReview ? <div className="ctrl-muted">{data.reviewLabels[e.needsReview] || e.needsReview}</div> : null}
      {e.status === 'void' && e.voidReason ? <div className="ctrl-muted">{e.voidReason}</div> : null}</td>
    <td>{data.sourceLabels[e.sourceSystem] || e.sourceSystem}{e.sourceRef?.includes('~adj~') ? ' · 조정' : ''}</td>
    <td>{draft && <button type="button" className="btn secondary mini" disabled={busy} onClick={onVoid}>빼기</button>}
      {e.status === 'confirmed' && <button type="button" className="btn secondary mini" disabled={busy} onClick={onAdjust}>조정 줄</button>}</td>
  </tr>;
}

function PeriodsView({ data, onChanged }: { data: FinanceOverview; onChanged: () => Promise<void> }) {
  const [syncFrom, setSyncFrom] = useState(shiftPeriod(currentPeriod(), -1));
  const [runs, setRuns] = useState<FinanceRun[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const loadRuns = useCallback(() => financeApi.runs().then(r => setRuns(r.items)).catch(() => setRuns([])), []);
  useEffect(() => { void loadRuns(); }, [loadRuns]);
  const act = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(message); await onChanged(); await loadRuns(); } catch (e) { setError(errorText(e, '처리하지 못했어요.')); } finally { setBusy(false); }
  };
  const sync = () => void act(async () => {
    const r = await financeApi.sync(syncFrom);
    const added = r.months.reduce((s, m) => s + (m.inserted || 0) + (m.updated || 0), 0);
    setNotice(`정산 ${r.months.length}개월(바뀐 줄 ${added}개), 완료한 지출요청 ${r.expenses.done}건${r.sheets ? `, 매출 시트 ${r.sheets.length}개` : ''}을 맞췄어요.${r.errors.length ? ` 오류 ${r.errors.length}개: ${r.errors.slice(0, 3).join(' / ')}` : ''}`);
  }, '');
  return <>
    <ControlPanel title="월 마감" description="법인별로 달을 마감하면 그 달 원장은 더 바뀌지 않아요. 마감 뒤 원본이 바뀌면 다음 열린 달에 조정 줄이 생겨요. 확정 전 줄이 남아 있으면 마감할 수 없어요.">
      {notice && <div className="ctrl-notice">{notice}</div>}
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr><th>달</th>{data.entities.map(en => <th key={en.code}>{en.name}</th>)}</tr></thead>
        <tbody>{data.periods.map(p => <tr key={p.period}><td>{monthLabel(p.period)}</td>{data.entities.map(en => {
          const closed = p.closed.includes(en.code);
          return <td key={en.code}>{closed
            ? <><ControlStatus tone="success">마감</ControlStatus> <button type="button" className="btn secondary mini" disabled={busy} onClick={() => { if (window.confirm(`${en.name} ${monthLabel(p.period)} 마감을 풀까요?`)) void act(() => financeApi.reopenPeriod(en.code, p.period), '마감을 풀었어요.'); }}><LockOpen size={13}/> 풀기</button></>
            : <button type="button" className="btn secondary mini" disabled={busy} onClick={() => { if (window.confirm(`${en.name} ${monthLabel(p.period)}을(를) 마감할까요?`)) void act(() => financeApi.closePeriod(en.code, p.period), '마감했어요.'); }}><Lock size={13}/> 마감</button>}</td>;
        })}</tr>)}</tbody></table></div>
    </ControlPanel>
    <SheetsPanel onChanged={async () => { await onChanged(); await loadRuns(); }}/>
    <ControlPanel title="다시 가져오기(수동 실행)" description="고른 달부터 마감한 정산과 완료한 지출요청을 원장과 다시 맞춰요. 여러 번 눌러도 같은 줄이 두 번 생기지 않아요. 자동 기록이 실패했을 때나 처음 한 번 예전 자료를 넣을 때 써요.">
      <div className="settle-open" style={{ marginLeft: 0 }}>
        <input type="month" value={syncFrom} onChange={e => e.target.value && setSyncFrom(e.target.value)} aria-label="언제부터"/>
        <button type="button" className="btn primary" disabled={busy} onClick={sync}><RefreshCw size={15}/> {monthLabel(syncFrom)}부터 다시 가져오기</button>
      </div>
      <div className="ctrl-table-wrap" data-no-universal-filter style={{ marginTop: 12 }}><table className="ctrl-table"><thead><tr><th>시각</th><th>방식</th><th>원본</th><th>범위</th><th>결과</th></tr></thead>
        <tbody>{runs.length ? runs.map(r => <tr key={r.id}><td>{new Date(r.startedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</td><td>{r.trigger === 'manual' ? `수동 · ${r.actorName}` : `자동 · ${r.actorName}`}</td>
          <td>{data.sourceLabels[r.source] || r.source}</td><td>{r.scope}</td>
          <td>{r.error ? <span className="ctrl-form-error">{r.error}</span> : !r.finishedAt ? '진행 중' : `넣음 ${r.result.inserted ?? 0} · 고침 ${r.result.updated ?? 0} · 무효 ${r.result.voided ?? 0}`}</td></tr>)
          : <tr><td colSpan={5}>아직 실행 기록이 없어요.</td></tr>}</tbody></table></div>
    </ControlPanel>
  </>;
}

/** 그린바스켓 스마트스토어 월매출 시트: 달마다 한 개 등록 → 읽으면 매출·원가·수수료가 안나앤컴퍼니 원장 초안으로 들어와요. */
function SheetsPanel({ onChanged }: { onChanged: () => Promise<void> }) {
  const [info, setInfo] = useState<{ configured: boolean; serviceAccountEmail: string; items: FinanceSheet[] } | null>(null);
  const [period, setPeriod] = useState(shiftPeriod(currentPeriod(), -1));
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => financeApi.sheets().then(setInfo).catch(e => setError(errorText(e, '시트 목록을 불러오지 못했어요.'))), []);
  useEffect(() => { void load(); }, [load]);
  const act = async (fn: () => Promise<{ read?: { ok: boolean; error?: string; inserted?: number; updated?: number; voided?: number } } | unknown>, done: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await fn() as { read?: { ok: boolean; error?: string; inserted?: number; updated?: number } };
      if (r?.read && !r.read.ok) setError(`시트를 읽지 못했어요: ${r.read.error || ''}`);
      else setNotice(r?.read ? `${done} 원장 줄 넣음 ${r.read.inserted ?? 0} · 고침 ${r.read.updated ?? 0}` : done);
      await load(); await onChanged();
    } catch (e) { setError(errorText(e, '처리하지 못했어요.')); await load(); } finally { setBusy(false); }
  };
  const submit = (ev: FormEvent) => { ev.preventDefault(); if (!url.trim()) return; void act(async () => { const r = await financeApi.addSheet(period, url.trim()); setUrl(''); return r; }, '등록하고 읽었어요.'); };
  const val = (n: number | null | undefined) => (n === null || n === undefined ? '-' : won(n));
  return <ControlPanel title="스마트스토어 매출 시트(그린바스켓)" description="달마다 '그린바스켓_매출' 시트를 등록하면 '월매출내역' 탭에서 월간 총 매출, 지출①(거래처 원가) 합계, 지출② 합계를 이름표로 찾아 안나앤컴퍼니 원장 초안으로 넣어요. 순매출이 맞지 않으면 넣지 않아요. 시트 금액은 부가세 포함 그대로예요.">
    {info && (info.configured
      ? <p className="ctrl-muted">시트 공유에 이 주소를 '뷰어'로 추가해 주세요: <b>{info.serviceAccountEmail}</b></p>
      : <div className="ctrl-form-error">서버에 구글 서비스 계정이 설정되지 않아 시트를 읽을 수 없어요.</div>)}
    {notice && <div className="ctrl-notice">{notice}</div>}
    {error && <div className="ctrl-form-error">{error}</div>}
    <form className="settle-open" style={{ marginLeft: 0, flexWrap: 'wrap' }} onSubmit={submit}>
      <input type="month" value={period} onChange={e => e.target.value && setPeriod(e.target.value)} aria-label="몇 월 시트"/>
      <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="구글 시트 주소" aria-label="구글 시트 주소" style={{ minWidth: 260, flex: 1 }}/>
      <button type="submit" className="btn primary" disabled={busy || !url.trim() || !info?.configured}><Plus size={15}/> 등록하고 읽기</button>
    </form>
    <div className="ctrl-table-wrap" data-no-universal-filter style={{ marginTop: 12 }}><table className="ctrl-table"><thead><tr><th>달</th><th>시트</th><th>매출</th><th>원가</th><th>수수료</th><th>순매출</th><th>마지막으로 읽음</th><th></th></tr></thead>
      <tbody>{info?.items.length ? info.items.map(s => <tr key={s.id}>
        <td>{monthLabel(s.period)}</td>
        <td><a href={s.url} target="_blank" rel="noreferrer"><FileSpreadsheet size={13}/> {s.title || '시트 열기'}</a></td>
        <td>{val(s.lastValues?.revenue)}</td><td>{val(s.lastValues?.cogs)}</td><td>{val(s.lastValues?.fees)}</td><td>{val(s.lastValues?.net)}</td>
        <td>{s.lastError ? <span className="ctrl-form-error">{s.lastError}</span> : s.lastReadAt ? new Date(s.lastReadAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '아직 안 읽음'}</td>
        <td><button type="button" className="btn secondary mini" disabled={busy} onClick={() => void act(() => financeApi.readSheet(s.id), '다시 읽었어요.')}><RefreshCw size={13}/> 다시 읽기</button>{' '}
          <button type="button" className="btn secondary mini" disabled={busy} onClick={() => { if (window.confirm(`${monthLabel(s.period)} 시트 연결을 지울까요? 이 시트에서 온 확정 전 원장 줄은 무효가 돼요.`)) void act(() => financeApi.removeSheet(s.id), '시트 연결을 지웠어요.'); }}>지우기</button></td>
      </tr>) : <tr><td colSpan={8}>등록한 시트가 없어요.</td></tr>}</tbody></table></div>
  </ControlPanel>;
}
