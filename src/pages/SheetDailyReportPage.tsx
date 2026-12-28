import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, ExternalLink, FileSpreadsheet, Link2, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { DriveSheetPicker } from '../components/DriveSheetPicker';
import { reportSheetsApi, type ReportSheetChange, type ReportSheetGrid, type ReportSheetRow } from '../utils/reportSheetsApi';

/**
 * 보고서 센터 > 시트 데일리 보고
 * 광고주에게 매일 보내던 구글 시트(월별 탭, 항목 × 날짜)를 그대로 씁니다.
 * - 유니버스가 메타·구글·네이버 광고비·매출을 자동으로 채웁니다(자동값).
 * - 자사몰 매출은 GA4 구매 매출로 채웁니다(GA4 기준, 취소·환불 미반영). 광고주마다 GA4 속성 ID를 연결해요.
 * - 틀린 값이나 연동이 없는 값은 마케터가 칸에서 바로 고칩니다(수정값, 노란 칸).
 *   수정값은 따로 저장돼 다음 수집이 와도 바뀌지 않고, ↺ 로 자동값으로 되돌릴 수 있어요.
 * - '시트에 반영'을 누르면 바뀔 칸을 먼저 보여주고, 확인하면 입력 칸에만 씁니다. 합계·ROAS 같은 수식 칸은 건드리지 않아요.
 */

const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const monthEnd = (month: string) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '' : Math.abs(n) < 10 && !Number.isInteger(n) ? `${Math.round(n * 1000) / 10}%` : Math.round(n).toLocaleString('ko-KR'));
const fmtTime = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const parseInput = (s: string): number | null => { const t = s.replace(/[₩,\s원]/g, ''); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
const differs = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) >= (Math.abs(a) >= 100 ? 1 : 0.005);

function EditableCell({ row, idx, canEdit, onSave }: { row: ReportSheetRow; idx: number; canEdit: boolean; onSave: (label: string, date: string, value: number | null) => Promise<void> }) {
  const cell = row.cells[idx];
  const [text, setText] = useState(fmt(cell.value));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setText(fmt(cell.value)); }, [cell.value]);
  const sheetDiff = cell.inSheet && differs(cell.value, cell.sheet);
  const title = [
    cell.auto !== null ? `유니버스 자동값 ${fmt(cell.auto)}` : '유니버스 자동값 없음',
    cell.edit !== null ? `수정값 ${fmt(cell.edit)}` : '',
    cell.inSheet ? `지금 시트 ${cell.sheet === null ? '(빈 칸)' : fmt(cell.sheet)}` : '시트에 이 날짜 칸 없음',
  ].filter(Boolean).join('\n');
  const commit = async () => {
    const n = parseInput(text);
    if (Number.isNaN(n)) { setText(fmt(cell.value)); return; }
    // 자동값과 같게 고치거나 비우면 수정값을 지우고 자동값으로 돌아갑니다.
    const next = n === null || (cell.auto !== null && !differs(n, cell.auto)) ? null : n;
    if (next === cell.edit || (next !== null && cell.edit !== null && !differs(next, cell.edit))) { setText(fmt(cell.value)); return; }
    setSaving(true);
    try { await onSave(row.label, cell.date, next); } finally { setSaving(false); }
  };
  const bg = cell.edit !== null ? '#fef9c3' : undefined;
  if (!canEdit) {
    return <td style={{ textAlign: 'right', background: bg, whiteSpace: 'nowrap' }} title={title}>{fmt(cell.value)}{sheetDiff && <span style={{ color: '#dc2626' }}> •</span>}</td>;
  }
  return (
    <td style={{ padding: 2, background: bg, position: 'relative' }} title={title}>
      <input
        value={text}
        disabled={saving}
        onChange={e => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setText(fmt(cell.value)); (e.target as HTMLInputElement).blur(); } }}
        style={{ width: 92, textAlign: 'right', border: '1px solid transparent', background: 'transparent', padding: '4px 6px', fontSize: 13 }}
        aria-label={`${row.label} ${cell.date}`}
      />
      {sheetDiff && <span style={{ position: 'absolute', top: 2, right: 3, width: 6, height: 6, borderRadius: 3, background: '#dc2626' }} />}
      {cell.edit !== null && (
        <button type="button" title={cell.auto !== null ? `자동값(${fmt(cell.auto)})으로 되돌리기` : '수정값 지우기'} onClick={() => void onSave(row.label, cell.date, null)}
          style={{ position: 'absolute', bottom: 1, right: 1, border: 0, background: 'transparent', color: '#a16207', cursor: 'pointer', padding: 0, lineHeight: 1 }}>
          <RotateCcw size={10} />
        </button>
      )}
    </td>
  );
}

