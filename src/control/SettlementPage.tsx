import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, FileSpreadsheet, Lock, LockOpen, Plus, Trash2, Upload } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { canSeeSettlement } from '../utils/staffAccess';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { adLedgerApi, PARTNER_KIND_LABEL, type LedgerEntry } from './adLedgerApi';
import { EntryPicker } from './AdLedgerRequests';
import {
  monthLabel, num, previousMonth, readSpreadsheetRows, readWorkbookSheets, settlementApi, TAX_STATUS_LABEL, won,
  type AllowanceRules, type ManualItemInput, type RateImportPlan, type PartnerRates, type RatePartner, type SettlementMonthSummary, type SettlementTaxStatus, type SettlementView,
} from './settlementApi';

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}
type View = 'source' | 'report' | 'payouts' | 'allowance' | 'tax';
const VIEWS: Array<[View, string]> = [['source', '원본·맞추기'], ['report', '매출보고'], ['payouts', '수수료정산'], ['allowance', '영업수당'], ['tax', '세금계산서 발행']];
const FILE_LABEL: Record<string, string> = { spend: '정산(계정별 광고금액)', rates: '수수료정산(상품별 수수료)', tax: '세금계산서 위임' };

/** 업무 > 정산 > 월 정산 */
export function SettlementPage() {
  const [params, setParams] = useSearchParams();
  const [months, setMonths] = useState<SettlementMonthSummary[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [newMonth, setNewMonth] = useState(previousMonth());
  const [error, setError] = useState('');
  const selected = params.get('month') || '';

  const loadMonths = useCallback(async () => {
    try { const r = await settlementApi.months(); setMonths(r.items); setCanEdit(r.canEdit); }
    catch (err) { setError(errorText(err, '정산 목록을 불러오지 못했어요.')); }
  }, []);
  useEffect(() => { void loadMonths(); }, [loadMonths]);
  useEffect(() => {
    if (!selected && months?.length) setParams({ month: months[0].month }, { replace: true });
  }, [selected, months, setParams]);

  const openMonth = async (ev: FormEvent) => {
    ev.preventDefault();
    setError('');
    try { await settlementApi.open(newMonth); await loadMonths(); setParams({ month: newMonth }); }
    catch (err) { setError(errorText(err, '정산을 열지 못했어요.')); }
  };

  return <div className="ctrl-page ad-ledger settlement" data-no-action-modal>
    <PageHeader title="정산" description="상위 대행사(프로텔컴·애드이피션시)에서 받은 월 정산 파일을 올리면 광고계정 장부의 영업 경로·담당·수수료율로 매출보고, 수수료정산, 영업수당, 세금계산서 발행 목록을 만들어요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="settle-months">
      {(months ?? []).map(mo => <button type="button" key={mo.month} className={`ctrl-chip${mo.month === selected ? ' active' : ''}`} onClick={() => setParams({ month: mo.month })}>
        {monthLabel(mo.month)}{mo.status === 'closed' ? ' · 마감' : ''}
      </button>)}
      {canEdit && <form className="settle-open" onSubmit={openMonth}>
        <input type="month" value={newMonth} onChange={e => setNewMonth(e.target.value)} aria-label="정산할 달"/>
        <button type="submit" className="btn secondary mini"><Plus size={13}/> 월 정산 열기</button>
      </form>}
    </div>
    {months && !months.length && <ControlEmpty>아직 정산한 달이 없어요. {canEdit ? '위에서 달을 고르고 "월 정산 열기"를 누른 뒤 프로텔컴 파일을 올려 주세요.' : ''}</ControlEmpty>}
    {selected && <MonthView key={selected} month={selected} onChanged={loadMonths}/>}
  </div>;
}

function MonthView({ month, onChanged }: { month: string; onChanged: () => Promise<void> }) {
  const [data, setData] = useState<SettlementView | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [view, setView] = useState<View>('source');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setError('');
    try { setData(await settlementApi.get(month)); }
    catch (err) { setError(errorText(err, '정산을 불러오지 못했어요.')); }
  }, [month]);
  useEffect(() => { void load(); adLedgerApi.list().then(d => setEntries(d.items)).catch(() => setEntries([])); }, [load]);

  const run = async (label: string, fn: () => Promise<SettlementView>, message = '') => {
    setBusy(label); setError(''); setNotice('');
    try { const v = await fn(); setData(v); if (message) setNotice(message); await onChanged(); return v; }
    catch (err) { setError(errorText(err, '처리하지 못했어요.')); return null; }
    finally { setBusy(''); }
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const done: string[] = [];
    for (const file of [...files]) {
      setBusy(`${file.name} 읽는 중…`); setError('');
      try {
        const rows = await readSpreadsheetRows(file);
        const v = await settlementApi.upload(month, rows, file.name);
        setData(v);
        if (v.uploaded) done.push(`${v.uploaded.label} ${v.uploaded.count}줄`);
      } catch (err) { setError(`${file.name}: ${errorText(err, '올리지 못했어요.')}`); break; }
    }
    setBusy('');
    if (done.length) { setNotice(`올렸어요: ${done.join(', ')}`); await onChanged(); }
  };
  const uploadAdEfficiency = async (file: File | undefined) => {
    if (!file) return;
    setBusy(`${file.name} 읽는 중…`); setError(''); setNotice('');
    try {
      const sheets = await readWorkbookSheets(file);
      const v = await settlementApi.uploadAdEfficiency(month, sheets, file.name);
      setData(v);
      setNotice(`애드이피션시 파일을 올렸어요: 계정 ${v.uploaded?.count ?? 0}개`);
      await onChanged();
    } catch (err) { setError(`${file.name}: ${errorText(err, '올리지 못했어요.')}`); }
    finally { setBusy(''); }
  };

  if (!data) return error ? <div className="ctrl-form-error">{error}</div> : <ControlEmpty>불러오는 중...</ControlEmpty>;
  const { computed: c, month: m } = data;
  const closed = m.status === 'closed';
  const edit = data.canEdit && !closed;

  return <>
    <ControlPanel
      title={`${monthLabel(month)} 정산`}
      description={closed ? `마감함 · ${m.closedBy} · ${m.closedAt ? new Date(m.closedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : ''}. 마감 때 계산한 숫자로 보여요.` : '장부나 수수료율을 고치면 바로 다시 계산돼요. 확인이 끝나면 마감해 주세요.'}
      actions={<>
        <button type="button" className="btn secondary" disabled={!c.rows.length} onClick={() => void settlementApi.exportXlsx(month).catch(err => setError(errorText(err, '내려받지 못했어요.')))}><FileSpreadsheet size={15}/> 엑셀</button>
        {data.canEdit && (closed
          ? <button type="button" className="btn secondary" disabled={Boolean(busy)} onClick={() => { if (window.confirm('마감을 풀까요? 다시 장부 기준으로 계산돼요.')) void run('reopen', () => settlementApi.reopen(month), '마감을 풀었어요.'); }}><LockOpen size={15}/> 마감 풀기</button>
          : <button type="button" className="btn primary" disabled={Boolean(busy) || !c.rows.length} onClick={() => { if (window.confirm(`${monthLabel(month)} 정산을 마감할까요? 마감하면 지금 숫자로 고정돼요.`)) void run('close', () => settlementApi.close(month), '마감했어요.'); }}><Lock size={15}/> 마감</button>)}
      </>}>
      {notice && <div className="ctrl-notice">{notice}</div>}
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="settle-kpis">
        <div><span>총매출(공급가)</span><b>{won(c.report.total.amount)}</b></div>
        <div><span>하우투엠 수수료</span><b>{won(c.report.total.net)}</b></div>
        <div><span>수수료 지급</span><b>{won(c.report.total.paid)}</b></div>
        <div><span>실순익</span><b>{won(c.report.total.profit)}</b></div>
      </div>
      {c.warnings.length > 0 && <details className="settle-warn"><summary><AlertTriangle size={14}/> 확인할 점 {c.warnings.length}개</summary><ul>{c.warnings.slice(0, 60).map(w => <li key={w}>{w}</li>)}</ul></details>}
      <div className="ctrl-chip-row" role="tablist" aria-label="정산 화면">
        {VIEWS.map(([k, label]) => <button type="button" role="tab" aria-selected={view === k} key={k} className={`ctrl-chip${view === k ? ' active' : ''}`} onClick={() => setView(k)}>{label}{k === 'source' && c.unmatched.length ? ` · 못 맞춘 ${c.unmatched.length}` : ''}</button>)}
      </div>
    </ControlPanel>

    {view === 'source' && <SourceView data={data} entries={entries} edit={edit} busy={busy} onUpload={upload} onUploadAdEfficiency={uploadAdEfficiency} run={run}/>}
    {view === 'report' && <ReportView data={data}/>}
    {view === 'payouts' && <PayoutView data={data}/>}
    {view === 'allowance' && <AllowanceView data={data} edit={edit} run={run}/>}
    {view === 'tax' && <TaxView data={data} edit={edit} run={run}/>}
  </>;
}

