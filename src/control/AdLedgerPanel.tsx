import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, ClipboardPaste, FileArchive, FileSpreadsheet, Inbox, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LedgerPager } from './LedgerPager';
import { PageHeader } from '../components/PageHeader';
import { ModalPortal } from '../components/ModalPortal';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import {
  adLedgerApi, COMMISSION_LABEL, paginateLedgerGroups, emptyLedgerFilters, emptyLedgerInput, filterLedgerEntries, groupLedgerEntries, ledgerDuplicateIds, PARTNER_KIND_LABEL, readBoardBackupZip, STATUS_LABEL, TAX_LABEL,
  type LedgerCleanupSummary, type LedgerData, type LedgerEntry, type LedgerEntryInput, type LedgerFilters, type LedgerHistoryItem, type LedgerPartner,
  type LedgerPartnerKind, type LedgerPreviewRow, type LedgerTaxMode,
} from './adLedgerApi';

const MEDIA_SUGGESTIONS = ['네이버', 'GFA', 'advoost', '구글', 'Meta', '카카오', '당근', '틱톡'];
const KINDS: LedgerPartnerKind[] = ['agency', 'internal', 'freelancer', 'unknown'];
const NEW_PARTNER = '__new';

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}
function when(value: string | null) {
  if (!value) return '-';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}
function commissionText(e: Pick<LedgerEntry, 'commissionMode' | 'commissionRecipient'> & { commissionRate?: string }) {
  if (e.commissionMode === 'none') return '없음';
  return `${e.commissionRecipient || '받는 사람 미정'} · ${COMMISSION_LABEL[e.commissionMode]}${e.commissionRate ? ` · ${e.commissionRate}%` : ''}`;
}

/** 수수료 칸: 영업 경로 지급(예: 아토모스 · 사업자 7%)과 광고주 수수료를 함께 */
function feeCell(e: LedgerEntry) {
  const route = e.routePayMode
    ? <span className="ad-ledger-fee">{e.routePayMode === 'hidden' ? '영업 경로 지급' : `${e.routePayMode === 'personal' ? '개인' : '사업자'} ${e.routeRate ? `${e.routeRate}%` : '율 없음'}${e.partnerRate ? '(예외)' : ''}`}<span className="ctrl-cell-sub">{e.partnerName}</span></span>
    : null;
  const own = e.commissionMode !== 'none' ? <span className="ad-ledger-fee">{commissionText(e)}</span> : null;
  if (!route && !own) return '없음';
  return <>{route}{own}</>;
}

export type LedgerView = 'entries' | 'partners' | 'history';

