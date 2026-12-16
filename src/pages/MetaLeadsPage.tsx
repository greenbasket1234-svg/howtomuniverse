import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useOwnAdvertiser } from '../hooks/useOwnAdvertiser';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { MetaLeadSheetSyncCard } from '../components/MetaLeadSheetSyncCard';
import { metaLeadsApi, type MetaLeadDownload, type MetaLeadForm, type MetaLeadsResponse, type MetaLeadsStatus } from '../utils/metaLeadsApi';

/**
 * 광고 운영 > DB 데이터 > 메타 잠재고객
 * 광고주를 고르면 그 광고주의 Meta 광고 계정이 홍보하는 페이지의 잠재고객(리드) 양식이 나오고,
 * 양식과 기간을 고르면 응답을 표로 보고 엑셀·CSV로 내려받습니다.
 * 리드는 개인정보라 서버가 요청자의 광고주 범위를 확인하고, 내려받을 때마다 기록을 남깁니다.
 */

const kstDate = (offsetDays = 0) => new Date(Date.now() + 9 * 3600 * 1000 + offsetDays * 86400 * 1000).toISOString().slice(0, 10);
const fmtTime = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const FORM_STATUS: Record<string, string> = { ACTIVE: '사용 중', ARCHIVED: '보관됨', DELETED: '삭제됨', DRAFT: '임시 저장' };
const PERMISSION_LABEL: Record<string, string> = {
  leads_retrieval: 'leads_retrieval (리드 읽기)',
  ads_management: 'ads_management (광고 관리)',
  pages_show_list: 'pages_show_list (페이지 목록)',
  pages_read_engagement: 'pages_read_engagement (페이지 읽기)',
  pages_manage_ads: 'pages_manage_ads (페이지 광고 관리)',
};
const SHOW_ROWS = 300;

function PermissionCard({ status }: { status: MetaLeadsStatus | null }) {
  if (!status || (!status.checked && !status.error && status.configured)) return null;
  if (status.checked && !(status.missing?.length)) return null;
  return (
    <section className="card ops-card" style={{ marginBottom: 16, borderColor: '#fcd34d' }}>
      <strong><ShieldAlert size={15} style={{ verticalAlign: -2 }} /> Meta 리드 권한 확인</strong>
      <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
        {!status.configured ? '서버에 Meta 토큰이 설정돼 있지 않아요.'
          : status.error ? `서버 토큰의 권한을 확인하지 못했어요: ${status.error}`
          : <>서버의 Meta 토큰에 아래 권한이 없어요. 비즈니스 관리자에서 시스템 사용자 토큰을 이 권한까지 넣어 다시 만들고, 시스템 사용자에게 광고주 페이지(리드 접근 포함)를 할당해야 리드를 읽을 수 있어요.
            <ul style={{ margin: '6px 0 0 18px' }}>{(status.missing ?? []).map(p => <li key={p}>{PERMISSION_LABEL[p] ?? p}</li>)}</ul></>}
      </div>
    </section>
  );
}