type Run = (label: string, fn: () => Promise<SettlementView>, message?: string) => Promise<SettlementView | null>;

function SourceView({ data, entries, edit, busy, onUpload, onUploadAdEfficiency, run }: { data: SettlementView; entries: LedgerEntry[]; edit: boolean; busy: string; onUpload: (f: FileList | null) => Promise<void>; onUploadAdEfficiency: (f: File | undefined) => Promise<void>; run: Run }) {
  const { month: m, computed: c } = data;
  const [linking, setLinking] = useState<string>('');
  const [form, setForm] = useState<ManualItemInput>({ media: '구글', advertiserName: '', accountNo: '', amount: '', houseRate: '', memo: '' });
  const manual = c.rows.filter(r => r.source === 'manual');
  const adeff = c.rows.filter(r => r.source === 'adefficiency');
  const adeffFile = m.files.adeff;
  const add = async (ev: FormEvent) => {
    ev.preventDefault();
    const v = await run('add', () => settlementApi.addItem(m.month, form), '직접 입력 줄을 넣었어요.');
    if (v) setForm(f => ({ ...f, advertiserName: '', accountNo: '', amount: '', memo: '' }));
  };
  return <>
    <ControlPanel title="프로텔컴 파일" description="정산, 수수료정산, 세금계산서 위임 파일을 한꺼번에 골라도 돼요. 어떤 파일인지는 머리줄을 보고 알아봐요. 같은 종류를 다시 올리면 그 종류만 새로 바뀌어요.">
      <div className="settle-files">
        {Object.entries(FILE_LABEL).map(([k, label]) => {
          const f = m.files[k];
          return <div key={k} className={`settle-file${f ? ' done' : ''}`}><b>{label}</b><span>{f ? `${f.name || '파일'} · ${f.count}줄 · ${f.by}` : '아직 안 올림'}</span></div>;
        })}
      </div>
      {edit && <div className="ad-ledger-zip"><label className="btn primary"><Upload size={15}/> 프로텔컴 파일 올리기<input type="file" multiple hidden accept=".xls,.xlsx,.csv,.txt,.html,.htm" disabled={Boolean(busy)} onChange={e => { void onUpload(e.target.files); e.target.value = ''; }}/></label></div>}
      {busy && <p className="ctrl-muted">{busy}</p>}
      {Object.keys(m.houseRates).length > 0 && <p className="ctrl-muted">하우투엠 수수료율(프로텔컴 수수료정산): {Object.entries(m.houseRates).map(([k, v]) => `${k} ${v}%`).join(' · ')}</p>}
    </ControlPanel>

    <ControlPanel title="애드이피션시 파일" description="애드이피션시에서 받은 통합 정산내역서(구글·크리테오)를 올려 주세요. 계정상세 시트의 계정별 광고비와 수수료를 그대로 가져와요. 구글은 KIP 인정금액 기준 수수료라 파일에 적힌 수수료 금액을 하우투엠 수수료로 써요. 다시 올리면 애드이피션시 줄만 새로 바뀌어요.">
      <div className="settle-files">
        <div className={`settle-file${adeffFile ? ' done' : ''}`}><b>통합 정산내역서(계정상세)</b><span>{adeffFile ? `${adeffFile.name || '파일'} · 계정 ${adeffFile.count}개 · ${adeffFile.by}` : '아직 안 올림'}</span></div>
      </div>
      {edit && <div className="ad-ledger-zip"><label className="btn primary"><Upload size={15}/> 애드이피션시 파일 올리기<input type="file" hidden accept=".xlsx,.xls" disabled={Boolean(busy)} onChange={e => { void onUploadAdEfficiency(e.target.files?.[0]); e.target.value = ''; }}/></label></div>}
      {adeff.length > 0 && <div className="ctrl-table-wrap" data-no-universal-filter>
        <table className="ctrl-table wide ad-ledger-table settle-num"><thead><tr><th>매체</th><th>광고주</th><th>계정</th><th>광고비</th><th>하우투엠 수수료</th><th>담당</th><th>메모</th></tr></thead>
          <tbody>{adeff.map(r => <tr key={r.id}><td>{r.media}</td><td>{r.advertiserName}</td><td>{r.accountNo}</td><td>{num(r.amount)}</td><td>{num(r.net)}</td><td>{r.owner || '-'}</td><td>{r.memo}</td></tr>)}
            <tr className="settle-sum"><td>합계</td><td/><td/><td>{num(adeff.reduce((s, r) => s + r.amount, 0))}</td><td>{num(adeff.reduce((s, r) => s + r.net, 0))}</td><td/><td/></tr></tbody></table>
      </div>}
    </ControlPanel>

    <ControlPanel title={`장부와 못 맞춘 계정 ${c.unmatched.length}개`} description="계정 아이디가 장부에 없어서 영업 경로·담당을 모르는 줄이에요. 장부에 계정을 넣거나, 여기서 장부 계정에 바로 이어 주세요. 이 줄은 하우투엠 매출로만 잡혀요.">
      {!c.unmatched.length ? <ControlEmpty>모든 계정을 장부와 맞췄어요.</ControlEmpty> : <div className="ctrl-table-wrap" data-no-universal-filter>
        <table className="ctrl-table wide ad-ledger-table"><thead><tr><th>출처</th><th>상품</th><th>광고주</th><th>계정</th><th>광고금액</th><th>장부 계정에 잇기</th></tr></thead>
          <tbody>{c.unmatched.map(r => <tr key={r.id}>
            <td>{r.source === 'adefficiency' ? '애드이피션시' : '프로텔컴'}</td><td>{r.product}</td><td>{r.advertiserName}</td><td>{r.accountNo}</td><td>{won(r.amount)}</td>
            <td>{edit && (linking === r.id
              ? <div className="settle-link"><EntryPicker entries={entries} value="" onChange={e => { if (e) void run('link', () => settlementApi.linkItem(m.month, r.id, e.id), `${r.advertiserName}을(를) ${e.advertiserName}에 이었어요.`).then(() => setLinking('')); }}/><button type="button" className="btn secondary mini" onClick={() => setLinking('')}>닫기</button></div>
              : <button type="button" className="btn secondary mini" onClick={() => setLinking(r.id)}>계정 고르기</button>)}</td>
          </tr>)}</tbody></table>
      </div>}
    </ControlPanel>

    <ControlPanel title="직접 입력(파일에 없는 매체)" description="메타, 모비온, 당근, 틱톡처럼 프로텔컴·애드이피션시 파일에 없는 매체는 계정별로 넣어 주세요. 계정 아이디가 장부와 같으면 영업 경로·담당이 자동으로 붙어요.">
      {manual.length > 0 && <div className="ctrl-table-wrap" data-no-universal-filter>
        <table className="ctrl-table wide ad-ledger-table"><thead><tr><th>매체</th><th>광고주</th><th>계정</th><th>광고금액</th><th>하우투엠 율</th><th>담당</th><th>메모</th>{edit && <th/>}</tr></thead>
          <tbody>{manual.map(r => <tr key={r.id}><td>{r.media}</td><td>{r.advertiserName}</td><td>{r.accountNo}</td><td>{won(r.amount)}</td><td>{r.houseRate}%</td><td>{r.owner || '-'}</td><td>{r.memo}</td>
            {edit && <td><button type="button" className="icon-btn danger" aria-label="지우기" onClick={() => void run('remove', () => settlementApi.removeItem(m.month, r.id), '지웠어요.')}><Trash2 size={15}/></button></td>}</tr>)}</tbody></table>
      </div>}
      {edit && <form className="settle-manual" onSubmit={add}>
        <label>매체<input list="settle-media" value={form.media} onChange={e => setForm({ ...form, media: e.target.value })} required/></label>
        <datalist id="settle-media">{['구글', '크리테오', 'Meta', '모비온', '당근', '틱톡', 'ADN', '기타'].map(x => <option key={x} value={x}/>)}</datalist>
        <label>광고주<input value={form.advertiserName} onChange={e => setForm({ ...form, advertiserName: e.target.value })} required/></label>
        <label>계정 아이디<input value={form.accountNo} onChange={e => setForm({ ...form, accountNo: e.target.value })}/></label>
        <label>광고금액(공급가)<input value={form.amount} inputMode="numeric" onChange={e => setForm({ ...form, amount: e.target.value })} placeholder="예: 1,160,327" required/></label>
        <label>하우투엠 율(%)<input value={form.houseRate} inputMode="decimal" onChange={e => setForm({ ...form, houseRate: e.target.value })} placeholder="예: 구글 4" required/></label>
        <label>메모<input value={form.memo} onChange={e => setForm({ ...form, memo: e.target.value })}/></label>
        <button type="submit" className="btn primary" disabled={Boolean(busy)}><Plus size={14}/> 넣기</button>
      </form>}
    </ControlPanel>
  </>;
}

