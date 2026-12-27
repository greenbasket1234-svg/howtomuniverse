import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Eye, FileArchive, FileSpreadsheet, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ModalPortal } from '../components/ModalPortal';
import { PageHeader } from '../components/PageHeader';
import { ProgressSummary, type BarPart } from './CompanyUi';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { LedgerPager } from './LedgerPager';
import { adLedgerApi, COMMISSION_LABEL, LEDGER_PAGE_SIZE, STATUS_LABEL, TAX_LABEL, type LedgerCommissionMode, type LedgerEntry, type LedgerPartner, type LedgerTaxMode } from './adLedgerApi';
import {
  adRequestsApi, emptyRequestFilters, notifyLedgerRequestsChanged, filterRequests, FUNDS_TYPE_LABEL, fundsTotals, readBoardBackupPosts, REQUEST_KIND_LABEL, REQUEST_STATUS_LABEL, requestSummary,
  TAX_COMPANY_LABEL, TAX_TARGET_LABEL, taxMonthLabel, type TaxCompany, type TaxTarget,
  type AnyPayload, type BoardPost, type FundsType, type LedgerRequest, type RequestFilters, type RequestImportPreview, type RequestKind, type RequestStatus,
  type CompleteOptions, type CompletePlan, type PartnerSetup,
} from './adRequestsApi';

const KINDS: RequestKind[] = ['new', 'change', 'commission', 'funds', 'tax'];
const FUNDS_TYPES: FundsType[] = ['charge', 'refund', 'deposit', 'settle', 'other'];

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}
function day(value: string | null) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
}
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
function statusTone(s: RequestStatus) {
  return s === 'pending' ? 'warning' : s === 'done' ? 'success' : 'neutral';
}
function entryLabel(e: LedgerEntry) {
  return [e.media, e.advertiserName, e.accountNo].filter(Boolean).join(' · ');
}