export function SheetDailyReportPage() {
  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => [...advertiserList].sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const [advertiserId, setAdvertiserId] = useState('');
  const { filterValue } = useAdvertiserFilter();
  const topBarAdvertiser = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  useEffect(() => { if (topBarAdvertiser) setAdvertiserId(String(topBarAdvertiser.id)); }, [topBarAdvertiser]);

  const today = kstToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [grid, setGrid] = useState<ReportSheetGrid | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [sheetUrl, setSheetUrl] = useState('');
  const [tabPattern, setTabPattern] = useState('{YYYY}년 {M}월');
  const [linking, setLinking] = useState(false);
  const [editingLink, setEditingLink] = useState(false);

  const yesterday = addDays(today, -1);
  const defaultTo = (m: string) => (monthEnd(m) < yesterday ? monthEnd(m) : yesterday < `${m}-01` ? `${m}-01` : yesterday);
  const [pushFrom, setPushFrom] = useState(`${month}-01`);
  const [pushTo, setPushTo] = useState(defaultTo(month));
  useEffect(() => { setPushFrom(`${month}-01`); setPushTo(defaultTo(month)); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ga4Input, setGa4Input] = useState('');
  const [ga4Busy, setGa4Busy] = useState(false);
  const [editingGa4, setEditingGa4] = useState(false);
  const [preview, setPreview] = useState<{ changes: ReportSheetChange[]; tabName: string } | null>(null);
  const [pushing, setPushing] = useState(false);

  const load = useCallback(async (refreshGa4 = false) => {
    if (!advertiserId) { setGrid(null); return; }
    setLoading(true); setError('');
    try {
      const g = await reportSheetsApi.grid(advertiserId, month, refreshGa4);
      setGrid(g);
      if (g.link) setTabPattern(g.link.tabPattern);
    } catch (err) { setError(err instanceof Error ? err.message : '불러오지 못했어요.'); setGrid(null); }
    finally { setLoading(false); }
  }, [advertiserId, month]);
  useEffect(() => { void load(); setEditingLink(false); setEditingGa4(false); }, [load]);

  const flash = (msg: string) => { setNotice(msg); window.setTimeout(() => setNotice(''), 3500); };

  const saveEdit = async (label: string, date: string, value: number | null) => {
    try { await reportSheetsApi.saveEdits(advertiserId, [{ label, date, value }]); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : '저장하지 못했어요.'); }
  };
  const setSource = async (label: string, source: string) => {
    try { await reportSheetsApi.setRowSource(advertiserId, label, source); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : '저장하지 못했어요.'); }
  };
  const connect = async () => {
    setLinking(true); setError('');
    try {
      const r = await reportSheetsApi.link(advertiserId, sheetUrl, tabPattern);
      flash(`'${r.spreadsheetTitle}' 시트를 연결했어요.`);
      setSheetUrl(''); setEditingLink(false);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : '연결하지 못했어요.'); }
    finally { setLinking(false); }
  };
  const disconnect = async () => {
    if (!window.confirm('이 광고주의 보고 시트 연결을 끊을까요? 시트 내용과 유니버스 수정값은 그대로 남아요.')) return;
    try { await reportSheetsApi.unlink(advertiserId); await load(); } catch (err) { setError(err instanceof Error ? err.message : '끊지 못했어요.'); }
  };
  const connectGa4 = async () => {
    setGa4Busy(true); setError('');
    try {
      const r = await reportSheetsApi.linkGa4(advertiserId, ga4Input);
      flash(`GA4 속성 ${r.propertyId}를 연결했어요. 자사몰 매출을 불러오는 중이에요.`);
      setGa4Input(''); setEditingGa4(false);
      await load(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'GA4를 연결하지 못했어요.'); }
    finally { setGa4Busy(false); }
  };
  const disconnectGa4 = async () => {
    if (!window.confirm('이 광고주의 GA4 연결을 끊을까요? 자사몰 매출 줄은 직접 입력한 값만 남아요.')) return;
    try { await reportSheetsApi.unlinkGa4(advertiserId); await load(); } catch (err) { setError(err instanceof Error ? err.message : '끊지 못했어요.'); }
  };
  const startPush = async () => {
    setPushing(true); setError('');
    try { const r = await reportSheetsApi.push(advertiserId, month, pushFrom, pushTo, true); setPreview({ changes: r.changes, tabName: r.tabName }); }
    catch (err) { setError(err instanceof Error ? err.message : '미리보기를 만들지 못했어요.'); }
    finally { setPushing(false); }
  };
  const confirmPush = async () => {
    setPushing(true); setError('');
    try {
      const r = await reportSheetsApi.push(advertiserId, month, pushFrom, pushTo, false);
      setPreview(null);
      const checked = r.reportChecked ? ' 회사 업무 > 보고 체크에도 오늘 칸을 체크했어요.' : '';
      flash((r.written ? `'${r.tabName}' 탭에 ${r.written}칸을 반영했어요.` : '시트와 다른 칸이 없어서 바꾼 칸이 없어요.') + checked);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : '시트에 쓰지 못했어요.'); }
    finally { setPushing(false); }
  };

  // 오늘 이후 날짜는 숨깁니다(지난달·다음 달을 고르면 그 달 전체).
  const visibleIdx = useMemo(() => (grid ? grid.dates.map((d, i) => ({ d, i })).filter(x => x.d <= today).map(x => x.i) : []), [grid, today]);
  const canEdit = Boolean(grid?.canEdit);
  const link = grid?.link ?? null;
  const ga4 = grid?.ga4 ?? null;
  const showGa4Form = canEdit && (!ga4 || editingGa4);
  const showLinkForm = canEdit && (!link || editingLink);
  const editCount = grid?.rows.reduce((n, r) => n + r.cells.filter(c => c.edit !== null).length, 0) ?? 0;
  const diffCount = grid?.rows.reduce((n, r) => n + r.cells.filter((c, i) => visibleIdx.includes(i) && !r.formulaRow && r.source !== 'skip' && c.inSheet && !c.formula && c.value !== null && (c.sheet === null || differs(c.value, c.sheet))).length, 0) ?? 0;

  return (
    <div>
      <PageHeader title="시트 데일리 보고" description="광고주에게 보내는 구글 시트 보고를 유니버스 데이터로 채워요. 틀린 값은 칸에서 바로 고치고, 확인한 뒤 시트에 반영하면 시트의 입력 칸만 바뀌어요." />

      <section className="card ops-card" style={{ marginBottom: 16 }}>
        <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
          <select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
            <option value="">광고주를 골라 주세요</option>
            {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input type="month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} aria-label="보고 월" />
          <button className="btn secondary" onClick={() => void load(Boolean(grid?.ga4 && canEdit))} disabled={!advertiserId || loading} title="유니버스 데이터와 시트를 다시 읽어요"><RefreshCw size={15} /> {loading ? '불러오는 중…' : '다시 불러오기'}</button>
          {link && canEdit && !grid?.sheetError && (
            <>
              <span style={{ marginLeft: 'auto', fontSize: 13, color: '#64748b' }}>반영할 날짜</span>
              <input type="date" value={pushFrom} min={`${month}-01`} max={pushTo} onChange={e => setPushFrom(e.target.value)} aria-label="반영 시작일" />
              <span style={{ color: '#94a3b8' }}>~</span>
              <input type="date" value={pushTo} min={pushFrom} max={monthEnd(month)} onChange={e => setPushTo(e.target.value)} aria-label="반영 종료일" />
              <button className="btn primary" onClick={() => void startPush()} disabled={pushing}><Upload size={15} /> {pushing ? '확인 중…' : '시트에 반영'}</button>
            </>
          )}
        </div>
        {grid && (
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>
            노란 칸 = 마케터가 고친 값({editCount}칸) · 빨간 점 = 지금 시트 값과 다름({diffCount}칸) · 회색 줄 = 시트 수식(합계·ROAS 등, 시트가 계산)
            {link?.lastPushedAt ? ` · 마지막 반영 ${fmtTime(link.lastPushedAt)}${link.lastPushedBy ? ` ${link.lastPushedBy}` : ''} (${link.lastPushCount}칸)` : ''}
          </div>
        )}
        {notice && <div className="db-settings-message" style={{ marginTop: 8 }}>{notice}</div>}
        {error && <div className="db-settings-message bad" style={{ marginTop: 8 }}>{error}</div>}
      </section>

      {grid && (
        <section className="card ops-card" style={{ marginBottom: 16 }}>
          {link && !editingLink ? (
            <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
              <FileSpreadsheet size={16} />
              <strong>{link.spreadsheetTitle || '보고 시트'}</strong>
              <span style={{ fontSize: 13, color: '#64748b' }}>이번 달 탭: {grid.tabName}</span>
              <a className="btn secondary" href={`https://docs.google.com/spreadsheets/d/${link.spreadsheetId}/edit`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> 시트 열기</a>
              {canEdit && <button className="btn secondary" onClick={() => { setEditingLink(true); setSheetUrl(''); }}>바꾸기</button>}
              {canEdit && <button className="btn secondary" onClick={() => void disconnect()}>연결 끊기</button>}
            </div>
          ) : showLinkForm ? (
            <div>
              <strong><Link2 size={15} style={{ verticalAlign: -2 }} /> 보고 시트 연결</strong>
              <div style={{ fontSize: 13, color: '#64748b', margin: '4px 0 8px' }}>
                지금 광고주에게 보내는 구글 시트 주소를 넣어 주세요. 월별 탭(예: 2026년 12월)의 A열 항목 이름과 날짜 줄을 읽어서 그대로 맞춰 써요.
                {grid.configured && grid.serviceAccountEmail
                  ? <> 먼저 시트를 <b>{grid.serviceAccountEmail}</b> 에 편집자로 공유해 주세요.</>
                  : <> 서버에 구글 서비스 계정이 아직 설정되지 않아 지금은 연결할 수 없어요(GOOGLE_SERVICE_ACCOUNT_JSON).</>}
              </div>
              <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
                <input value={sheetUrl} onChange={e => setSheetUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" style={{ minWidth: 360 }} />
                <input value={tabPattern} onChange={e => setTabPattern(e.target.value)} title="월별 탭 이름 형식. {YYYY}=연도, {M}=월" style={{ width: 150 }} />
                <button className="btn primary" onClick={() => void connect()} disabled={!sheetUrl.trim() || linking || !grid.configured}>{linking ? '연결 중…' : '연결'}</button>
                {editingLink && <button className="btn secondary" onClick={() => setEditingLink(false)}>취소</button>}
              </div>
              <DriveSheetPicker
                createFor={{ advertiserId: grid.advertiser.id, advertiserName: grid.advertiser.name }}
                onPick={(url, name) => { setSheetUrl(url); flash(`'${name}' 시트를 골랐어요. 탭 이름 형식을 확인하고 연결을 눌러 주세요.`); }}
              />
            </div>
          ) : (
            <div style={{ fontSize: 13, color: '#64748b' }}>이 광고주는 아직 보고 시트가 연결되지 않았어요. 보고서 생성 권한이 있는 팀원이 연결할 수 있어요.</div>
          )}
          {grid.sheetError && <div className="db-settings-message bad" style={{ marginTop: 8 }}>{grid.sheetError}</div>}
          {!link && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>시트를 연결하기 전에는 유니버스에 연동된 매체 값만 보여요.</div>}
        </section>
      )}

      {grid && (
        <section className="card ops-card" style={{ marginBottom: 16 }}>
          {ga4 && !editingGa4 ? (
            <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
              <BarChart3 size={16} />
              <strong>자사몰 매출: GA4 속성 {ga4.propertyId}</strong>
              <span style={{ fontSize: 12, background: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: 8 }}>{ga4.note}</span>
              {ga4.lastSyncedAt && <span style={{ fontSize: 13, color: '#64748b' }}>마지막 불러오기 {fmtTime(ga4.lastSyncedAt)}</span>}
              {canEdit && <button className="btn secondary" onClick={() => { setEditingGa4(true); setGa4Input(ga4.propertyId); }}>바꾸기</button>}
              {canEdit && <button className="btn secondary" onClick={() => void disconnectGa4()}>연결 끊기</button>}
            </div>
          ) : showGa4Form ? (
            <div>
              <strong><BarChart3 size={15} style={{ verticalAlign: -2 }} /> 자사몰 매출 GA4 연결</strong>
              <div style={{ fontSize: 13, color: '#64748b', margin: '4px 0 8px' }}>
                자사몰 매출을 GA4 구매 매출(purchase 이벤트)로 채워요. GA4 기준이라 취소·환불은 빠지고, 어제·오늘 값은 GA4 처리 중이라 조금 늘 수 있어요.
                {grid.configured && grid.serviceAccountEmail
                  ? <> GA4 관리 &gt; 속성 액세스 관리에 <b>{grid.serviceAccountEmail}</b> 을 뷰어로 추가한 뒤, 속성 설정의 숫자 속성 ID를 넣어 주세요.</>
                  : <> 서버에 구글 서비스 계정이 아직 설정되지 않아 지금은 연결할 수 없어요(GOOGLE_SERVICE_ACCOUNT_JSON).</>}
              </div>
              <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
                <input value={ga4Input} onChange={e => setGa4Input(e.target.value)} placeholder="GA4 속성 ID (예: 123456789)" style={{ minWidth: 240 }} />
                <button className="btn primary" onClick={() => void connectGa4()} disabled={!ga4Input.trim() || ga4Busy || !grid.configured}>{ga4Busy ? '확인 중…' : '연결'}</button>
                {editingGa4 && <button className="btn secondary" onClick={() => setEditingGa4(false)}>취소</button>}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 13, color: '#64748b' }}>이 광고주는 자사몰 매출용 GA4가 아직 연결되지 않았어요. 보고서 생성 권한이 있는 팀원이 연결할 수 있어요.</div>
          )}
          {ga4?.lastError && <div className="db-settings-message bad" style={{ marginTop: 8 }}>{ga4.lastError}</div>}
        </section>
      )}

      {grid && (
        <section className="card ops-card" style={{ padding: 0 }}>
          <div className="table-scroll">
            <table className="ops-table" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={{ position: 'sticky', left: 0, background: '#fff', zIndex: 2, minWidth: 200 }}>{grid.advertiser.name} 항목</th>
                  {link && canEdit && <th style={{ minWidth: 150 }}>채우는 값</th>}
                  {visibleIdx.map(i => {
                    const d = grid.dates[i];
                    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
                    return <th key={d} style={{ textAlign: 'right', whiteSpace: 'nowrap', color: wd === 0 ? '#dc2626' : wd === 6 ? '#2563eb' : undefined }}>{Number(d.slice(8))}일 ({WEEKDAY[wd]})</th>;
                  })}
                </tr>
              </thead>
              <tbody>
                {grid.rows.map(row => (
                  <tr key={row.key} style={row.formulaRow ? { color: '#94a3b8', background: '#f8fafc' } : undefined}>
                    <td style={{ position: 'sticky', left: 0, background: row.formulaRow ? '#f8fafc' : '#fff', zIndex: 1, whiteSpace: 'nowrap', fontWeight: row.formulaRow ? 400 : 600 }}>
                      {row.label}
                      {!row.formulaRow && row.source.startsWith('ga4.') && <div style={{ fontSize: 11, fontWeight: 400, color: '#0369a1' }}>{ga4?.note || 'GA4 기준, 취소·환불 미반영'}</div>}
                    </td>
                    {link && canEdit && (
                      <td>
                        {row.formulaRow ? <span style={{ fontSize: 12 }}>시트 수식</span> : (
                          <select value={row.source} onChange={e => void setSource(row.label, e.target.value)} style={{ fontSize: 12, maxWidth: 160 }}>
                            {grid.sources.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                          </select>
                        )}
                      </td>
                    )}
                    {visibleIdx.map(i => row.formulaRow
                      ? <td key={i} style={{ textAlign: 'right', whiteSpace: 'nowrap' }} title="시트 수식이 계산한 값(유니버스는 쓰지 않아요)">{fmt(row.cells[i].sheet)}</td>
                      : row.source === 'skip'
                        ? <td key={i} style={{ textAlign: 'right', color: '#cbd5e1' }} title="시트에 쓰지 않는 줄">{fmt(row.cells[i].sheet)}</td>
                        : <EditableCell key={i} row={row} idx={i} canEdit={canEdit} onSave={saveEdit} />)}
                  </tr>
                ))}
                {!grid.rows.length && <tr><td colSpan={visibleIdx.length + 2} style={{ textAlign: 'center', color: '#94a3b8' }}>보여줄 항목이 없어요.</td></tr>}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '8px 16px', fontSize: 12, color: '#94a3b8' }}>
            칸에 마우스를 올리면 유니버스 자동값·수정값·지금 시트 값을 볼 수 있어요. 직접 입력 줄(카카오, GFA 등)은 고친 칸만 시트에 써요. 자사몰 매출은 GA4를 연결하면 자동으로 채워요.
          </div>
        </section>
      )}

      {preview && (
        <div className="modal-backdrop" onClick={() => !pushing && setPreview(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: 720, width: '100%' }}>
            <div className="modal-head">
              <div>
                <h3>시트에 반영하기 전에 확인해 주세요</h3>
                <p>'{preview.tabName}' 탭 · {pushFrom} ~ {pushTo} · 바뀌는 칸 {preview.changes.length}개. 수식 칸은 건드리지 않아요.</p>
              </div>
              <button className="icon-btn" onClick={() => setPreview(null)} disabled={pushing}><X size={18} /></button>
            </div>
            {preview.changes.length ? (
              <div className="table-scroll" style={{ maxHeight: 380 }}>
                <table className="ops-table" style={{ fontSize: 13 }}>
                  <thead><tr><th>항목</th><th>날짜</th><th>칸</th><th style={{ textAlign: 'right' }}>지금 시트</th><th style={{ textAlign: 'right' }}>바뀔 값</th><th /></tr></thead>
                  <tbody>
                    {preview.changes.map(c => (
                      <tr key={c.range}>
                        <td>{c.label}</td><td>{c.date.slice(5)}</td><td style={{ color: '#94a3b8' }}>{c.range.split('!')[1]}</td>
                        <td style={{ textAlign: 'right', color: '#94a3b8' }}>{c.before === null ? '(빈 칸)' : fmt(c.before)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmt(c.after)}</td>
                        <td>{c.edited ? <span style={{ fontSize: 11, background: '#fef9c3', padding: '1px 6px', borderRadius: 8 }}>수정값</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div style={{ fontSize: 14, color: '#64748b', padding: '12px 0' }}>이 기간에 시트와 다른 칸이 없어요.</div>}
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setPreview(null)} disabled={pushing}>취소</button>
              {preview.changes.length > 0 && <button className="btn primary" onClick={() => void confirmPush()} disabled={pushing}>{pushing ? '쓰는 중…' : `${preview.changes.length}칸 시트에 반영`}</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