function ReportView({ data }: { data: SettlementView }) {
  const r = data.computed.report;
  const medias = useMemo(() => r.byMedia.map(x => x.media), [r]);
  return <>
    <ControlPanel title="매체별 매출 내역">
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide settle-num"><thead><tr><th>매체</th><th>공급가액(매출)</th><th>수수료</th><th>부가세</th><th>합계</th></tr></thead>
        <tbody>{r.byMedia.map(x => <tr key={x.media}><td>{x.media}</td><td>{num(x.amount)}</td><td>{num(x.net)}</td><td>{num(x.vat)}</td><td>{num(x.total)}</td></tr>)}
          <tr className="settle-sum"><td>합계</td><td>{num(r.total.amount)}</td><td>{num(r.total.net)}</td><td>{num(r.total.net * 0.1)}</td><td>{num(r.total.net * 1.1)}</td></tr></tbody></table></div>
    </ControlPanel>
    <ControlPanel title="담당별 매출 내역" description="내부 영업자는 사람마다, 재대행사·프리랜서는 묶어서 보여요. 수수료지급은 영업 경로와 광고주에게 주는 수수료를 더한 값이에요.">
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide settle-num"><thead><tr><th>담당</th><th>총매출</th><th>순매출</th><th>수수료지급</th><th>실순익</th></tr></thead>
        <tbody>{r.byOwner.map(o => <tr key={o.owner || '-'}><td>{o.owner || '미지정'}</td><td>{num(o.amount)}</td><td>{num(o.net)}</td><td>{num(o.paid)}</td><td>{num(o.profit)}</td></tr>)}
          <tr className="settle-sum"><td>합계</td><td>{num(r.total.amount)}</td><td>{num(r.total.net)}</td><td>{num(r.total.paid)}</td><td>{num(r.total.profit)}</td></tr></tbody></table></div>
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide settle-num"><thead><tr><th>담당</th>{medias.map(x => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{r.byOwner.map(o => <tr key={o.owner || '-'}><td>{o.owner || '미지정'}</td>{medias.map(x => <td key={x}>{o.byMedia[x] ? num(o.byMedia[x]) : ''}</td>)}</tr>)}</tbody></table></div>
    </ControlPanel>
  </>;
}