/** 업무 > 업무요청 화면. kind가 있으면 그 종류만(메뉴 탭), 주소의 ?q=는 검색어(장부의 요청 내역 버튼). */
export function AdLedgerRequestsPage({ kind }: { kind?: RequestKind }) {
  const [params, setParams] = useSearchParams();
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [partners, setPartners] = useState<LedgerPartner[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState('');
  const loadLedger = useCallback(async () => {
    try { const d = await adLedgerApi.list(); setEntries(d.items); setPartners(d.partners); setCanEdit(d.canEdit); }
    catch (err) { setError(errorText(err, '장부를 불러오지 못했어요.')); }
  }, []);
  useEffect(() => { void loadLedger(); }, [loadLedger]);
  return <div className="ctrl-page ad-ledger" data-no-action-modal>
    <PageHeader title={kind ? `업무요청 · ${REQUEST_KIND_LABEL[kind]}` : '업무요청'} description={kind === 'tax' ? '네이버웍스 세금계산서 게시판을 옮겼어요. 발행 요청을 모으고, 홈택스나 발행 프로그램에서 발행한 뒤 "발행 완료"를 눌러요. 유니버스가 직접 발행하지는 않아요.' : '네이버웍스 정산 게시판(신규·이관 신청, 내용 변경, 수수료지급, 광고비 입출금, 세금계산서)을 옮겼어요. 처리 완료를 누르면 신규·변경·수수료 요청은 광고계정 장부에 바로 반영돼요.'}/>
    {error && <div className="ctrl-form-error">{error}</div>}
    <AdLedgerRequests kind={kind} entries={entries} partners={partners} canEdit={canEdit} query={params.get('q') || ''} openId={params.get('open') || ''} onOpened={() => setParams(prev => { const next = new URLSearchParams(prev); next.delete('open'); return next; }, { replace: true })} onLedgerChanged={loadLedger}/>
  </div>;
}

const STATUS_BAR_TONE: Record<RequestStatus, BarPart['tone']> = { pending: 'orange', done: 'purple', rejected: 'gray' };

/** 요청 목록(종류 하나 또는 전체) */
export function AdLedgerRequests({ kind, entries, partners, canEdit, query, openId, onOpened, onLedgerChanged }: {
  kind?: RequestKind;
  /** 알림 링크(?open=요청 id)로 들어오면 그 요청을 바로 열어요 */
  openId?: string;
  onOpened?: () => void;
  entries: LedgerEntry[];
  partners: LedgerPartner[];
  canEdit: boolean;
  query: string;
  onLedgerChanged: () => Promise<void>;
}) {
  const [items, setItems] = useState<LedgerRequest[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [filters, setFilters] = useState<RequestFilters>({ ...emptyRequestFilters, kind: kind || '' });
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<{ id: string; kind: RequestKind; entryId: string; payload: AnyPayload; memo: string } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  useEffect(() => { if (openId) { setViewing(openId); onOpened?.(); } }, [openId, onOpened]);
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoadError('');
    try { const r = await adRequestsApi.list(); setItems(r.items); }
    catch (error) { setLoadError(errorText(error, '요청을 불러오지 못했어요.')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setFilters(f => ({ ...f, query })); }, [query]);
  useEffect(() => { setFilters(f => ({ ...f, kind: kind || '' })); }, [kind]);
  const all = useMemo(() => items ?? [], [items]);
  const countOf = (s: RequestStatus) => all.filter(r => r.status === s && (!kind || r.kind === kind)).length;

  const shown = useMemo(() => filterRequests(all, filters), [all, filters]);
  useEffect(() => { setPage(1); }, [filters]);
  const pageCount = Math.max(1, Math.ceil(shown.length / LEDGER_PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageItems = shown.slice((safePage - 1) * LEDGER_PAGE_SIZE, safePage * LEDGER_PAGE_SIZE);
  const totals = useMemo(() => fundsTotals(shown), [shown]);
  const setF = (patch: Partial<RequestFilters>) => setFilters(prev => ({ ...prev, ...patch }));
  const filtered = Boolean(filters.query || filters.status || filters.month);

  const [completing, setCompleting] = useState<{ request: LedgerRequest; plan: CompletePlan } | null>(null);
  const complete = async (r: LedgerRequest, options?: CompleteOptions) => {
    if (!options) {
      if (r.kind === 'new' || r.kind === 'commission') {
        setBusy(r.id);
        try {
          const plan = await adRequestsApi.completePlan(r.id);
          if (plan.card || plan.newPartner) { setCompleting({ request: r, plan }); return; }
        } catch { /* 계획을 못 읽으면 예전처럼 확인만 */ } finally { setBusy(''); }
      }
      const what = r.kind === 'new' ? '장부에 새 줄이 생겨요.' : r.kind === 'change' ? '장부 계정에 바뀐 칸이 반영돼요.' : r.kind === 'commission' ? (r.entryId ? '장부 계정의 수수료 칸이 바뀌어요.' : '장부 계정을 고르지 않아 장부는 그대로예요.') : r.kind === 'tax' ? '세금계산서는 홈택스나 발행 프로그램에서 직접 발행한 뒤 눌러 주세요. 장부는 그대로예요.' : '장부는 그대로예요.';
      if (!window.confirm(`"${r.title}" 요청을 ${r.kind === 'tax' ? '발행 완료' : '처리 완료'}로 바꿀까요?\n${what}`)) return;
    }
    setBusy(r.id);
    try {
      const res = await adRequestsApi.complete(r.id, options || {});
      setCompleting(null);
      setNotice(`처리 완료로 바꿨어요. ${res.applied}.`);
      notifyLedgerRequestsChanged();
      await load();
      if (r.kind !== 'funds' && r.kind !== 'tax') await onLedgerChanged();
    } catch (error) { window.alert(errorText(error, '처리하지 못했어요.')); }
    finally { setBusy(''); }
  };
  const reject = async (r: LedgerRequest) => {
    const reason = window.prompt(`"${r.title}" 요청을 반려할까요? 사유를 적어 주세요(비워도 돼요).`, '');
    if (reason === null) return;
    setBusy(r.id);
    try { await adRequestsApi.reject(r.id, reason); setNotice('반려했어요.'); notifyLedgerRequestsChanged(); await load(); }
    catch (error) { window.alert(errorText(error, '반려하지 못했어요.')); }
    finally { setBusy(''); }
  };
  const remove = async (r: LedgerRequest) => {
    if (!window.confirm(`"${r.title}" 요청을 지울까요? 되돌릴 수 없어요.`)) return;
    setBusy(r.id);
    try { await adRequestsApi.remove(r.id); setNotice('요청을 지웠어요.'); notifyLedgerRequestsChanged(); await load(); }
    catch (error) { window.alert(errorText(error, '지우지 못했어요.')); }
    finally { setBusy(''); }
  };
  const exportShown = async () => {
    setExporting(true);
    try { await adRequestsApi.exportXlsx(shown.map(r => r.id)); }
    catch (error) { window.alert(errorText(error, '내려받지 못했어요.')); }
    finally { setExporting(false); }
  };
  const months = useMemo(() => [...new Set(all.map(r => r.requestedOn.slice(0, 7)).filter(Boolean))].sort().reverse(), [all]);

  return <ControlPanel
    title={kind ? REQUEST_KIND_LABEL[kind] : '전체 요청'}
    description={kind ? `${REQUEST_KIND_LABEL[kind]} 요청 ${all.filter(r => r.kind === kind).length}건` : `요청 ${all.length}건`}
    actions={<>
      <button type="button" className="btn secondary" disabled={exporting || !shown.length} onClick={() => void exportShown()}><FileSpreadsheet size={15}/> {exporting ? '만드는 중…' : `엑셀 (${shown.length}건)`}</button>
      {canEdit && <button type="button" className="btn secondary" onClick={() => setImportOpen(true)}><FileArchive size={15}/> 게시판 백업에서 가져오기</button>}
      {canEdit && <NaverWorksAlert onMessage={setNotice}/>}
      {canEdit && <button type="button" className="btn primary" onClick={() => setForm({ id: '', kind: kind || 'funds', entryId: '', payload: defaultPayload(kind || 'funds'), memo: '' })}><Plus size={15}/> 요청 쓰기</button>}
    </>}>
    {loadError && <div className="ctrl-form-error">{loadError}</div>}
    {notice && <div className="ctrl-notice">{notice}</div>}
    <ProgressSummary waitingKey="pending" active={filters.status} onPick={key => setF({ status: key as RequestFilters['status'] })} parts={(['pending', 'done', 'rejected'] as RequestStatus[]).map(s => ({ key: s, label: REQUEST_STATUS_LABEL[s], value: countOf(s), tone: STATUS_BAR_TONE[s] }))}/>
    <div className="ad-ledger-filters">
      <input value={filters.query} onChange={e => setF({ query: e.target.value })} placeholder="광고주·계정 아이디·사람 검색" aria-label="검색"/>
      <select value={filters.status} onChange={e => setF({ status: e.target.value as RequestFilters['status'] })} aria-label="상태"><option value="">상태 전체</option>{(Object.keys(REQUEST_STATUS_LABEL) as RequestStatus[]).map(s => <option key={s} value={s}>{REQUEST_STATUS_LABEL[s]}</option>)}</select>
      <select value={filters.month} onChange={e => setF({ month: e.target.value })} aria-label="요청 월"><option value="">기간 전체</option>{months.map(m => <option key={m} value={m}>{m.replace('-', '년 ')}월</option>)}</select>
      {filtered && <button type="button" className="btn secondary mini" onClick={() => setFilters({ ...emptyRequestFilters, kind: kind || '' })}><X size={13}/> 필터 지우기</button>}
    </div>
    {Object.keys(totals).length > 0 && (kind === 'funds' || filters.month) && <p className="ad-req-totals">
      광고비 입출금 합계(반려 제외): {FUNDS_TYPES.filter(t => totals[t]).map(t => `${FUNDS_TYPE_LABEL[t]} ${won(totals[t] || 0)}`).join(' · ')}
    </p>}
    {!items && !loadError && <ControlEmpty>불러오는 중...</ControlEmpty>}
    {items && !all.length && <ControlEmpty>아직 요청이 없어요. {canEdit ? '"게시판 백업에서 가져오기"로 네이버웍스 정산 게시판 글을 한 번에 옮길 수 있어요.' : ''}</ControlEmpty>}
    {items && all.length > 0 && !shown.length && <ControlEmpty>조건에 맞는 요청이 없어요.</ControlEmpty>}
    {shown.length > 0 && <div className="ctrl-table-wrap" data-no-universal-filter>
      <table className="ctrl-table wide ad-ledger-table">
        <thead><tr><th>종류</th><th>내용</th><th>금액</th><th>상태</th><th>요청</th><th>처리</th><th>관리</th></tr></thead>
        <tbody>{pageItems.map(r => <tr key={r.id}>
          <td>{REQUEST_KIND_LABEL[r.kind]}{r.kind === 'funds' && r.payload.type && <span className="ctrl-cell-sub">{FUNDS_TYPE_LABEL[r.payload.type as FundsType]}</span>}{r.kind === 'tax' && <span className="ctrl-cell-sub">{[r.payload.company ? TAX_COMPANY_LABEL[r.payload.company] : '', r.payload.billFor ? TAX_TARGET_LABEL[r.payload.billFor] : ''].filter(Boolean).join(' · ')}</span>}</td>
          <td className="ad-req-title"><b>{r.title}</b><span className="ctrl-cell-sub">{requestSummary(r)}</span>{r.memo && <span className="ctrl-cell-sub">메모: {r.memo}</span>}</td>
          <td>{r.amount ? won(r.amount) : r.kind === 'funds' || r.kind === 'tax' ? (r.payload.amountText || '-') : ''}{(r.kind === 'funds' || r.kind === 'tax') && r.payload.vat && <span className="ctrl-cell-sub">VAT {r.payload.vat === 'included' ? '포함' : '별도'}</span>}</td>
          <td><ControlStatus tone={statusTone(r.status)}>{REQUEST_STATUS_LABEL[r.status]}</ControlStatus>{r.status === 'rejected' && r.rejectReason && <span className="ctrl-cell-sub">{r.rejectReason}</span>}</td>
          <td>{r.requestedOn || '-'}{r.requestedBy && <span className="ctrl-cell-sub">{r.requestedBy}</span>}</td>
          <td>{r.status === 'pending' ? <span className="ctrl-muted">-</span> : <>{r.source === 'import' ? '게시판에서 옮김' : day(r.handledAt)}{r.source !== 'import' && r.handledBy && <span className="ctrl-cell-sub">{r.handledBy}</span>}</>}</td>
          <td><div className="ctrl-row-actions">
            <button type="button" className="icon-btn" aria-label={`${r.title} 보기`} onClick={() => setViewing(r.id)}><Eye size={15}/></button>
            {canEdit && r.status === 'pending' && <>
              <button type="button" className="btn primary mini" disabled={busy === r.id} onClick={() => void complete(r)}><Check size={13}/> {r.kind === 'tax' ? '발행 완료' : '완료'}</button>
              <button type="button" className="btn secondary mini" disabled={busy === r.id} onClick={() => void reject(r)}>반려</button>
              <button type="button" className="icon-btn" aria-label={`${r.title} 고치기`} onClick={() => setForm({ id: r.id, kind: r.kind, entryId: r.entryId, payload: r.payload, memo: r.memo })}><Pencil size={15}/></button>
            </>}
            {canEdit && r.status !== 'done' && <button type="button" className="icon-btn danger" aria-label={`${r.title} 지우기`} disabled={busy === r.id} onClick={() => void remove(r)}><Trash2 size={15}/></button>}
          </div></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {shown.length > 0 && <LedgerPager page={safePage} pageCount={pageCount} total={shown.length} onGo={n => setPage(Math.min(Math.max(1, n), pageCount))}/>}

    {form && <RequestForm initial={form} entries={entries} partners={partners} onClose={() => setForm(null)} onSaved={async message => { setForm(null); setNotice(message); notifyLedgerRequestsChanged(); await load(); }}/>}
    {viewing && <RequestDetail id={viewing} onClose={() => setViewing(null)}/>}
    {completing && <CompleteRequestModal request={completing.request} plan={completing.plan} busy={busy === completing.request.id} onClose={() => setCompleting(null)} onConfirm={options => void complete(completing.request, options)}/>}
    {importOpen && <RequestImportModal onClose={() => setImportOpen(false)} onDone={async message => { setImportOpen(false); setNotice(message); await load(); }}/>}
  </ControlPanel>;
}

function defaultPayload(k: RequestKind): AnyPayload {
  return k === 'tax' ? { company: 'howtom', billFor: 'ad', vat: 'included' } : k === 'funds' ? { type: 'charge', vat: 'included' } : k === 'new' ? { transfer: 'new', taxMode: 'yes', commissionMode: 'none' } : k === 'commission' ? { payMode: 'business' } : { changes: {} };
}

/** 장부 계정 고르기: 검색해서 고름 */
export function EntryPicker({ entries, value, onChange, optional }: { entries: LedgerEntry[]; value: string; onChange: (e: LedgerEntry | null) => void; optional?: boolean }) {
  const [q, setQ] = useState('');
  const picked = entries.find(e => e.id === value) || null;
  const needle = q.trim().toLowerCase();
  const matches = needle ? entries.filter(e => [e.media, e.advertiserName, e.accountNo, e.loginId].some(v => v.toLowerCase().includes(needle))).slice(0, 30) : [];
  return <div className="ad-req-picker ad-ledger-wide">
    <span>장부 계정{optional ? ' (선택)' : ''}</span>
    {picked
      ? <div className="ad-req-picked"><b>{entryLabel(picked)}</b><button type="button" className="btn secondary mini" onClick={() => onChange(null)}>바꾸기</button></div>
      : <>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="광고주·계정 아이디로 찾기"/>
        {matches.length > 0 && <ul className="ad-req-matches">{matches.map(e => <li key={e.id}><button type="button" onClick={() => { onChange(e); setQ(''); }}>{entryLabel(e)}{e.partnerName ? ` · ${e.partnerName}` : ''}</button></li>)}</ul>}
        {needle && !matches.length && <span className="ctrl-muted">맞는 계정이 없어요.</span>}
      </>}
  </div>;
}

const CHANGE_LABEL: Record<string, string> = {
  media: '매체', advertiserName: '광고주', loginId: '로그인 ID', accountNo: '계정 아이디', businessNo: '사업자등록번호', taxMode: '세금계산서',
  partnerId: '영업 경로', commissionMode: '수수료', commissionRecipient: '수수료 받는 사람', commissionRate: '수수료율(%)',
  bonusRecipient: '추가 수당 받는 사람', bonusRate: '추가 수당율(%)', status: '상태', memo: '메모',
};
const CHANGE_KEYS = Object.keys(CHANGE_LABEL);
function entryValue(e: LedgerEntry, key: string) {
  return String((e as unknown as Record<string, unknown>)[key] ?? '');
}

function RequestForm({ initial, entries, partners, onClose, onSaved }: {
  initial: { id: string; kind: RequestKind; entryId: string; payload: AnyPayload; memo: string };
  entries: LedgerEntry[];
  partners: LedgerPartner[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<RequestKind>(initial.kind);
  const [entryId, setEntryId] = useState(initial.entryId);
  const [p, setP] = useState<AnyPayload>(initial.payload);
  const [memo, setMemo] = useState(initial.memo);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (patch: AnyPayload) => setP(prev => ({ ...prev, ...patch }));
  const entry = entries.find(e => e.id === entryId) || null;
  const changes = p.changes || {};
  const setChange = (key: string, value: string) => {
    const next = { ...changes };
    if (entry && entryValue(entry, key) === value) delete next[key]; else next[key] = value;
    set({ changes: next });
  };
  const pickEntry = (e: LedgerEntry | null) => {
    setEntryId(e?.id || '');
    if (!e) return;
    if (kind === 'funds') set({ media: e.media, advertiserName: e.advertiserName, accountNo: e.accountNo });
    if (kind === 'tax') set({ media: e.media, advertiserName: e.advertiserName, businessNo: p.businessNo || e.businessNo });
    if (kind === 'commission') set({ media: e.media, accountName: e.advertiserName, accountNo: e.accountNo, recipient: p.recipient || e.commissionRecipient, rate: p.rate ?? e.commissionRate });
    if (kind === 'change') set({ changes: {} });
  };
  const switchKind = (k: RequestKind) => {
    setKind(k); setError('');
    setP(defaultPayload(k));
    setEntryId('');
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(''); setSaving(true);
    try {
      const input = { kind, entryId, payload: p, memo };
      if (initial.id) await adRequestsApi.update(initial.id, input);
      else await adRequestsApi.create(input);
      await onSaved(initial.id ? '요청을 고쳤어요.' : '요청을 올렸어요. 처리할 분이 완료를 누르면 돼요.');
    } catch (err) { setError(errorText(err, '저장하지 못했어요.')); }
    finally { setSaving(false); }
  };

  return <ModalPortal onClose={onClose} wide>
    <form onSubmit={submit} className="ad-ledger-modal" data-no-action-modal>
      <div className="modal-head"><div><h3>{initial.id ? '요청 고치기' : '요청 쓰기'}</h3><p>네이버웍스 게시판 서식과 같은 칸이에요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      {!initial.id && <div className="ctrl-chip-row" role="tablist" aria-label="요청 종류">
        {KINDS.map(k => <button type="button" key={k} className={`ctrl-chip${kind === k ? ' active' : ''}`} onClick={() => switchKind(k)}>{REQUEST_KIND_LABEL[k]}</button>)}
      </div>}
      <div className="ctrl-form-grid">
        {kind === 'new' && <>
          <label>신규 / 이관<select value={p.transfer || 'new'} onChange={e => set({ transfer: e.target.value as 'new' | 'transfer' })}><option value="new">신규</option><option value="transfer">이관</option></select></label>
          <label>매체<input value={p.media || ''} onChange={e => set({ media: e.target.value })} placeholder="예: 네이버, 구글" required/></label>
          <label>광고주 계정명[사업자명]<input value={p.advertiserName || ''} onChange={e => set({ advertiserName: e.target.value })} placeholder="위임이면 실제 세금계산서 받는 사업자명, 예: 더채소[에이치컴퍼니]" required/></label>
          <label>사업자등록번호 (선택)<input value={p.businessNo || ''} inputMode="numeric" onChange={e => set({ businessNo: e.target.value })} placeholder="예: 123-45-67890"/></label>
          <label>로그인 ID (선택)<input value={p.loginId || ''} onChange={e => set({ loginId: e.target.value })}/></label>
          <label>광고계정 ID<input value={p.accountNo || ''} onChange={e => set({ accountNo: e.target.value })}/></label>
          <label>담당자(영업 경로)<input list="ad-req-partners" value={p.partnerName || ''} onChange={e => set({ partnerName: e.target.value })} placeholder="재대행사, 프리랜서, 영업자 등 수당 받는 담당자"/></label>
          <datalist id="ad-req-partners">{partners.filter(x => !x.endedOn).map(x => <option key={x.id} value={x.name}/>)}</datalist>
          <label>세금계산서<select value={p.taxMode || 'yes'} onChange={e => set({ taxMode: e.target.value as LedgerTaxMode })}>{(Object.keys(TAX_LABEL) as LedgerTaxMode[]).map(k => <option key={k} value={k}>{TAX_LABEL[k]}</option>)}</select></label>
          <label>수수료(광고주 서비스)<select value={p.commissionMode || 'none'} onChange={e => set({ commissionMode: e.target.value as LedgerCommissionMode })}>{(Object.keys(COMMISSION_LABEL) as LedgerCommissionMode[]).map(k => <option key={k} value={k}>{COMMISSION_LABEL[k]}</option>)}</select></label>
          <label>수수료 받는 사람<input value={p.commissionRecipient || ''} disabled={(p.commissionMode || 'none') === 'none'} onChange={e => set({ commissionRecipient: e.target.value })}/></label>
          <label>수수료율(%)<input value={String(p.commissionRate ?? '')} inputMode="decimal" disabled={(p.commissionMode || 'none') === 'none'} onChange={e => set({ commissionRate: e.target.value })}/></label>
          <label>추가 수당 받는 사람(함께 관리)<input value={p.bonusRecipient || ''} onChange={e => set({ bonusRecipient: e.target.value })} placeholder="예: 이선훈 (없으면 비워요)"/></label>
          <label>추가 수당율(%)<input value={String(p.bonusRate ?? '')} inputMode="decimal" disabled={!(p.bonusRecipient || '').trim()} onChange={e => set({ bonusRate: e.target.value })} placeholder="비우면 1"/></label>
          <p className="ctrl-muted ad-ledger-wide">추가 수당은 재대행사 계정을 회사가 함께 관리할 때 내부 영업자에게 매달 그 계정 매출의 율을 주는 칸이에요. 영업수당 기준과 상관없이 정산에 잡혀요.</p>
        </>}
        {kind === 'change' && <>
          <EntryPicker entries={entries} value={entryId} onChange={pickEntry}/>
          {entry && CHANGE_KEYS.map(key => {
            const current = entryValue(entry, key);
            const value = key in changes ? changes[key] : current;
            const changed = key in changes;
            const cls = changed ? 'ad-req-changed' : undefined;
            if (key === 'taxMode') return <label key={key} className={cls}>{CHANGE_LABEL[key]}<select value={value} onChange={e => setChange(key, e.target.value)}>{(Object.keys(TAX_LABEL) as LedgerTaxMode[]).map(k => <option key={k} value={k}>{TAX_LABEL[k]}</option>)}</select></label>;
            if (key === 'commissionMode') return <label key={key} className={cls}>{CHANGE_LABEL[key]}<select value={value} onChange={e => setChange(key, e.target.value)}>{(Object.keys(COMMISSION_LABEL) as LedgerCommissionMode[]).map(k => <option key={k} value={k}>{COMMISSION_LABEL[k]}</option>)}</select></label>;
            if (key === 'status') return <label key={key} className={cls}>{CHANGE_LABEL[key]}<select value={value} onChange={e => setChange(key, e.target.value)}><option value="active">{STATUS_LABEL.active}</option><option value="stopped">{STATUS_LABEL.stopped}</option></select></label>;
            if (key === 'partnerId') return <label key={key} className={cls}>{CHANGE_LABEL[key]}<select value={value} onChange={e => setChange(key, e.target.value)}><option value="">없음</option>{partners.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>;
            return <label key={key} className={cls}>{CHANGE_LABEL[key]}<input value={value} onChange={e => setChange(key, e.target.value)}/></label>;
          })}
          {entry && <label className="ad-ledger-wide">바꾸는 이유 (선택)<input value={p.reason || ''} onChange={e => set({ reason: e.target.value })} placeholder="예: 기존 계정 비활성화로 계정 아이디 변경"/></label>}
          {entry && <p className="ctrl-muted ad-ledger-wide">바꾼 칸 {Object.keys(changes).length}개{Object.keys(changes).length ? `: ${Object.keys(changes).map(k => CHANGE_LABEL[k]).join(', ')}` : ''}</p>}
        </>}
        {kind === 'commission' && <>
          <EntryPicker entries={entries} value={entryId} onChange={pickEntry} optional/>
          <label>무엇을 주나요<select value={p.target || 'payee'} onChange={e => set({ target: e.target.value as 'payee' | 'bonus' })}><option value="payee">광고주·프리랜서·재대행사 수수료</option><option value="bonus">함께 관리 추가 수당(내부 영업자)</option></select></label>
          <label>받는 사람(담당자명)<input value={p.recipient || ''} onChange={e => set({ recipient: e.target.value })} placeholder="영업자, 프리랜서, 재대행사 이름" required/></label>
          <label>매체<input value={p.media || ''} onChange={e => set({ media: e.target.value })}/></label>
          <label>계정명<input value={p.accountName || ''} onChange={e => set({ accountName: e.target.value })}/></label>
          <label>계정 ID<input value={p.accountNo || ''} onChange={e => set({ accountNo: e.target.value })} placeholder="비밀번호는 적지 마세요"/></label>
          <label>수수료지급 시작월<input value={p.startMonth || ''} onChange={e => set({ startMonth: e.target.value })} placeholder="예: 2026.12"/></label>
          <label>수수료율(%)<input value={String(p.rate ?? '')} inputMode="decimal" onChange={e => set({ rate: e.target.value })} placeholder="예: 5"/></label>
          {p.target !== 'bonus' && <label>지급 방식<select value={p.payMode || 'business'} onChange={e => set({ payMode: e.target.value as 'personal' | 'business' })}><option value="business">사업자 지급</option><option value="personal">개인 지급</option></select></label>}
          <label>정산 내역 받을 메일<input type="email" value={p.email || ''} onChange={e => set({ email: e.target.value })}/></label>
          <p className="ctrl-muted ad-ledger-wide">신분증·사업자등록증·통장 사본은 여기에 올리지 말고 지금처럼 따로 받아 주세요.{entryId ? ' 처리 완료하면 고른 장부 계정의 수수료 칸이 바뀌어요.' : ' 장부 계정을 고르면 처리 완료할 때 수수료 칸이 바뀌어요.'}</p>
        </>}
        {kind === 'funds' && <>
          <label>종류<select value={p.type || 'charge'} onChange={e => set({ type: e.target.value as FundsType })}>{FUNDS_TYPES.map(t => <option key={t} value={t}>{FUNDS_TYPE_LABEL[t]}</option>)}</select></label>
          <EntryPicker entries={entries} value={entryId} onChange={pickEntry} optional/>
          <label>매체<input value={p.media || ''} onChange={e => set({ media: e.target.value })}/></label>
          <label>광고주명<input value={p.advertiserName || ''} onChange={e => set({ advertiserName: e.target.value })} required/></label>
          <label>계정 ID<input value={p.accountNo || ''} onChange={e => set({ accountNo: e.target.value })} placeholder="비밀번호는 적지 마세요"/></label>
          <label>금액<input value={p.amountText || ''} onChange={e => set({ amountText: e.target.value })} placeholder="예: 110만원, 330,000원" required/></label>
          <label>VAT<select value={p.vat || ''} onChange={e => set({ vat: e.target.value as 'included' | 'excluded' | '' })}><option value="included">포함</option><option value="excluded">별도</option><option value="">모름</option></select></label>
          {(p.type === 'refund' || p.type === 'deposit') && <label className="ad-ledger-wide">은행·계좌·예금주<input value={p.bank || ''} onChange={e => set({ bank: e.target.value })} placeholder="매체사 계좌 입금이나 환불일 때"/></label>}
        </>}
        {kind === 'tax' && <>
          <label>회사<select value={p.company || 'howtom'} onChange={e => set({ company: e.target.value as TaxCompany })}>{(Object.keys(TAX_COMPANY_LABEL) as TaxCompany[]).map(k => <option key={k} value={k}>{TAX_COMPANY_LABEL[k]}</option>)}</select></label>
          <EntryPicker entries={entries} value={entryId} onChange={pickEntry} optional/>
          <label>사업자명<input value={p.advertiserName || ''} onChange={e => set({ advertiserName: e.target.value })} placeholder="예: 오토파트너" required/></label>
          <label>작성일자(발행일)<input type="date" value={p.issueDate || ''} onChange={e => set({ issueDate: e.target.value })}/></label>
          <label>품목<input value={p.item || ''} onChange={e => set({ item: e.target.value })} placeholder="예: 페이스북 대행수수료, 블로그, 홈페이지 제작"/></label>
          <label>금액<input value={p.amountText || ''} onChange={e => set({ amountText: e.target.value })} placeholder="예: 800,000원(VAT 포함)"/></label>
          <label>VAT<select value={p.vat || ''} onChange={e => set({ vat: e.target.value as 'included' | 'excluded' | '' })}><option value="included">포함</option><option value="excluded">별도</option><option value="">모름</option></select></label>
          <label>사업자등록번호 (선택)<input value={p.businessNo || ''} inputMode="numeric" onChange={e => set({ businessNo: e.target.value })} placeholder="예: 123-45-67890"/></label>
          <label>계산서 받을 메일 (선택)<input type="email" value={p.email || ''} onChange={e => set({ email: e.target.value })}/></label>
          <label>광고비·수수료<select value={p.billFor || 'ad'} onChange={e => set({ billFor: e.target.value as TaxTarget })}>{(Object.keys(TAX_TARGET_LABEL) as TaxTarget[]).map(k => <option key={k} value={k}>{TAX_TARGET_LABEL[k]}</option>)}</select></label>
          <p className="ctrl-muted ad-ledger-wide">네이버웍스 세금계산서 게시판과 같은 칸이에요. 여러 사업자를 한 번에 요청하면 금액에 "사업자 : 금액 / 사업자 : 금액"처럼 적어 주세요. 그 밖의 요청 사항은 아래 메모(추가내용)에 적어요. 유니버스는 요청만 모으고, 발행은 지금처럼 홈택스나 발행 프로그램에서 한 뒤 "발행 완료"를 눌러요.</p>
        </>}
        <label className="ad-ledger-wide">{kind === 'tax' ? '추가내용(메모)' : '메모'}<textarea rows={2} value={memo} onChange={e => setMemo(e.target.value)}/></label>
      </div>
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>취소</button><button type="submit" className="btn primary" disabled={saving}>{saving ? '저장 중…' : initial.id ? '저장' : '요청 올리기'}</button></div>
    </form>
  </ModalPortal>;
}

function RequestDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [item, setItem] = useState<LedgerRequest | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { adRequestsApi.get(id).then(setItem).catch(err => setError(errorText(err, '불러오지 못했어요.'))); }, [id]);
  const p = item?.payload || {};
  const rows: Array<[string, string]> = !item ? [] : item.kind === 'new' ? [
    ['신규 / 이관', p.transfer === 'transfer' ? '이관' : p.transfer === 'new' ? '신규' : '-'], ['매체', p.media || ''], ['광고주', p.advertiserName || ''],
    ['사업자등록번호', p.businessNo || ''], ['로그인 ID', p.loginId || ''], ['계정 아이디', p.accountNo || ''], ['영업 경로', p.partnerName || ''],
    ['세금계산서', p.taxMode ? TAX_LABEL[p.taxMode as LedgerTaxMode] : '-'], ['수수료', p.commissionMode ? COMMISSION_LABEL[p.commissionMode as LedgerCommissionMode] : '-'],
    ['수수료 받는 사람', p.commissionRecipient || ''], ['수수료율', p.commissionRate !== undefined && p.commissionRate !== '' ? `${p.commissionRate}%` : ''],
    ['추가 수당(함께 관리)', p.bonusRecipient ? `${p.bonusRecipient} ${p.bonusRate !== undefined && p.bonusRate !== '' ? p.bonusRate : 1}%` : ''],
  ] : item.kind === 'change' ? [
    ['장부 계정', item.entryLabel || '-'],
    ...Object.entries(p.changes || {}).map(([k, v]) => [CHANGE_LABEL[k] || k, String(v)] as [string, string]),
    ['바꾸는 이유', p.reason || ''], ['바꾸기 전(게시판)', p.beforeText || ''], ['바꾼 뒤(게시판)', p.afterText || ''],
  ] : item.kind === 'commission' ? [
    ['종류', p.target === 'bonus' ? '함께 관리 추가 수당' : '수수료'], ['장부 계정', item.entryLabel || '-'], ['받는 사람', p.recipient || ''], ['매체', p.media || ''], ['계정명', p.accountName || ''], ['계정 ID', p.accountNo || ''],
    ['시작월', p.startMonth || ''], ['수수료율', p.rate !== undefined && p.rate !== '' ? `${p.rate}%` : ''], ['지급 방식', p.payMode === 'personal' ? '개인 지급' : p.payMode === 'business' ? '사업자 지급' : '-'], ['정산 메일', p.email || ''],
  ] : item.kind === 'tax' ? [
    ['회사', p.company ? TAX_COMPANY_LABEL[p.company] : ''], ['장부 계정', item.entryLabel || ''], ['사업자명', p.advertiserName || ''], ['작성일자', p.issueDate || ''],
    ['품목', p.item || ''], ['금액', item.amount ? `${won(item.amount)}${p.amountText ? ` (${p.amountText})` : ''}` : (p.amountText || '')], ['VAT', p.vat === 'included' ? '포함' : p.vat === 'excluded' ? '별도' : ''],
    ['사업자등록번호', p.businessNo || ''], ['받을 메일', p.email || ''], ['광고비·수수료', p.billFor ? TAX_TARGET_LABEL[p.billFor] : ''], ['매체', p.media || ''], ['어느 달 몫', taxMonthLabel(p.month)], ['추가내용', p.note || ''],
  ] : [
    ['종류', FUNDS_TYPE_LABEL[(p.type || 'other') as FundsType]], ['장부 계정', item.entryLabel || '-'], ['매체', p.media || ''], ['광고주', p.advertiserName || ''], ['계정 ID', p.accountNo || ''],
    ['금액', item.amount ? `${won(item.amount)} (${p.amountText || ''})` : (p.amountText || '')], ['VAT', p.vat === 'included' ? '포함' : p.vat === 'excluded' ? '별도' : '-'], ['은행·계좌', p.bank || ''],
  ];
  return <ModalPortal onClose={onClose} wide>
    <div className="ad-ledger-modal" data-no-action-modal>
      <div className="modal-head"><div><h3>{item?.title || '요청'}</h3>{item && <p>{REQUEST_KIND_LABEL[item.kind]} · {REQUEST_STATUS_LABEL[item.status]} · {item.requestedOn} {item.requestedBy}</p>}</div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      {!item && !error && <ControlEmpty>불러오는 중...</ControlEmpty>}
      {item && <>
        <dl className="ad-req-detail">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {item.memo && <p><b>메모</b> {item.memo}</p>}
        {item.status === 'rejected' && <p><b>반려 사유</b> {item.rejectReason || '-'}</p>}
        {item.status !== 'pending' && item.source !== 'import' && <p className="ctrl-muted">처리: {item.handledBy} · {day(item.handledAt)}</p>}
        {item.originalText && <details open={item.kind === 'change'}><summary>게시판 원문</summary><pre className="ad-req-original">{item.originalText}</pre></details>}
      </>}
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>닫기</button></div>
    </div>
  </ModalPortal>;
}

/** 새 요청 네이버웍스 알림: 설정이 되어 있으면 시험 보내기 */
function NaverWorksAlert({ onMessage }: { onMessage: (m: string) => void }) {
  const [state, setState] = useState<{ ready: boolean; missing: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { adRequestsApi.naverWorks().then(setState).catch(() => setState(null)); }, []);
  if (!state) return null;
  const test = async () => {
    setBusy(true);
    try {
      const r = await adRequestsApi.naverWorksTest();
      onMessage(r.ok ? '네이버웍스 대화방에 시험 알림을 보냈어요.' : `네이버웍스 설정값이 아직 없어요: ${(r.missing || []).join(', ')}`);
    } catch (e) { window.alert(errorText(e, '보내지 못했어요.')); } finally { setBusy(false); }
  };
  return <button type="button" className="btn secondary" disabled={busy} title={state.ready ? '새 요청이 올라오면 네이버웍스 대화방에 알려요' : `설정값 필요: ${state.missing.join(', ')}`} onClick={() => void test()}>
    {state.ready ? '네이버웍스 알림 시험' : '네이버웍스 알림 꺼짐'}</button>;
}

const PARTNER_KIND_NAME: Record<PartnerSetup['kind'], string> = { agency: '재대행사', freelancer: '프리랜서', internal: '내부 영업자', unknown: '미분류(나중에 정하기)' };

/** 처리 완료 확인: 수수료율 카드 빈 칸 채우기, 처음 보는 영업 경로 구분·율 넣기 */
function CompleteRequestModal({ request, plan, busy, onClose, onConfirm }: { request: LedgerRequest; plan: CompletePlan; busy: boolean; onClose: () => void; onConfirm: (o: CompleteOptions) => void }) {
  const card = plan.card;
  const np = plan.newPartner;
  const [cardFill, setCardFill] = useState(Boolean(card && !card.otherRoute));
  const [setup, setSetup] = useState<PartnerSetup>({ kind: 'unknown', payMode: '', rate: '', feeRate: '' });
  const col = card?.field === 'feeRate' ? '수수료 계정' : '일반 계정';
  return <ModalPortal onClose={onClose}>
    <div className="ad-ledger-modal" data-no-action-modal>
      <div className="modal-head"><div><h3>처리 완료</h3><p>{request.title}</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      <p>{request.kind === 'new' ? '장부에 새 줄이 생겨요.' : '고른 장부 계정에 반영돼요.'}</p>
      {card && <div className="ad-req-rate-box">
        {card.otherRoute
          ? <p className="ctrl-muted">{card.partnerName}님은 수수료율 카드가 있지만 이 계정의 영업 경로가 다른 사람이라, 지금처럼 이 계정 수수료 칸에만 넣어요.</p>
          : <label className="hr-check"><input type="checkbox" checked={cardFill} onChange={e => setCardFill(e.target.checked)}/>
            <span><b>{card.partnerName}</b>님을 이 계정의 영업 경로로 두고 수수료율 카드로 계산하기.{' '}
              {card.fill ? `카드의 ${card.mediaKey} ${col} 율이 비어 있어서 ${card.rate}%로 채워요.`
                : card.exception ? `카드는 ${card.current}%라 그대로 두고, 이 계정만 ${card.rate}%(예외)로 해요.`
                  : `카드도 ${card.rate}%라 그대로 써요.`}
              {card.payMode ? ` 지급 방식도 ${card.payMode === 'personal' ? '개인' : '사업자'} 지급으로 채워요.` : ''}</span></label>}
        {!card.otherRoute && !cardFill && <p className="ctrl-muted">끄면 지금처럼 이 계정 수수료 칸(받는 사람·율)에만 넣어요.</p>}
      </div>}
      {np && <div className="ad-req-rate-box">
        <p><b>{np.name}</b>{np.exists ? '은(는) 구분이 아직 미분류예요.' : '은(는) 처음 보는 영업 경로예요.'} 구분{plan.canSettle ? '과 율' : ''}을 지금 정할 수 있어요.</p>
        <div className="ctrl-form-grid">
          <label>구분<select value={setup.kind} onChange={e => setSetup({ ...setup, kind: e.target.value as PartnerSetup['kind'] })}>{(Object.keys(PARTNER_KIND_NAME) as PartnerSetup['kind'][]).map(k => <option key={k} value={k}>{PARTNER_KIND_NAME[k]}</option>)}</select></label>
          {plan.canSettle && (setup.kind === 'agency' || setup.kind === 'freelancer') && <>
            <label>지급 방식<select value={setup.payMode} onChange={e => setSetup({ ...setup, payMode: e.target.value as PartnerSetup['payMode'] })}><option value="">나중에</option><option value="business">사업자 지급</option><option value="personal">개인 지급</option></select></label>
            <label>{np.mediaKey} 일반 계정 율(%)<input value={setup.rate} inputMode="decimal" onChange={e => setSetup({ ...setup, rate: e.target.value })} placeholder="예: 7"/></label>
            <label>{np.mediaKey} 수수료 계정 율(%)<input value={setup.feeRate} inputMode="decimal" onChange={e => setSetup({ ...setup, feeRate: e.target.value })} placeholder="비워도 돼요"/></label>
          </>}
        </div>
        {plan.canSettle && <p className="ctrl-muted">율은 수수료율 탭 카드의 빈 칸에만 들어가요. 다른 매체는 수수료율 탭에서 넣어요.</p>}
      </div>}
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>취소</button>
        <button type="button" className="btn primary" disabled={busy} onClick={() => onConfirm({ cardFill: Boolean(card && cardFill), ...(np ? { partnerSetup: setup } : {}) })}><Check size={14}/> 처리 완료</button></div>
    </div>
  </ModalPortal>;
}

function RequestImportModal({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => Promise<void> }) {
  const [posts, setPosts] = useState<BoardPost[] | null>(null);
  const [boards, setBoards] = useState(0);
  const [preview, setPreview] = useState<RequestImportPreview | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(''); setPreview(null); setBusy('zip 읽는 중…');
    try {
      const r = await readBoardBackupPosts([...files]);
      if (!r.posts.length) { setError('zip에서 게시판 글을 찾지 못했어요. 네이버웍스 게시판 백업(또는 그 안의 articles 폴더) zip인지 확인해 주세요.'); return; }
      setPosts(r.posts); setBoards(r.boards);
      setBusy('미리보기 만드는 중…');
      setPreview(await adRequestsApi.importPreview(r.posts));
    } catch (err) { setError(errorText(err, 'zip을 읽지 못했어요.')); }
    finally { setBusy(''); }
  };
  const save = async () => {
    if (!posts) return;
    setBusy('넣는 중…'); setError('');
    try {
      const r = await adRequestsApi.importPosts(posts);
      await onDone(`게시판 글 ${r.saved}건을 처리 완료 요청으로 넣었어요.${r.already ? ` 이미 있는 글 ${r.already}건은 그대로 뒀어요.` : ''}`);
    } catch (err) { setError(errorText(err, '넣지 못했어요.')); }
    finally { setBusy(''); }
  };
  const fresh = preview ? Object.values(preview.byKind).reduce((a, b) => a + b, 0) : 0;

  return <ModalPortal onClose={onClose} wide>
    <div className="ad-ledger-modal" data-no-action-modal>
      <div className="modal-head"><div><h3>게시판 백업에서 요청 가져오기</h3><p>네이버웍스 정산 게시판 백업 zip을 올려 주세요. 여러 개를 한 번에 골라도 돼요. 옛 글은 모두 "처리 완료"로 들어가고 장부는 바뀌지 않아요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      <label className="ad-ledger-zip"><FileArchive size={16}/> zip 고르기<input type="file" accept=".zip,application/zip" multiple disabled={Boolean(busy)} onChange={e => void pick(e.target.files)}/></label>
      {busy && <p className="ctrl-muted">{busy}</p>}
      {preview && <>
        <p className="ctrl-muted">게시판 {boards}개, 글 {preview.total}건 · 새로 넣을 글 {fresh}건{preview.already ? ` · 이미 있는 글 ${preview.already}건` : ''}</p>
        <p>{KINDS.map(k => `${REQUEST_KIND_LABEL[k]} ${preview.byKind[k] || 0}건`).join(' · ')}</p>
        <div className="ctrl-table-wrap ad-ledger-preview" data-no-universal-filter>
          <table className="ctrl-table wide"><thead><tr><th>종류</th><th>제목</th><th>내용</th><th>요청일</th></tr></thead>
            <tbody>{preview.samples.map((s, i) => <tr key={i}><td>{REQUEST_KIND_LABEL[s.kind]}</td><td>{s.title}</td><td>{s.summary}</td><td>{s.requestedOn}</td></tr>)}</tbody></table>
        </div>
        <p className="ctrl-muted">비밀번호로 보이는 내용과 첨부파일(신분증·통장 사본 등)은 넣지 않아요.</p>
      </>}
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>취소</button><button type="button" className="btn primary" disabled={!preview || !fresh || Boolean(busy)} onClick={() => void save()}>{fresh ? `${fresh}건 넣기` : '넣기'}</button></div>
    </div>
  </ModalPortal>;
}