export function MetaLeadsPage() {
  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => [...advertiserList].sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const own = useOwnAdvertiser(advertisers);
  const [advertiserId, setAdvertiserId] = useState('');
  useEffect(() => { if (own && !advertiserId) setAdvertiserId(String(own.id)); }, [own, advertiserId]);
  // 상단에서 고른 광고주를 따라갑니다(상단 선택이 바뀌면 이 칸도 바뀌고, 탭 안에서 직접 바꿀 수도 있어요).
  // 어떤 광고주를 볼 수 있는지는 서버가 따로 확인합니다.
  const { filterValue } = useAdvertiserFilter();
  const topBarAdvertiser = useMemo(() => (own ? null : advertiserForFilter(advertisers, filterValue)), [own, advertisers, filterValue]);
  useEffect(() => { if (topBarAdvertiser) setAdvertiserId(String(topBarAdvertiser.id)); }, [topBarAdvertiser]);

  const [status, setStatus] = useState<MetaLeadsStatus | null>(null);
  useEffect(() => { metaLeadsApi.status().then(setStatus).catch(() => setStatus(null)); }, []);

  const [forms, setForms] = useState<MetaLeadForm[]>([]);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [noAccount, setNoAccount] = useState(false);
  const [formId, setFormId] = useState('');
  const [from, setFrom] = useState(kstDate(-29));
  const [to, setTo] = useState(kstDate(0));
  const [loadingForms, setLoadingForms] = useState(false);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const [downloading, setDownloading] = useState<'' | 'xlsx' | 'csv'>('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<MetaLeadsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [downloads, setDownloads] = useState<MetaLeadDownload[]>([]);

  const loadDownloads = useCallback((id: string) => {
    if (!id) { setDownloads([]); return; }
    metaLeadsApi.downloads(id).then(setDownloads).catch(() => setDownloads([]));
  }, []);

  const loadForms = useCallback(async (id: string, fresh = false) => {
    setForms([]); setFormErrors([]); setNoAccount(false); setFormId(''); setResult(null); setError('');
    if (!id) return;
    setLoadingForms(true);
    try {
      const res = await metaLeadsApi.forms(id, fresh);
      setForms(res.forms); setFormErrors(res.errors); setNoAccount(res.noAccount);
      if (res.forms.length) setFormId(res.forms[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '리드 양식을 불러오지 못했어요.');
    } finally { setLoadingForms(false); }
  }, []);
  useEffect(() => { void loadForms(advertiserId); loadDownloads(advertiserId); }, [advertiserId, loadForms, loadDownloads]);

  const loadLeads = async () => {
    if (!advertiserId || !formId) return;
    setLoadingLeads(true); setError(''); setResult(null);
    try { setResult(await metaLeadsApi.leads(advertiserId, formId, from, to)); }
    catch (err) { setError(err instanceof Error ? err.message : '응답을 불러오지 못했어요.'); }
    finally { setLoadingLeads(false); }
  };

  const download = async (format: 'xlsx' | 'csv') => {
    if (!advertiserId || !formId) return;
    setDownloading(format); setError('');
    try { await metaLeadsApi.download(advertiserId, formId, from, to, format); loadDownloads(advertiserId); }
    catch (err) { setError(err instanceof Error ? err.message : '내려받지 못했어요.'); }
    finally { setDownloading(''); }
  };

  const filteredRows = useMemo(() => {
    if (!result) return [];
    const needle = search.trim().toLowerCase();
    return needle ? result.rows.filter(r => r.some(c => c.toLowerCase().includes(needle))) : result.rows;
  }, [result, search]);
  const selectedForm = forms.find(f => f.id === formId);

  return (
    <div>
      <PageHeader title="메타 잠재고객" description="광고주의 메타 잠재고객 양식을 골라 응답을 표로 보고 엑셀·CSV로 내려받아요. 연락처 같은 개인정보라 필요한 기간만 받고, 내려받은 파일은 안전하게 보관해 주세요." />
      <PermissionCard status={status} />

      <section className="card ops-card" style={{ marginBottom: 16 }}>
        <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
          <select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)} disabled={Boolean(own)}>
            {!own && <option value="">광고주를 골라 주세요</option>}
            {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={formId} onChange={e => { setFormId(e.target.value); setResult(null); }} disabled={!forms.length}>
            {!forms.length && <option value="">{loadingForms ? '양식 불러오는 중…' : '양식 없음'}</option>}
            {forms.map(f => (
              <option key={f.id} value={f.id}>
                {f.name}{f.pageName ? ` · ${f.pageName}` : ''}{f.status && f.status !== 'ACTIVE' ? ` (${FORM_STATUS[f.status] ?? f.status})` : ''}{f.leadsCount != null ? ` · 누적 ${f.leadsCount.toLocaleString()}건` : ''}
              </option>
            ))}
          </select>
          <input type="date" value={from} max={to} onChange={e => { setFrom(e.target.value); setResult(null); }} aria-label="시작일" />
          <span style={{ color: '#94a3b8' }}>~</span>
          <input type="date" value={to} min={from} onChange={e => { setTo(e.target.value); setResult(null); }} aria-label="종료일" />
          <button className="btn primary" onClick={() => void loadLeads()} disabled={!formId || loadingLeads}>
            <Search size={15} /> {loadingLeads ? '불러오는 중…' : '응답 보기'}
          </button>
          <button className="btn secondary" onClick={() => void download('xlsx')} disabled={!formId || Boolean(downloading)}>
            <FileSpreadsheet size={15} /> {downloading === 'xlsx' ? '만드는 중…' : '엑셀'}
          </button>
          <button className="btn secondary" onClick={() => void download('csv')} disabled={!formId || Boolean(downloading)}>
            <Download size={15} /> {downloading === 'csv' ? '만드는 중…' : 'CSV'}
          </button>
          {advertiserId && <button className="btn secondary" onClick={() => void loadForms(advertiserId, true)} disabled={loadingForms} title="양식 목록 새로고침"><RefreshCw size={15} /></button>}
        </div>
        <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>
          기간은 한국 시간 접수일 기준이에요. 한 번에 최대 10,000건까지 받고, 더 많으면 기간을 나눠 받아 주세요.
          {selectedForm?.questions.length ? ` 질문 ${selectedForm.questions.length}개.` : ''}
        </div>
        {noAccount && advertiserId && <div className="db-settings-message" style={{ marginTop: 8 }}>이 광고주에 연결된 Meta 광고 계정이 없어요. 광고주 관리에서 Meta 계정을 먼저 연결해 주세요.</div>}
        {!loadingForms && advertiserId && !noAccount && !error && !forms.length && !formErrors.length && <div className="db-settings-message" style={{ marginTop: 8 }}>이 광고주의 광고 계정이 홍보하는 페이지에서 잠재고객 양식을 찾지 못했어요.</div>}
        {formErrors.length > 0 && <div className="db-settings-message bad" style={{ marginTop: 8 }}>Meta에서 일부를 읽지 못했어요: {formErrors.slice(0, 3).join(' / ')}</div>}
        {error && <div className="db-settings-message bad" style={{ marginTop: 8 }}>{error}</div>}
      </section>

      <MetaLeadSheetSyncCard advertiserId={advertiserId} form={selectedForm} forms={forms} />

      {result && (
        <section className="card ops-card" style={{ padding: 0, marginBottom: 16 }}>
          <div className="ops-toolbar" style={{ padding: '12px 16px', flexWrap: 'wrap' }}>
            <strong>{result.form.name}</strong>
            <span style={{ fontSize: 13, color: '#64748b' }}>{result.from} ~ {result.to} · {result.count.toLocaleString()}건{result.truncated ? ` (최대 ${result.max.toLocaleString()}건까지만 받았어요)` : ''}</span>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="표 안에서 찾기" style={{ marginLeft: 'auto' }} />
          </div>
          {result.adFieldsMissing && <div className="db-settings-message" style={{ margin: '0 16px 8px' }}>광고 이름 정보는 받을 권한이 없어 비워 뒀어요(ads_management 필요).</div>}
          <div className="table-scroll">
            <table className="ops-table">
              <thead><tr>{result.header.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
              <tbody>
                {filteredRows.slice(0, SHOW_ROWS).map((row, i) => <tr key={row[row.length - 1] || i}>{row.map((c, j) => <td key={j}>{c}</td>)}</tr>)}
                {!filteredRows.length && <tr><td colSpan={result.header.length} style={{ textAlign: 'center', color: '#94a3b8' }}>이 기간에 들어온 응답이 없어요.</td></tr>}
              </tbody>
            </table>
          </div>
          {filteredRows.length > SHOW_ROWS && <div style={{ padding: '8px 16px', fontSize: 12, color: '#94a3b8' }}>화면에는 최근 {SHOW_ROWS}건만 보여요. 전체는 엑셀·CSV로 받아 주세요.</div>}
        </section>
      )}

      {advertiserId && (
        <section className="card ops-card" style={{ padding: 0 }}>
          <div style={{ padding: '12px 16px' }}><strong>내려받기 기록</strong> <span style={{ fontSize: 12, color: '#94a3b8' }}>최근 50건 · 누가 언제 어느 양식을 몇 건 받았는지</span></div>
          <div className="table-scroll">
            <table className="ops-table">
              <thead><tr><th>시각</th><th>받은 사람</th><th>양식</th><th>기간</th><th>건수</th><th>형식</th></tr></thead>
              <tbody>
                {downloads.map(d => <tr key={d.id}><td>{fmtTime(d.createdAt)}</td><td>{d.actor || '-'}</td><td>{d.formName}</td><td>{d.from} ~ {d.to}</td><td>{d.rowCount.toLocaleString()}</td><td>{d.format === 'csv' ? 'CSV' : '엑셀'}</td></tr>)}
                {!downloads.length && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#94a3b8' }}>아직 내려받은 기록이 없어요.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