function PayoutView({ data }: { data: SettlementView }) {
  const p = data.computed.payouts;
  const biz = p.filter(x => x.mode === 'business');
  const per = p.filter(x => x.mode === 'personal');
  const [open, setOpen] = useState('');
  const detail = (name: string) => {
    const x = p.find(y => `${y.mode}|${y.name}` === name);
    return x ? <tr className="settle-detail"><td colSpan={5}><table className="ctrl-table"><thead><tr><th>지급구분</th><th>기준매출</th><th>지급기준</th><th>지급액</th></tr></thead>
      <tbody>{x.lines.map((l, i) => <tr key={i}><td>{l.label}</td><td>{num(l.base)}</td><td>{l.rate === null ? '율 없음' : `${l.rate}%`}</td><td>{num(l.pay)}</td></tr>)}</tbody></table></td></tr> : null;
  };
  const row = (x: typeof p[number], cells: ReactNode[]) => {
    const key = `${x.mode}|${x.name}`;
    return [<tr key={key} className="settle-click" onClick={() => setOpen(open === key ? '' : key)}><td><b>{x.name}</b><span className="ctrl-cell-sub">{x.kindLabel}</span></td>{cells}</tr>, open === key ? <Fragment key={`${key}-d`}>{detail(key)}</Fragment> : null];
  };
  return <>
    <ControlPanel title={`사업자 지급 ${biz.length}곳`} description="공급가액에 부가세 10%를 더해 보내요. 줄을 누르면 매체별 기준매출과 율이 보여요.">
      {!biz.length ? <ControlEmpty>사업자 지급할 곳이 없어요. HOWTOM HQ &gt; 정산 &gt; 수수료율에서 영업 경로 율을 넣었는지 확인해 주세요.</ControlEmpty>
        : <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide settle-num"><thead><tr><th>받는 곳</th><th>공급가액</th><th>부가세</th><th>송금액</th></tr></thead>
          <tbody>{biz.flatMap(x => row(x, [<td key="s">{num(x.supply)}</td>, <td key="v">{num(x.vat)}</td>, <td key="t">{num(x.transfer)}</td>]))}
            <tr className="settle-sum"><td>합계</td><td>{num(biz.reduce((s, x) => s + (x.supply || 0), 0))}</td><td>{num(biz.reduce((s, x) => s + (x.vat || 0), 0))}</td><td>{num(biz.reduce((s, x) => s + x.transfer, 0))}</td></tr></tbody></table></div>}
    </ControlPanel>
    <ControlPanel title={`개인 지급 ${per.length}명`} description="지급총액에서 소득세 3%와 주민세(소득세의 10%)를 10원 아래 버려서 떼요.">
      {!per.length ? <ControlEmpty>개인 지급할 사람이 없어요.</ControlEmpty>
        : <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide settle-num"><thead><tr><th>받는 사람</th><th>지급총액</th><th>소득세</th><th>주민세</th><th>송금액</th></tr></thead>
          <tbody>{per.flatMap(x => row(x, [<td key="g">{num(x.gross)}</td>, <td key="i">{num(x.incomeTax)}</td>, <td key="l">{num(x.localTax)}</td>, <td key="t">{num(x.transfer)}</td>]))}
            <tr className="settle-sum"><td>합계</td><td>{num(per.reduce((s, x) => s + (x.gross || 0), 0))}</td><td>{num(per.reduce((s, x) => s + (x.incomeTax || 0), 0))}</td><td>{num(per.reduce((s, x) => s + (x.localTax || 0), 0))}</td><td>{num(per.reduce((s, x) => s + x.transfer, 0))}</td></tr></tbody></table></div>}
      <p className="ctrl-muted">계좌번호는 여기에 저장하지 않아요. 송금은 지금처럼 은행에서 해 주세요.</p>
    </ControlPanel>
  </>;
}