/** 광고주 > 광고계정 장부: 네이버웍스 게시판 "광고관리"를 옮긴 장부. 유니버스 광고주와 따로 관리합니다. */
export function AdLedgerPanel({ view = 'entries' }: { view?: LedgerView }) {
  const tab = view;
  const navigate = useNavigate();
  const [data, setData] = useState<LedgerData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [filters, setFilters] = useState<LedgerFilters>(emptyLedgerFilters);
  const [grouped, setGrouped] = useState(true);
  const [moreFilters, setMoreFilters] = useState(false);
  const [editing, setEditing] = useState<{ id: string; input: LedgerEntryInput } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoadError('');
    try { setData(await adLedgerApi.list()); }
    catch (error) { setLoadError(errorText(error, '장부를 불러오지 못했어요.')); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const items = data?.items ?? [];
  const partners = data?.partners ?? [];
  const canEdit = Boolean(data?.canEdit);
  const duplicateIds = useMemo(() => ledgerDuplicateIds(items), [items]);
  const endedIds = useMemo(() => new Set(partners.filter(p => p.endedOn).map(p => p.id)), [partners]);
  const shown = useMemo(() => filterLedgerEntries(items, filters, duplicateIds), [items, filters, duplicateIds]);
  const mediaOptions = useMemo(() => [...new Set(items.map(e => e.media))].sort(), [items]);
  const recipients = useMemo(() => [...new Set(items.flatMap(e => [e.commissionRecipient, e.bonusRecipient || '']).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')), [items]);
  const groups = useMemo(() => groupLedgerEntries(shown), [shown]);
  // 한 번에 다 그리지 않고 약 20줄씩 나눠 보여줍니다. 묶어 보기일 때는 한 광고주 묶음이 두 쪽에 걸치지 않아요.
  const pages = useMemo(() => paginateLedgerGroups(grouped ? groups : shown.map(e => ({ key: e.id, title: e.advertiserName, accountNo: e.accountNo, entries: [e] }))), [grouped, groups, shown]);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [filters, grouped]);
  const pageCount = Math.max(1, pages.length);
  const safePage = Math.min(page, pageCount);
  const pageGroups = pages[safePage - 1] ?? [];
  const goPage = (n: number) => { setPage(Math.min(Math.max(1, n), pageCount)); document.querySelector('.ad-ledger-table')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const filtered = Object.values(filters).some(Boolean);
  const setF = (patch: Partial<LedgerFilters>) => setFilters(prev => ({ ...prev, ...patch }));

  const startEdit = (e: LedgerEntry) => setEditing({ id: e.id, input: {
    media: e.media, advertiserName: e.advertiserName, loginId: e.loginId, accountNo: e.accountNo, taxMode: e.taxMode, partnerId: e.partnerId,
    commissionMode: e.commissionMode, commissionRecipient: e.commissionRecipient, status: e.status, memo: e.memo, registeredBy: e.registeredBy,
    registeredOn: e.registeredOn, advertiserId: e.advertiserId, businessNo: e.businessNo, commissionRate: e.commissionRate, partnerRate: e.partnerRate ?? '',
    bonusRecipient: e.bonusRecipient || '', bonusRate: e.bonusRate || '',
  } });
  const remove = async (e: LedgerEntry) => {
    if (!window.confirm(`${e.media} · ${e.advertiserName}${e.accountNo ? ` (${e.accountNo})` : ''}을(를) 장부에서 지울까요?\n지우면 되돌릴 수 없어요. 기록을 남기려면 상태를 '중지'로 바꿔 주세요.`)) return;
    try { await adLedgerApi.remove(e.id); setNotice('장부에서 지웠어요.'); await load(); }
    catch (error) { setNotice(''); window.alert(errorText(error, '지우지 못했어요.')); }
  };
  const exportShown = async () => {
    setExporting(true);
    try { await adLedgerApi.exportXlsx(shown.map(e => e.id)); }
    catch (error) { window.alert(errorText(error, '내려받지 못했어요.')); }
    finally { setExporting(false); }
  };

  const row = (e: LedgerEntry, inGroup: boolean) => <tr key={e.id} className={e.status === 'stopped' ? 'ad-ledger-stopped' : undefined}>
    <td>{inGroup ? e.advertiserName : <b>{e.advertiserName}</b>}{e.loginId && e.loginId !== e.advertiserName && <span className="ctrl-cell-sub">{e.loginId}</span>}{e.businessNo && <span className="ctrl-cell-sub">사업자 {e.businessNo}</span>}</td>
    <td><b>{e.media}</b></td>
    <td>{e.accountNo || <span className="ctrl-muted">-</span>}{duplicateIds.has(e.id) && <span className="ad-ledger-dup" title="같은 매체에 같은 계정 아이디인 줄이 또 있어요. 확인하고 필요 없는 줄을 지워 주세요.">중복 의심</span>}</td>
    <td>{e.taxMode === 'yes' ? <ControlStatus tone="info">받음</ControlStatus> : e.taxMode === 'delegated' ? <ControlStatus tone="neutral">위임</ControlStatus> : <span className="ctrl-muted">안 받음</span>}</td>
    <td>{e.partnerName || <span className="ctrl-muted">-</span>}{e.partnerName && <span className="ctrl-cell-sub">{PARTNER_KIND_LABEL[e.partnerKind || 'unknown']}{endedIds.has(e.partnerId) ? ' · 종료' : ''}</span>}</td>
    <td>{feeCell(e)}{e.bonusRecipient && <span className="ad-ledger-bonus" title="함께 관리 추가 수당: 매달 이 계정 매출의 율을 줘요(영업수당 기준과 상관없이)">+ {e.bonusRecipient} {e.bonusRate || 1}% 함께 관리</span>}</td>
    <td>{e.status === 'active' ? <ControlStatus tone="success">운영 중</ControlStatus> : <ControlStatus tone="neutral">중지</ControlStatus>}</td>
    <td>{e.registeredOn || '-'}{e.registeredBy && <span className="ctrl-cell-sub">{e.registeredBy}</span>}</td>
    <td>{e.advertiserLinkedName ? <ControlStatus tone="info">{e.advertiserLinkedName}</ControlStatus> : <span className="ctrl-muted">-</span>}</td>
    <td>{e.memo ? <span className="ad-ledger-memo" title={e.memo}>{e.memo}</span> : ''}</td>
    {canEdit && <td><div className="ctrl-row-actions">
      <button type="button" className="icon-btn" aria-label={`${e.advertiserName} 요청 내역`} title="이 계정의 요청 내역" onClick={() => navigate(`/work/requests?q=${encodeURIComponent(e.accountNo || e.advertiserName)}`)}><Inbox size={15}/></button>
      <button type="button" className="icon-btn" aria-label={`${e.advertiserName} 고치기`} onClick={() => startEdit(e)}><Pencil size={15}/></button>
      <button type="button" className="icon-btn danger" aria-label={`${e.advertiserName} 지우기`} onClick={() => void remove(e)}><Trash2 size={15}/></button>
    </div></td>}
  </tr>;
  const colCount = canEdit ? 11 : 10;
  // 자주 쓰는 필터만 늘 보이고, 나머지는 '상세 필터'에 있어요. 걸어 둔 필터가 있으면 접히지 않아요.
  const moreActive = [filters.tax, filters.commission, filters.recipient, filters.duplicate, filters.bonus].filter(Boolean).length;
  const showMore = moreFilters || moreActive > 0;

  return <div className="ctrl-page ad-ledger" data-no-action-modal>
    <PageHeader title="광고계정 장부" description="네이버웍스 게시판에 올리던 광고계정 등록을 여기서 관리해요. 유니버스에 등록한 광고주와는 따로예요. 유니버스를 쓰는 광고주만 연결해 두면 돼요."/>
    {loadError && <div className="ctrl-form-error">{loadError}</div>}
    {notice && <div className="ctrl-notice">{notice}</div>}

    {tab === 'entries' && <ControlPanel
      title="광고계정"
      description="한 줄이 광고계정 하나예요. 같은 광고주 이름은 한 묶음으로 보여요. 같은 매체·계정 아이디가 두 줄 이상이면 '중복 의심'으로 표시만 하고, 지우기는 직접 해요."
      actions={<>
        <button type="button" className="btn secondary" disabled={exporting || !shown.length} onClick={() => void exportShown()}><FileSpreadsheet size={15}/> {exporting ? '만드는 중…' : `엑셀 (${shown.length}건)`}</button>
        {canEdit && <button type="button" className="btn secondary" onClick={() => setImportOpen(true)}><ClipboardPaste size={15}/> 게시판에서 가져오기</button>}
        {canEdit && items.length > 0 && <button type="button" className="btn secondary" onClick={() => setCleanupOpen(true)}><Sparkles size={15}/> 장부 정리</button>}
        {canEdit && <button type="button" className="btn primary" onClick={() => setEditing({ id: '', input: emptyLedgerInput() })}><Plus size={15}/> 계정 추가</button>}
      </>}>
      <div className="ad-ledger-filters">
        <input value={filters.query} onChange={e => setF({ query: e.target.value })} placeholder="광고주·아이디·메모 검색" aria-label="검색"/>
        <select value={filters.media} onChange={e => setF({ media: e.target.value })} aria-label="매체"><option value="">매체 전체</option>{mediaOptions.map(m => <option key={m}>{m}</option>)}</select>
        <select value={filters.partnerId} onChange={e => setF({ partnerId: e.target.value })} aria-label="영업 경로"><option value="">영업 경로 전체</option><option value="__none">영업 경로 없음</option>{partners.map(p => <option key={p.id} value={p.id}>{p.name} ({PARTNER_KIND_LABEL[p.kind]}){p.endedOn ? ' · 종료' : ''}</option>)}</select>
        <select value={filters.status} onChange={e => setF({ status: e.target.value as LedgerFilters['status'] })} aria-label="상태"><option value="">상태 전체</option><option value="active">운영 중</option><option value="stopped">중지</option></select>
        <button type="button" className="btn secondary mini" aria-expanded={showMore} onClick={() => setMoreFilters(o => !o)} disabled={moreActive > 0}>상세 필터{moreActive ? ` ${moreActive}` : ''} <ChevronDown size={13}/></button>
        {showMore && <>
          <select value={filters.tax} onChange={e => setF({ tax: e.target.value as LedgerFilters['tax'] })} aria-label="세금계산서"><option value="">세금계산서 전체</option><option value="yes">받음</option><option value="delegated">위임</option><option value="no">안 받음</option></select>
          <select value={filters.commission} onChange={e => setF({ commission: e.target.value as LedgerFilters['commission'] })} aria-label="수수료"><option value="">수수료 전체</option><option value="route">영업 경로 지급</option><option value="none">없음</option><option value="fee">수수료 지급</option><option value="personal">개인지급</option><option value="business">사업자지급</option></select>
          <select value={filters.recipient} onChange={e => setF({ recipient: e.target.value })} aria-label="수수료 받는 사람"><option value="">받는 사람 전체</option>{recipients.map(r => <option key={r}>{r}</option>)}</select>
          <select value={filters.duplicate} onChange={e => setF({ duplicate: e.target.value as LedgerFilters['duplicate'] })} aria-label="중복 의심"><option value="">중복 표시 전체</option><option value="only">중복 의심만 ({duplicateIds.size})</option></select>
          <select value={filters.bonus || ''} onChange={e => setF({ bonus: e.target.value as '' | 'only' })} aria-label="추가 수당"><option value="">추가 수당 전체</option><option value="only">추가 수당 있는 계정만 ({items.filter(x => x.bonusRecipient).length})</option></select>
        </>}
        <label className="ad-ledger-toggle"><input type="checkbox" checked={grouped} onChange={e => setGrouped(e.target.checked)}/> 광고주별로 묶기</label>
        {filtered && <button type="button" className="btn secondary mini" onClick={() => setFilters(emptyLedgerFilters)}><X size={13}/> 필터 지우기</button>}
      </div>
      {!data && !loadError && <ControlEmpty>불러오는 중...</ControlEmpty>}
      {data && !items.length && <ControlEmpty>아직 장부가 비어 있어요. {canEdit ? '"게시판에서 가져오기"로 네이버웍스 게시판 제목을 붙여 넣으면 한 번에 옮길 수 있어요.' : ''}</ControlEmpty>}
      {data && items.length > 0 && !shown.length && <ControlEmpty>조건에 맞는 계정이 없어요.</ControlEmpty>}
      {shown.length > 0 && <div className="ctrl-table-wrap" data-no-universal-filter>
        <table className="ctrl-table wide ad-ledger-table">
          <thead><tr><th>광고주</th><th>매체</th><th>계정 아이디</th><th>세금계산서</th><th>영업 경로</th><th>수수료</th><th>상태</th><th>등록</th><th>유니버스</th><th>메모</th>{canEdit && <th>관리</th>}</tr></thead>
          <tbody>
            {pageGroups.map(g => [
              grouped && g.entries.length > 1 && <tr key={`${g.key}-head`} className="ad-ledger-group"><td colSpan={colCount}><b>{g.title}</b><span className="ctrl-muted"> · 계정 {g.entries.length}개 ({[...new Set(g.entries.map(e => e.media))].join(' / ')})</span></td></tr>,
              ...g.entries.map(e => row(e, grouped && g.entries.length > 1)),
            ])}
          </tbody>
        </table>
      </div>}
      {shown.length > 0 && <LedgerPager page={safePage} pageCount={pageCount} total={shown.length} onGo={goPage}/>}
    </ControlPanel>}

    {tab === 'partners' && <PartnersPanel partners={partners} canEdit={canEdit} onChanged={next => setData(d => (d ? { ...d, partners: next } : d))} onEntriesStale={load}/>}
    {tab === 'history' && <HistoryPanel/>}

    {editing && data && <EntryModal
      initial={editing.input}
      isNew={!editing.id}
      partners={partners}
      advertisers={data.advertisers}
      canSettle={Boolean(data.canSettle)}
      onClose={() => setEditing(null)}
      onSave={async (input, newPartner) => {
        let next = input;
        if (newPartner) {
          const r = await adLedgerApi.savePartner(newPartner);
          const created = r.partners.find(p => p.name.toLowerCase() === newPartner.name.trim().toLowerCase());
          next = { ...input, partnerId: created?.id || '' };
        }
        if (editing.id) await adLedgerApi.update(editing.id, next);
        else await adLedgerApi.create(next);
        setEditing(null);
        setNotice(editing.id ? '장부를 고쳤어요.' : '장부에 추가했어요.');
        await load();
      }}/>}
    {cleanupOpen && <CleanupModal onClose={() => setCleanupOpen(false)} onDone={async message => { setCleanupOpen(false); setNotice(message); await load(); }}/>}
    {importOpen && <ImportModal onClose={() => setImportOpen(false)} onDone={async message => { setImportOpen(false); setNotice(message); await load(); }}/>}
  </div>;
}

function EntryModal({ initial, isNew, partners, advertisers, canSettle, onClose, onSave }: {
  initial: LedgerEntryInput;
  canSettle: boolean;
  isNew: boolean;
  partners: LedgerPartner[];
  advertisers: Array<{ id: string; name: string }>;
  onClose: () => void;
  onSave: (input: LedgerEntryInput, newPartner: { name: string; kind: LedgerPartnerKind } | null) => Promise<void>;
}) {
  const [v, setV] = useState<LedgerEntryInput>(initial);
  const [partnerChoice, setPartnerChoice] = useState(initial.partnerId);
  const [newPartner, setNewPartner] = useState<{ name: string; kind: LedgerPartnerKind }>({ name: '', kind: 'agency' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<LedgerEntryInput>) => setV(prev => ({ ...prev, ...patch }));

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!v.media.trim()) { setError('매체를 입력해 주세요.'); return; }
    if (!v.advertiserName.trim()) { setError('광고주 이름을 입력해 주세요.'); return; }
    if (v.businessNo.trim() && v.businessNo.replace(/\D/g, '').length !== 10) { setError('사업자등록번호는 숫자 10자리로 입력해 주세요(예: 123-45-67890).'); return; }
    const adding = partnerChoice === NEW_PARTNER;
    if (adding && !newPartner.name.trim()) { setError('새 영업 경로 이름을 입력해 주세요.'); return; }
    setError(''); setSaving(true);
    try { await onSave({ ...v, partnerId: adding ? '' : partnerChoice }, adding ? newPartner : null); }
    catch (err) { setError(errorText(err, '저장하지 못했어요.')); }
    finally { setSaving(false); }
  };

  return <ModalPortal onClose={onClose} wide>
    <form onSubmit={submit} className="ad-ledger-modal" data-no-action-modal>
      <div className="modal-head"><div><h3>{isNew ? '광고계정 추가' : '광고계정 고치기'}</h3><p>네이버웍스 게시판 한 줄과 같은 내용이에요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="ctrl-form-grid">
        <label>매체<input list="ad-ledger-media" value={v.media} onChange={e => set({ media: e.target.value })} placeholder="예: 네이버, GFA, advoost" required/></label>
        <datalist id="ad-ledger-media">{MEDIA_SUGGESTIONS.map(m => <option key={m} value={m}/>)}</datalist>
        <label>광고주 이름<input value={v.advertiserName} onChange={e => set({ advertiserName: e.target.value })} placeholder="회사명이나 로그인 ID" required/></label>
        <label>로그인 ID (선택)<input value={v.loginId} onChange={e => set({ loginId: e.target.value })} placeholder="예: barewall"/></label>
        <label>광고주 계정 아이디<input value={v.accountNo} onChange={e => set({ accountNo: e.target.value })} placeholder="예: 1933239"/></label>
        <label>사업자등록번호 (선택)<input value={v.businessNo} inputMode="numeric" onChange={e => set({ businessNo: e.target.value })} placeholder="예: 123-45-67890"/></label>
        <label>세금계산서<select value={v.taxMode} onChange={e => set({ taxMode: e.target.value as LedgerTaxMode })}>{(Object.keys(TAX_LABEL) as LedgerTaxMode[]).map(k => <option key={k} value={k}>{TAX_LABEL[k]}</option>)}</select></label>
        <label>상태<select value={v.status} onChange={e => set({ status: e.target.value as LedgerEntryInput['status'] })}><option value="active">{STATUS_LABEL.active}</option><option value="stopped">{STATUS_LABEL.stopped}</option></select></label>
        <label>영업 경로<select value={partnerChoice} onChange={e => setPartnerChoice(e.target.value)}>
          <option value="">없음</option>
          {partners.filter(p => !p.endedOn || p.id === partnerChoice).map(p => <option key={p.id} value={p.id}>{p.name} ({PARTNER_KIND_LABEL[p.kind]}){p.endedOn ? ' · 거래 종료' : ''}</option>)}
          <option value={NEW_PARTNER}>+ 새로 추가</option>
        </select></label>
        {partnerChoice === NEW_PARTNER
          ? <div className="ad-ledger-new-partner">
            <label>새 영업 경로 이름<input value={newPartner.name} onChange={e => setNewPartner(p => ({ ...p, name: e.target.value }))} placeholder="예: 아토모스"/></label>
            <label>구분<select value={newPartner.kind} onChange={e => setNewPartner(p => ({ ...p, kind: e.target.value as LedgerPartnerKind }))}>{KINDS.map(k => <option key={k} value={k}>{PARTNER_KIND_LABEL[k]}</option>)}</select></label>
          </div>
          : <span/>}
        {canSettle && <label>영업 경로 수수료율(예외, %)<input value={v.partnerRate} inputMode="decimal" onChange={e => set({ partnerRate: e.target.value })} placeholder="비우면 수수료율 표대로"/></label>}
        <label>수수료<select value={v.commissionMode} onChange={e => set({ commissionMode: e.target.value as LedgerEntryInput['commissionMode'] })}><option value="none">없음</option><option value="fee">수수료 지급</option><option value="personal">개인지급</option><option value="business">사업자지급</option></select></label>
        <label>수수료 받는 사람<input value={v.commissionRecipient} disabled={v.commissionMode === 'none'} onChange={e => set({ commissionRecipient: e.target.value })} placeholder="예: 이선훈"/></label>
        <label>수수료율(%)<input value={v.commissionRate} inputMode="decimal" disabled={v.commissionMode === 'none'} onChange={e => set({ commissionRate: e.target.value })} placeholder="예: 5"/></label>
        <label>추가 수당 받는 사람(함께 관리)<input value={v.bonusRecipient} onChange={e => set({ bonusRecipient: e.target.value })} placeholder="예: 이선훈 (없으면 비워요)"/></label>
        <label>추가 수당율(%)<input value={v.bonusRate} inputMode="decimal" disabled={!v.bonusRecipient.trim()} onChange={e => set({ bonusRate: e.target.value })} placeholder="비우면 1"/></label>
        <label>등록한 사람<input value={v.registeredBy} onChange={e => set({ registeredBy: e.target.value })} placeholder={isNew ? '비우면 내 이름' : ''}/></label>
        <label>등록일<input type="date" value={v.registeredOn} onChange={e => set({ registeredOn: e.target.value })}/></label>
        <label>유니버스 광고주 연결<select value={v.advertiserId} onChange={e => set({ advertiserId: e.target.value })}><option value="">연결 안 함</option>{advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="ad-ledger-wide">메모<textarea rows={2} value={v.memo} onChange={e => set({ memo: e.target.value })}/></label>
      </div>
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>취소</button><button type="submit" className="btn primary" disabled={saving}>{saving ? '저장 중…' : '저장'}</button></div>
    </form>
  </ModalPortal>;
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{ rows: LedgerPreviewRow[]; skipped: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = preview?.rows.filter(r => !r.duplicate && !r.invalid && r.status !== 'link') ?? [];
  const linking = preview?.rows.filter(r => r.status === 'link' && !r.invalid).length ?? 0;
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [zipNote, setZipNote] = useState('');
  const SHOW_MAX = 300;
  const listed = (preview?.rows ?? []).filter(r => !onlyIssues || r.invalid || r.sameAccount || r.warnings.length);

  const loadZip = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError(''); setZipNote(''); setPreview(null);
    try {
      const { text: fromZip, boards } = await readBoardBackupZip(file);
      if (!fromZip) { setError('이 파일에서 게시판 글 목록을 찾지 못했어요. 네이버웍스 게시판 백업 zip이 맞는지 확인해 주세요.'); return; }
      setText(fromZip);
      setZipNote(`${file.name}에서 게시판 ${boards}개의 글 목록을 읽었어요.`);
      setPreview(await adLedgerApi.preview(fromZip));
    } catch (err) { setError(errorText(err, '백업 파일을 읽지 못했어요.')); }
    finally { setBusy(false); }
  };

  const runPreview = async () => {
    setBusy(true); setError('');
    try { setPreview(await adLedgerApi.preview(text)); }
    catch (err) { setError(errorText(err, '미리보기를 만들지 못했어요.')); }
    finally { setBusy(false); }
  };
  const runImport = async () => {
    setBusy(true); setError('');
    try {
      const r = await adLedgerApi.importText(text);
      const extra = [
        r.sameAccount ? `그중 ${r.sameAccount}건은 같은 매체·계정 아이디가 이미 있어 '중복 의심'으로 표시했어요.` : '',
        r.linked ? `예전에 넣은 ${r.linked}건은 게시판 글과 이어 두었어요.` : '',
        r.duplicates ? `이미 있는 글 ${r.duplicates}건은 그대로 뒀어요.` : '',
        r.invalid ? `칸이 빠진 ${r.invalid}건은 넣지 않았어요.` : '',
      ].filter(Boolean).join(' ');
      await onDone(`게시판에서 ${r.saved}건을 장부에 넣었어요.${extra ? ` ${extra}` : ''}`);
    } catch (err) { setError(errorText(err, '가져오지 못했어요.')); setBusy(false); }
  };

  return <ModalPortal onClose={onClose} wide>
    <div data-no-action-modal>
      <div className="modal-head"><div><h3>게시판에서 가져오기</h3><p>네이버웍스 게시판 백업 파일(zip)을 올리거나, "광고관리" 게시판 제목을 줄마다 붙여 넣어 주세요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="ad-ledger-zip">
        <label className="btn secondary"><FileArchive size={15}/> 백업 파일(zip) 올리기<input type="file" accept=".zip,application/zip" hidden disabled={busy} onChange={e => { void loadZip(e.target.files?.[0]); e.target.value = ''; }}/></label>
        <span className="ctrl-muted">{zipNote || '네이버웍스 게시판 "전체 내역 다운로드"로 받은 zip이에요. 글 제목·날짜·올린 사람만 읽고, 첨부 파일은 넣지 않아요.'}</span>
      </div>
      <textarea className="ad-ledger-paste" rows={7} value={text} onChange={e => { setText(e.target.value); setPreview(null); }}
        placeholder={'네이버 / 주식회사 수림굴비 / 1933239 / yes / 아토모스 / 이선훈 수수료지급\n이선훈 · 2026. 12. 18 · 읽음 2\nGFA / (주)아트뮤코리아 / barewall (208737) / 1809312 / yes / 이상근 / 이주연 개인지급'}/>
      {preview && <>
        <div className="ad-ledger-preview-head"><p className="ctrl-muted">새로 넣을 계정 {ready.length}건{ready.filter(r => r.sameAccount).length ? ` (중복 의심 ${ready.filter(r => r.sameAccount).length}건 포함)` : ''}{linking ? ` · 예전 줄과 이어 둘 글 ${linking}건` : ''} · 이미 있음 {preview.rows.filter(r => r.duplicate).length}건 · 칸이 빠짐 {preview.rows.filter(r => r.invalid).length}건{preview.skipped.length ? ` · 읽지 못한 줄 ${preview.skipped.length}개` : ''} · 확인할 점 있는 줄 {preview.rows.filter(r => r.warnings.length).length}건</p>
          <label className="ad-ledger-toggle"><input type="checkbox" checked={onlyIssues} onChange={e => setOnlyIssues(e.target.checked)}/> 확인할 줄만 보기</label></div>
        <div className="ctrl-table-wrap ad-ledger-preview" data-no-universal-filter>
          <table className="ctrl-table wide">
            <thead><tr><th>결과</th><th>매체</th><th>광고주</th><th>계정 아이디</th><th>세금계산서</th><th>영업 경로</th><th>수수료</th><th>등록</th></tr></thead>
            <tbody>{listed.slice(0, SHOW_MAX).map((r, i) => <tr key={i}>
              <td>{r.invalid ? <ControlStatus tone="danger">칸 빠짐</ControlStatus> : r.duplicate ? <ControlStatus tone="neutral">이미 있음</ControlStatus> : r.status === 'link' ? <ControlStatus tone="neutral">이어 둠</ControlStatus> : r.sameAccount ? <ControlStatus tone="warning">넣음 · 중복 의심</ControlStatus> : <ControlStatus tone="success">새로 넣음</ControlStatus>}
                {r.warnings.map(w => <span key={w} className="ctrl-cell-sub">{w}</span>)}</td>
              <td>{r.media}</td>
              <td><b>{r.advertiserName}</b>{r.loginId && r.loginId !== r.advertiserName && <span className="ctrl-cell-sub">{r.loginId}</span>}</td>
              <td>{r.accountNo}</td>
              <td>{TAX_LABEL[r.taxMode]}</td>
              <td>{r.partnerName || '-'}{r.partnerIsNew && <span className="ctrl-cell-sub">새 영업 경로(미분류)로 추가</span>}</td>
              <td>{commissionText(r)}</td>
              <td>{r.registeredOn || '-'}{r.registeredBy && <span className="ctrl-cell-sub">{r.registeredBy}</span>}</td>
            </tr>)}</tbody>
          </table>
          {listed.length > SHOW_MAX && <p className="ctrl-muted">화면에는 {SHOW_MAX}줄만 보여요. 나머지 {listed.length - SHOW_MAX}줄도 함께 들어가요.</p>}
        </div>
        {preview.skipped.length > 0 && <details className="ctrl-muted"><summary>읽지 못한 줄 보기</summary>{preview.skipped.map((s, i) => <div key={i}>{s}</div>)}</details>}
      </>}
      <div className="modal-actions">
        <button type="button" className="btn secondary" onClick={onClose}>취소</button>
        {!preview
          ? <button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={() => void runPreview()}>{busy ? '읽는 중…' : '미리보기'}</button>
          : <button type="button" className="btn primary" disabled={busy || !ready.length} onClick={() => void runImport()}>{busy ? '넣는 중…' : `${ready.length}건 장부에 넣기`}</button>}
      </div>
    </div>
  </ModalPortal>;
}

const CLEANUP_FIELD_LABEL: Record<string, string> = {
  media: '매체', advertiserName: '광고주', loginId: '로그인 ID', accountNo: '계정 아이디', taxMode: '세금계산서', partnerName: '영업 경로',
  commissionMode: '수수료', commissionRecipient: '받는 사람', memo: '메모', advertiserId: '유니버스 연결', registeredOn: '등록일', registeredBy: '등록한 사람',
};
function cleanupValue(field: string, v: string) {
  if (!v) return '(비어 있음)';
  if (field === 'taxMode') return TAX_LABEL[v as LedgerTaxMode] || v;
  if (field === 'commissionMode') return COMMISSION_LABEL[v as keyof typeof COMMISSION_LABEL] || v;
  return v;
}

/** 장부 정리: 미리보기로 바뀔 줄과 합칠 줄을 보여주고, 누르면 적용합니다. */
function CleanupModal({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => Promise<void> }) {
  const [plan, setPlan] = useState<LedgerCleanupSummary | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    adLedgerApi.cleanup(false).then(setPlan).catch(err => setError(errorText(err, '정리할 내용을 불러오지 못했어요.'))).finally(() => setBusy(false));
  }, []);
  const apply = async () => {
    setBusy(true); setError('');
    try {
      const r = await adLedgerApi.cleanup(true);
      await onDone(`장부를 정리했어요. ${r.updated}줄을 고쳤어요.${r.partnersRemoved ? ` 쓰이지 않는 영업 경로 ${r.partnersRemoved}개도 지웠어요.` : ''}`);
    } catch (err) { setError(errorText(err, '정리하지 못했어요.')); setBusy(false); }
  };
  const nothing = plan && !plan.updated;
  return <ModalPortal onClose={onClose} wide>
    <div data-no-action-modal>
      <div className="modal-head"><div><h3>장부 정리</h3><p>게시판에서 가져온 줄을 지금 방식으로 다시 읽고, 매체 이름을 맞추고, 같은 매체·계정 아이디 줄을 하나로 합쳐요. 가져온 뒤 직접 고친 줄은 그대로 둬요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X size={16}/></button></div>
      {error && <div className="ctrl-form-error">{error}</div>}
      {busy && !plan && <ControlEmpty>정리할 내용을 살펴보는 중...</ControlEmpty>}
      {plan && <>
        <p className="ctrl-muted">전체 {plan.total}줄 중 고칠 줄 {plan.updated}줄 (줄을 합치거나 지우지 않아요){plan.editedSkipped ? ` · 직접 고친 줄 ${plan.editedSkipped}줄은 그대로` : ''}{plan.newPartners.length ? ` · 새 영업 경로 ${plan.newPartners.length}개(미분류)` : ''}</p>
        {nothing && <ControlEmpty>정리할 것이 없어요.</ControlEmpty>}
        {plan.samples.length > 0 && <div className="ad-ledger-preview ad-ledger-cleanup-list">
          {plan.samples.map((s, i) => <div key={i} className="ad-ledger-cleanup-row"><b>{s.label}</b>
            {s.changes.map(c => <span key={c.field}>{CLEANUP_FIELD_LABEL[c.field] || c.field}: {cleanupValue(c.field, c.before)} → <b>{cleanupValue(c.field, c.after)}</b></span>)}
          </div>)}
          {plan.updated > plan.samples.length && <p className="ctrl-muted">화면에는 {plan.samples.length}줄만 보여요. 나머지 {plan.updated - plan.samples.length}줄도 함께 고쳐요.</p>}
        </div>}
      </>}
      <div className="modal-actions">
        <button type="button" className="btn secondary" onClick={onClose}>취소</button>
        <button type="button" className="btn primary" disabled={busy || !plan || Boolean(nothing)} onClick={() => void apply()}>{busy && plan ? '정리하는 중…' : '정리하기'}</button>
      </div>
    </div>
  </ModalPortal>;
}

function PartnersPanel({ partners, canEdit, onChanged, onEntriesStale }: { partners: LedgerPartner[]; canEdit: boolean; onChanged: (next: LedgerPartner[]) => void; onEntriesStale: () => Promise<void> }) {
  const [draft, setDraft] = useState<{ name: string; kind: LedgerPartnerKind }>({ name: '', kind: 'agency' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const save = async (input: { name: string; kind: LedgerPartnerKind; note?: string }, id?: string) => {
    if (!input.name.trim()) { setError('이름을 입력해 주세요.'); return; }
    setError(''); setBusy(id || 'new');
    try { onChanged((await adLedgerApi.savePartner(input, id)).partners); if (!id) setDraft({ name: '', kind: 'agency' }); await onEntriesStale(); }
    catch (err) { setError(errorText(err, '저장하지 못했어요.')); }
    finally { setBusy(''); }
  };
  const [showEnded, setShowEnded] = useState(false);
  const shown = partners.filter(p => showEnded || !p.endedOn);
  const endedCount = partners.filter(p => p.endedOn).length;
  const toggleEnd = async (p: LedgerPartner) => {
    const ending = !p.endedOn;
    if (ending && !window.confirm(`${p.name}을(를) 거래 종료할까요?\n목록과 수수료율 카드에서 숨겨지고, 지난 정산과 장부 기록은 그대로 남아요.${p.activeCount ? `\n아직 운영 중인 계정이 ${p.activeCount}개 있어요. 정산은 그 계정대로 계속 계산돼요.` : ''}`)) return;
    setError(''); setBusy(p.id);
    try { onChanged((await adLedgerApi.endPartner(p.id, ending)).partners); await onEntriesStale(); }
    catch (err) { setError(errorText(err, '바꾸지 못했어요.')); }
    finally { setBusy(''); }
  };
  const remove = async (p: LedgerPartner) => {
    if (!window.confirm(`영업 경로 ${p.name}을(를) 완전히 지울까요? 장부 계정에 쓰이지 않은 이름만 지울 수 있어요.`)) return;
    setBusy(p.id);
    try { onChanged((await adLedgerApi.removePartner(p.id)).partners); await onEntriesStale(); }
    catch (err) { setError(errorText(err, '지우지 못했어요.')); }
    finally { setBusy(''); }
  };
  return <ControlPanel title="영업 경로" description="대대행사·내부 영업자·프리랜서 이름 목록이에요. 게시판에서 가져온 새 이름은 미분류로 들어오니 구분을 골라 주세요. 더 거래하지 않는 사람은 거래 종료로 숨겨요(기록은 남아요).">
    {error && <div className="ctrl-form-error">{error}</div>}
    {endedCount > 0 && <label className="ad-ledger-toggle"><input type="checkbox" checked={showEnded} onChange={e => setShowEnded(e.target.checked)}/> 거래 종료한 영업 경로도 보기 ({endedCount})</label>}
    {canEdit && <div className="ctrl-inline-form">
      <input value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} placeholder="이름 (예: 아토모스)" aria-label="영업 경로 이름"/>
      <select value={draft.kind} onChange={e => setDraft(d => ({ ...d, kind: e.target.value as LedgerPartnerKind }))} aria-label="구분">{KINDS.map(k => <option key={k} value={k}>{PARTNER_KIND_LABEL[k]}</option>)}</select>
      <button type="button" className="btn primary" disabled={busy === 'new'} onClick={() => void save(draft)}><Plus size={14}/> 추가</button>
    </div>}
    <div className="ctrl-list">
      {shown.map(p => <div className={`ctrl-list-row${p.endedOn ? ' ad-ledger-ended' : ''}`} key={p.id}>
        <div><b>{p.name}</b><small>계정 {p.entryCount}건{p.activeCount !== undefined && p.activeCount !== p.entryCount ? ` · 운영 중 ${p.activeCount}건` : ''}{p.endedOn ? ` · ${p.endedOn} 거래 종료` : ''}</small></div>
        <div className="ctrl-row-actions">
          {canEdit
            ? <select className="ctrl-select ad-ledger-kind" value={p.kind} disabled={busy === p.id} aria-label={`${p.name} 구분`} onChange={e => void save({ name: p.name, kind: e.target.value as LedgerPartnerKind, note: p.note }, p.id)}>{KINDS.map(k => <option key={k} value={k}>{PARTNER_KIND_LABEL[k]}</option>)}</select>
            : <ControlStatus tone={p.kind === 'unknown' ? 'warning' : 'info'}>{PARTNER_KIND_LABEL[p.kind]}</ControlStatus>}
          {canEdit && <button type="button" className="btn secondary mini" disabled={busy === p.id} onClick={() => void toggleEnd(p)}>{p.endedOn ? '다시 시작' : '거래 종료'}</button>}
          {canEdit && !p.entryCount && <button type="button" className="icon-btn danger" aria-label={`${p.name} 지우기`} title="쓰이지 않은 이름이라 지울 수 있어요" disabled={busy === p.id} onClick={() => void remove(p)}><Trash2 size={15}/></button>}
        </div>
      </div>)}
      {!shown.length && <ControlEmpty>{partners.length ? '모두 거래 종료했어요.' : '아직 영업 경로가 없어요.'}</ControlEmpty>}
    </div>
  </ControlPanel>;
}

function HistoryPanel() {
  const [items, setItems] = useState<LedgerHistoryItem[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const fetchPage = useCallback(async (before?: string) => {
    setLoading(true); setError('');
    try {
      const page = await adLedgerApi.history(before);
      setItems(prev => (before ? [...prev, ...page.items] : page.items)); setNextBefore(page.nextBefore);
    } catch (err) { setError(errorText(err, '변경 기록을 불러오지 못했어요.')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void fetchPage(); }, [fetchPage]);
  return <ControlPanel title="변경 기록" description="장부를 넣고 고치고 지운 기록이에요. 서버에 저장되고 고치거나 지울 수 없어요.">
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="ctrl-timeline">
      {items.map(e => <div key={e.id}><time>{when(e.createdAt)}</time><div><b>{e.title}</b>{e.detail && <small>{e.detail}</small>}<small>처리: {e.actor}</small></div><span/></div>)}
    </div>
    {loading && <ControlEmpty>불러오는 중...</ControlEmpty>}
    {!loading && !items.length && !error && <ControlEmpty>아직 기록이 없어요.</ControlEmpty>}
    {nextBefore && !loading && <div className="ctrl-action-line"><button type="button" className="btn secondary" onClick={() => void fetchPage(nextBefore)}>더 보기</button></div>}
  </ControlPanel>;
}