const RULE_FIELDS: Array<[keyof AllowanceRules, string, string]> = [
  ['minSales', '수당 시작 매출(원)', '이 매출 미만이면 수당 없음'], ['upperSales', '높은 구간 매출(원)', '일반 매출이 이 값 이상이면 높은 율'],
  ['baseRate', '일반 매출 율(%)', ''], ['upperRate', '높은 구간 율(%)', '시작 매출을 넘는 일반 매출에'], ['feeRate', '수수료 계정 율(%)', ''], ['excludeAbove', '제외할 광고주 수수료율(%)', '이 율을 넘는 계정은 수당 매출에서 뺌'],
];

function AllowanceView({ data, edit, run }: { data: SettlementView; edit: boolean; run: Run }) {
  const c = data.computed;
  const [rules, setRules] = useState<AllowanceRules>(c.rules);
  useEffect(() => { setRules(c.rules); }, [c.rules]);
  return <>
    <ControlPanel title="영업수당" description="내부 영업자가 담당한 계정과, 장부 수수료 칸에 '○○ 수수료지급'으로 적힌 계정(수수료 매출)으로 계산해요. 수수료 계정은 1%, 일반 매출은 구간에 따라 3%·4%예요. 장부 추가 수당 칸은 '함께 관리 수당' 줄로 더해져요.">
      {!c.allowances.length ? <ControlEmpty>영업수당 대상이 없어요. 영업 경로 구분을 "내부 영업자"로 정했는지 확인해 주세요.</ControlEmpty>
        : c.allowances.map(a => <div key={a.name} className="settle-allow">
          <div className="settle-allow-head"><b>{a.name}</b><span>일반 {won(a.general)} · 수수료 {won(a.fee)}{a.excluded ? ` · 제외 ${won(a.excluded)}` : ''}</span><b className="settle-allow-total">{won(a.total)}</b></div>
          {a.note && <p className="ctrl-muted">{a.note}</p>}
          {a.lines.length > 0 && <table className="ctrl-table settle-num"><thead><tr><th>구분</th><th>정산매출</th><th>율</th><th>수당</th></tr></thead>
            <tbody>{a.lines.map((l, i) => <tr key={i}><td>{l.label}</td><td>{num(l.base)}</td><td>{l.rate}%</td><td>{num(l.pay)}</td></tr>)}</tbody></table>}
        </div>)}
      <p className="ctrl-muted">함께 관리 수당은 장부의 "추가 수당" 칸으로 계산하고, 영업수당 기준(최소 매출)과 상관없이 매달 나가요.</p>
    </ControlPanel>
    <ControlPanel title="영업수당 기준" description="이 달에만 적용돼요. 바꾸면 바로 다시 계산해요.">
      <div className="settle-rules">{RULE_FIELDS.map(([k, label, hint]) => <label key={k}>{label}<input inputMode="decimal" disabled={!edit} value={String(rules[k] ?? '')} onChange={e => setRules({ ...rules, [k]: e.target.value as unknown as number })}/>{hint && <small>{hint}</small>}</label>)}</div>
      {edit && <button type="button" className="btn secondary" onClick={() => void run('rules', () => settlementApi.saveRules(data.month.month, Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, Number(v)])) as AllowanceRules, data.month.houseRates), '영업수당 기준을 저장했어요.')}>기준 저장</button>}
    </ControlPanel>
  </>;
}

function TaxView({ data, edit, run }: { data: SettlementView; edit: boolean; run: Run }) {
  const t = data.computed.tax;
  const [memo, setMemo] = useState<Record<string, string>>({});
  const total = t.reduce((s, x) => s + (x.status === 'skip' ? 0 : x.total), 0);
  return <ControlPanel title={`세금계산서 발행 목록 ${t.length}건`} description={`세금계산서 위임 계정이에요. 발행 서비스(팝빌·바로빌 등)를 아직 잇지 않아서 여기서 바로 발행하지는 않아요. 발행하면 상태를 바꿔 주세요. 발행할 합계 ${won(total)}.`}>
    {!t.length ? <ControlEmpty>세금계산서 위임 파일을 아직 올리지 않았어요.</ControlEmpty>
      : <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide ad-ledger-table"><thead><tr><th>광고주</th><th>계정</th><th>사업자등록번호</th><th>공급가</th><th>세액</th><th>합계</th><th>상태</th><th>메모</th></tr></thead>
        <tbody>{t.map(x => <tr key={x.id}>
          <td><b>{x.advertiserName}</b><span className="ctrl-cell-sub">{x.product}</span></td>
          <td>{x.accountNo}</td>
          <td>{x.businessNo || <ControlStatus tone="warning">{x.missing || '없음'}</ControlStatus>}</td>
          <td>{num(x.supply)}</td><td>{num(x.vat)}</td><td>{num(x.total)}</td>
          <td>{edit ? <select value={x.status} onChange={e => void run('tax', () => settlementApi.setTax(data.month.month, x.id, e.target.value as SettlementTaxStatus, memo[x.id] ?? x.memo))}>
            {(Object.keys(TAX_STATUS_LABEL) as SettlementTaxStatus[]).map(s => <option key={s} value={s}>{TAX_STATUS_LABEL[s]}</option>)}</select> : TAX_STATUS_LABEL[x.status]}</td>
          <td>{edit ? <input className="settle-memo" value={memo[x.id] ?? x.memo} onChange={e => setMemo({ ...memo, [x.id]: e.target.value })}
            onBlur={() => { if ((memo[x.id] ?? x.memo) !== x.memo) void run('tax', () => settlementApi.setTax(data.month.month, x.id, x.status, memo[x.id] ?? '')); }} placeholder="예: 선발급, 잔액"/> : x.memo}</td>
        </tr>)}</tbody></table></div>}
  </ControlPanel>;
}

/** 업무 > 정산 > 수수료율: 영업 경로(재대행사·프리랜서)별 매체 수수료율, 지급 방식 */
export function SettlementRatesPage() {
  const [partners, setPartners] = useState<RatePartner[] | null>(null);
  const [media, setMedia] = useState<string[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { rates: PartnerRates; payMode: string }>>({});
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    settlementApi.partners().then(r => { setPartners(r.partners); setMedia(r.media); setCanEdit(r.canEdit); }).catch(err => setError(errorText(err, '불러오지 못했어요.')));
  }, []);
  const [showEnded, setShowEnded] = useState(false);
  const endedCount = (partners ?? []).filter(p => p.endedOn).length;
  const list = (partners ?? []).filter(p => (showAll || p.kind === 'agency' || p.kind === 'freelancer') && (showEnded || !p.endedOn));
  const toggleEnd = async (p: RatePartner) => {
    const ending = !p.endedOn;
    if (ending && !window.confirm(`${p.name}을(를) 거래 종료할까요?\n수수료율 카드와 목록에서 숨겨지고, 지난 정산과 장부 기록은 그대로 남아요.${p.activeCount ? `\n아직 운영 중인 계정이 ${p.activeCount}개 있어요. 정산은 그 계정대로 계속 계산돼요.` : ''}`)) return;
    setError(''); setNotice('');
    try {
      await adLedgerApi.endPartner(p.id, ending);
      const r = await settlementApi.partners(); setPartners(r.partners);
      setNotice(ending ? `${p.name}을(를) 거래 종료했어요.` : `${p.name}을(를) 다시 시작했어요.`);
    } catch (e) { setError(errorText(e, '바꾸지 못했어요.')); }
  };
  const draftOf = (p: RatePartner) => drafts[p.id] || { rates: p.rates, payMode: p.payMode };
  const setRate = (p: RatePartner, key: string, field: 'rate' | 'feeRate', value: string) => {
    const d = draftOf(p);
    const cur = { ...(d.rates[key] || {}) } as Record<string, unknown>;
    cur[field] = value;
    setDrafts({ ...drafts, [p.id]: { ...d, rates: { ...d.rates, [key]: cur as { rate?: number; feeRate?: number } } } });
  };
  const save = async (p: RatePartner) => {
    setError(''); setNotice('');
    try {
      const d = draftOf(p);
      const r = await settlementApi.saveRates(p.id, d.rates, d.payMode);
      setPartners(r.partners);
      setDrafts(prev => { const n = { ...prev }; delete n[p.id]; return n; });
      setNotice(`${p.name} 수수료율을 저장했어요.`);
    } catch (err) { setError(errorText(err, '저장하지 못했어요.')); }
  };
  return <div className="ctrl-page ad-ledger settlement" data-no-action-modal>
    <PageHeader title="수수료율" description="재대행사·프리랜서에게 주는 매체별 수수료율이에요. '수수료 계정'은 장부 수수료 칸이 있는 계정(예: 아토모스/수)에 쓰는 율이에요. 계정 하나만 다르면 광고계정 장부에서 그 계정의 '영업 경로 수수료율(예외)'에 적어 주세요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {notice && <div className="ctrl-notice">{notice}</div>}
    {canEdit && <RateImport onApplied={(next, message) => { setPartners(next); setDrafts({}); setNotice(message); }}/>}
    {canEdit && <BonusMigrate onDone={message => setNotice(message)}/>}
    <label className="ad-ledger-toggle"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)}/> 내부 영업자·미분류도 보기</label>
    {endedCount > 0 && <label className="ad-ledger-toggle"><input type="checkbox" checked={showEnded} onChange={e => setShowEnded(e.target.checked)}/> 거래 종료한 영업 경로도 보기 ({endedCount})</label>}
    {!partners && !error && <ControlEmpty>불러오는 중...</ControlEmpty>}
    {partners && !list.length && <ControlEmpty>재대행사·프리랜서로 정한 영업 경로가 없어요. 광고계정 장부 &gt; 영업 경로에서 구분을 정해 주세요.</ControlEmpty>}
    {list.map(p => {
      const d = draftOf(p);
      const dirty = Boolean(drafts[p.id]);
      return <ControlPanel key={p.id} title={p.name} description={`${PARTNER_KIND_LABEL[p.kind]}${p.endedOn ? ` · ${p.endedOn} 거래 종료` : ''}${p.activeCount ? ` · 운영 중 계정 ${p.activeCount}개` : ''}`}
        actions={canEdit ? <>
          <button type="button" className="btn secondary" onClick={() => void toggleEnd(p)}>{p.endedOn ? '다시 시작' : '거래 종료'}</button>
          <select value={d.payMode || (p.kind === 'freelancer' ? 'personal' : 'business')} onChange={e => setDrafts({ ...drafts, [p.id]: { ...d, payMode: e.target.value } })} aria-label="지급 방식">
            <option value="business">사업자 지급(부가세 10%)</option><option value="personal">개인 지급(3.3% 원천)</option>
          </select>
          <button type="button" className="btn primary" disabled={!dirty} onClick={() => void save(p)}>저장</button>
        </> : undefined}>
        <div className="settle-rate-grid">
          <span/><b>일반 계정</b><b>수수료 계정</b>
          {media.map(k => [
            <span key={`${k}-l`}>{k}</span>,
            <input key={`${k}-r`} inputMode="decimal" disabled={!canEdit} value={String(d.rates[k]?.rate ?? '')} onChange={e => setRate(p, k, 'rate', e.target.value)} placeholder="%"/>,
            <input key={`${k}-f`} inputMode="decimal" disabled={!canEdit} value={String(d.rates[k]?.feeRate ?? '')} onChange={e => setRate(p, k, 'feeRate', e.target.value)} placeholder="%"/>,
          ])}
        </div>
      </ControlPanel>;
    })}
  </div>;
}

/** 하우투엠이 만든 월 수수료정산 엑셀에서 율·구분·지급 방식·계정 예외를 읽어 빈 칸만 채우기 */
function RateImport({ onApplied }: { onApplied: (partners: RatePartner[], message: string) => void }) {
  const [sheets, setSheets] = useState<Array<{ name: string; rows: string[][] }> | null>(null);
  const [fileName, setFileName] = useState('');
  const [plan, setPlan] = useState<RateImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async (file?: File) => {
    if (!file) return;
    setBusy(true); setError(''); setPlan(null);
    try {
      const s = await readWorkbookSheets(file);
      const r = await settlementApi.importRates(s, file.name, false);
      setSheets(s); setFileName(file.name); setPlan(r.plan);
    } catch (err) { setError(errorText(err, '파일을 읽지 못했어요.')); }
    finally { setBusy(false); }
  };
  const apply = async () => {
    if (!sheets) return;
    setBusy(true); setError('');
    try {
      const r = await settlementApi.importRates(sheets, fileName, true);
      const p = r.plan.partners.filter(x => Object.keys(x.set).length).length;
      const e = r.plan.entries.filter(x => Object.keys(x.set).length).length;
      onApplied(r.partners || [], `수수료정산 파일에서 영업 경로 ${p}곳, 장부 계정 ${e}개의 빈 칸을 채웠어요.`);
      setPlan(null); setSheets(null);
    } catch (err) { setError(errorText(err, '넣지 못했어요.')); }
    finally { setBusy(false); }
  };
  const fillCount = plan ? plan.partners.filter(x => x.filled.length).length + plan.entries.filter(x => x.filled.length).length : 0;
  return <ControlPanel title="수수료정산 파일에서 가져오기" description="하우투엠이 매달 만드는 수수료정산 엑셀(지급list와 사람마다 정산내역서 시트)을 고르면 지급기준(율), 재대행사·프리랜서·지원팀 구분, 사업자·개인 지급, 계정 예외 율(예: 돌쇠네 10%), 광고주 지급 받는 사람·율을 읽어요. 이미 적힌 값은 바꾸지 않고 빈 칸만 채워요. 송금 목록(계좌번호) 시트는 읽지 않아요.">
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="ad-ledger-zip">
      <label className="btn secondary"><Upload size={15}/> 수수료정산 엑셀 고르기<input type="file" hidden accept=".xlsx,.xls" disabled={busy} onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }}/></label>
      {busy && <span className="ctrl-muted">읽는 중…</span>}
    </div>
    {plan && <>
      <p className="ctrl-muted">{fileName}: 영업 경로 {plan.partners.length}곳, 장부 계정 {plan.entries.length}개를 찾았어요. 아래를 보고 "빈 칸에 넣기"를 눌러 주세요.</p>
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide ad-ledger-table">
        <thead><tr><th>영업 경로 · 계정</th><th>시트</th><th>채울 값</th><th>그대로 둘 값</th></tr></thead>
        <tbody>
          {plan.partners.map(p => <tr key={`p${p.id}`}><td><b>{p.name}</b></td><td>{p.sheet}</td><td>{p.filled.join(', ') || '-'}</td><td className="ctrl-muted">{p.kept.join(', ')}</td></tr>)}
          {plan.entries.map(x => <tr key={`e${x.id}`}><td>{x.label}</td><td>{x.sheet}</td><td>{x.filled.join(', ') || '-'}</td><td className="ctrl-muted">{x.kept.join(', ')}</td></tr>)}
        </tbody></table></div>
      {plan.notes.length > 0 && <details className="settle-warn"><summary><AlertTriangle size={14}/> 장부에서 못 찾은 것 {plan.notes.length}개</summary><ul>{plan.notes.map(n => <li key={n}>{n}</li>)}</ul></details>}
      <div className="ctrl-action-line">
        <button type="button" className="btn primary" disabled={busy || !fillCount} onClick={() => void apply()}>빈 칸에 넣기</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => { setPlan(null); setSheets(null); }}>취소</button>
      </div>
    </>}
  </ControlPanel>;
}

/** 정산 화면 문지기: 대표(최고관리자)와 '정산 담당' 역할만. 서버도 같은 기준으로 막습니다. */
/** 장부 수수료 칸에 "내부 영업자 수수료지급"으로 들어간 계정을 추가 수당(함께 관리) 칸으로 옮기기 */
function BonusMigrate({ onDone }: { onDone: (message: string) => void }) {
  const [plan, setPlan] = useState<{ count: number; items: Array<{ id: string; label: string; partnerName: string; recipient: string; rate: number }> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { adLedgerApi.bonusMigrate(false).then(setPlan).catch(() => setPlan(null)); }, []);
  if (!plan || !plan.count) return null;
  const apply = async () => {
    if (!window.confirm(`${plan.count}개 계정의 수수료 칸을 추가 수당 칸으로 옮길까요?`)) return;
    setBusy(true); setError('');
    try { const r = await adLedgerApi.bonusMigrate(true); setPlan({ count: 0, items: [] }); onDone(`${r.moved}개 계정을 추가 수당 칸으로 옮겼어요.`); }
    catch (e) { setError(errorText(e, '옮기지 못했어요.')); } finally { setBusy(false); }
  };
  return <ControlPanel title="추가 수당 칸으로 옮기기" description="장부 수수료 칸에 내부 영업자 이름으로 들어간 계정이에요(예: 아토모스 계정 + 이선훈 1%). 옮기면 수수료 칸은 비고 추가 수당 칸에 들어가며, 정산에서 영업수당 기준과 상관없이 매달 함께 관리 수당으로 나가요.">
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr><th>계정</th><th>영업 경로</th><th>추가 수당</th></tr></thead>
      <tbody>{plan.items.slice(0, 50).map(x => <tr key={x.id}><td>{x.label}</td><td>{x.partnerName || '-'}</td><td>{x.recipient} {x.rate}%</td></tr>)}</tbody></table></div>
    {plan.count > 50 && <p className="ctrl-muted">외 {plan.count - 50}개</p>}
    <button type="button" className="btn primary" disabled={busy} onClick={() => void apply()}>{plan.count}개 옮기기</button>
  </ControlPanel>;
}

export function SettlementGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (canSeeSettlement(user)) return <>{children}</>;
  return <div className="ctrl-page"><PageHeader title="정산" description=""/><ControlEmpty>정산은 대표님과 '정산 담당' 역할이 있는 사람만 볼 수 있어요. 필요하면 대표님께 팀원 관리에서 '정산 담당' 역할을 받아 주세요.</ControlEmpty></div>;
}
