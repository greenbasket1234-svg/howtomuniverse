import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, CalendarClock, FileSpreadsheet, FileText, RefreshCw, Store } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { MediaLogo } from '../components/MediaLogo';
import { ControlPanel, ControlStatus } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';

// 데이터 자동 수집: 서버가 실제로 돌리는 수집 일정과, 선택한 광고주의 최근 수집 결과·시트/GA4 연결을 보여 줍니다.
// (예전 화면은 브라우저에만 저장되는 '수집 설정'과 Apps Script 안내였는데, 실제 수집과 연결돼 있지 않아 걷어냈습니다.)
type StatusRow = { advertiserId: string; advertiserName: string; channel: string; lastSyncedAt: string | null; rowCount: number; error: string | null; syncing?: boolean };
type AutoSync = {
  enabled: boolean; hoursKst: number[]; lastRunAt: string | null;
  lastResult: { total: number; success: number; failed: number } | null;
  today?: { minutes: number[]; firstHour: number; lastHour: number; lastRunAt: string | null };
};
type AdvertiserLinks = {
  advertiserId: string; advertiserName: string;
  leadSheets: { count: number; lastRunAt: string | null; errors: number };
  reportSheet: { title: string; lastPushedAt: string | null; error: string | null } | null;
  ga4: { propertyId: string; lastSyncedAt: string | null; error: string | null } | null;
};
type Overview = { serviceAccount: boolean; advertisers: AdvertiserLinks[] | null };

const CHANNELS: Record<string, { title: string; logo?: string }> = {
  meta: { title: 'Meta 광고', logo: 'Meta' },
  naver: { title: '네이버 검색광고', logo: '네이버' },
  google: { title: '구글 광고', logo: '구글' },
  kakao: { title: '카카오모먼트', logo: '카카오' },
  cafe24: { title: '카페24' },
  naver_store: { title: '네이버 스마트스토어' },
};

function kstShort(v?: string | null) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}
function Row({ icon, title, sub, status, to }: { icon: ReactNode; title: string; sub: string; status: ReactNode; to?: string }) {
  const body = <>{icon}<div><b>{title}</b><span>{sub}</span></div>{status}</>;
  return to ? <Link className="ctrl-work-integration-row" to={to}>{body}</Link> : <div className="ctrl-work-integration-row">{body}</div>;
}

export function DataAutoCollectionPage() {
  const { filterValue } = useAdvertiserFilter();
  const [rows, setRows] = useState<StatusRow[] | null>(null);
  const [autoSync, setAutoSync] = useState<AutoSync | null | undefined>(undefined);
  const [overview, setOverview] = useState<Overview | null | undefined>(undefined);
  useEffect(() => {
    apiFetch<{ rows: StatusRow[] }>('/integrations/status').then(r => setRows(r.rows || [])).catch(() => setRows([]));
    apiFetch<AutoSync>('/integrations/auto-sync-status').then(setAutoSync).catch(() => setAutoSync(null));
    apiFetch<Overview>('/integrations/overview').then(setOverview).catch(() => setOverview(null));
  }, []);

  const visibleRows = useMemo(() => (rows || []).filter(r => matchesAdvertiserFilter(r.advertiserName, filterValue)), [rows, filterValue]);
  const visibleLinks = useMemo(() => (overview?.advertisers || []).filter(a => matchesAdvertiserFilter(a.advertiserName, filterValue)), [overview, filterValue]);
  const singleAdvertiser = new Set(visibleRows.map(r => r.advertiserId)).size === 1 && Boolean(filterValue);
  const scopeLabel = filterValue ? `${filterValue} 기준` : '전체 광고주';

  // ── 수집 일정
  const full = autoSync?.lastResult;
  const fullStatus = autoSync === undefined ? <ControlStatus>확인 중</ControlStatus>
    : !autoSync?.lastRunAt ? <ControlStatus>기록 없음</ControlStatus>
    : full?.failed ? <ControlStatus tone="warning">{full.total}건 중 {full.failed}건 실패</ControlStatus>
    : <ControlStatus tone="success">{full ? `${full.total}건 모두 성공` : '완료'}</ControlStatus>;
  const hours = autoSync?.hoursKst?.length ? autoSync.hoursKst.join('시·') + '시' : '9시·18시';
  const today = autoSync?.today;
  const todayWhen = today ? `${today.firstHour}시~${today.lastHour}시, 매시 ${today.minutes.join('분·')}분` : '8시~23시, 매시 20분·50분';
  const todayStatus = autoSync === undefined ? <ControlStatus>확인 중</ControlStatus>
    : today?.lastRunAt ? <ControlStatus tone="success">마지막 {kstShort(today.lastRunAt)}</ControlStatus>
    : <ControlStatus>다음 회차 대기</ControlStatus>;
  const leadTotal = (overview?.advertisers || []).reduce((n, a) => n + a.leadSheets.count, 0);
  const leadErrors = (overview?.advertisers || []).reduce((n, a) => n + a.leadSheets.errors, 0);
  const leadStatus = overview === undefined ? <ControlStatus>확인 중</ControlStatus>
    : !overview?.advertisers ? <ControlStatus>확인 못 함</ControlStatus>
    : !leadTotal ? <ControlStatus>연결 없음</ControlStatus>
    : leadErrors ? <ControlStatus tone="warning">{leadTotal}개 중 {leadErrors}개 오류</ControlStatus>
    : <ControlStatus tone="success">양식 {leadTotal}개</ControlStatus>;

  // ── 매체별 최근 수집
  const mediaStatus = (r: StatusRow) => r.syncing ? <ControlStatus tone="info">수집 중</ControlStatus>
    : r.error ? <ControlStatus tone="danger">실패</ControlStatus>
    : r.lastSyncedAt ? <ControlStatus tone="success">성공</ControlStatus>
    : <ControlStatus>대기</ControlStatus>;
  const mediaSub = (r: StatusRow) => {
    const who = singleAdvertiser ? '' : `${r.advertiserName} · `;
    if (r.error) return `${who}${r.error}`;
    if (!r.lastSyncedAt) return `${who}아직 수집 기록이 없어요`;
    return `${who}마지막 수집 ${kstShort(r.lastSyncedAt)} · ${r.rowCount.toLocaleString()}행`;
  };

  // ── 구글 시트·GA4 (보이는 광고주 기준)
  const linksLoading = overview === undefined;
  const one = singleAdvertiser || visibleLinks.length === 1 ? visibleLinks[0] : undefined;
  const leadRow = () => {
    const withLead = visibleLinks.filter(a => a.leadSheets.count > 0);
    if (linksLoading) return { sub: '새 리드를 매시 10분·40분에 광고주 시트로 보내요', status: <ControlStatus>확인 중</ControlStatus> };
    if (!withLead.length) return { sub: '새 리드를 매시 10분·40분에 광고주 시트로 보내요', status: <ControlStatus>연결 없음</ControlStatus> };
    const count = withLead.reduce((n, a) => n + a.leadSheets.count, 0);
    const errors = withLead.reduce((n, a) => n + a.leadSheets.errors, 0);
    const last = withLead.map(a => a.leadSheets.lastRunAt).filter(Boolean).sort().pop();
    const sub = `양식 ${count}개${one ? '' : ` · 광고주 ${withLead.length}곳`}${last ? ` · 마지막 보내기 ${kstShort(last)}` : ' · 아직 보낸 적 없어요'}`;
    return { sub, status: errors ? <ControlStatus tone="warning">{errors}개 오류</ControlStatus> : <ControlStatus tone="success">연결됨</ControlStatus> };
  };
  const reportRow = () => {
    const withSheet = visibleLinks.filter(a => a.reportSheet);
    if (linksLoading) return { sub: '보고서 센터에서 미리 보고 시트에 채워요', status: <ControlStatus>확인 중</ControlStatus> };
    if (!withSheet.length) return { sub: '보고서 센터에서 미리 보고 시트에 채워요', status: <ControlStatus>연결 없음</ControlStatus> };
    const errors = withSheet.filter(a => a.reportSheet?.error).length;
    const sub = one?.reportSheet
      ? `${one.reportSheet.title || '보고 시트'} · ${one.reportSheet.lastPushedAt ? `마지막 입력 ${kstShort(one.reportSheet.lastPushedAt)}` : '아직 입력한 적 없어요'}`
      : `광고주 ${withSheet.length}곳 · 자동이 아니라 보고서 센터에서 직접 보내요`;
    return { sub, status: errors ? <ControlStatus tone="warning">{errors}곳 오류</ControlStatus> : <ControlStatus tone="success">연결됨</ControlStatus> };
  };
  const ga4Row = () => {
    const withGa4 = visibleLinks.filter(a => a.ga4);
    if (linksLoading) return { sub: '구매 매출을 읽어 보고와 자사몰 ROAS에 써요 (취소·환불 미반영)', status: <ControlStatus>확인 중</ControlStatus> };
    if (!withGa4.length) return { sub: '구매 매출을 읽어 보고와 자사몰 ROAS에 써요 (취소·환불 미반영)', status: <ControlStatus>연결 없음</ControlStatus> };
    const errors = withGa4.filter(a => a.ga4?.error).length;
    const sub = one?.ga4
      ? `속성 ${one.ga4.propertyId} · ${one.ga4.lastSyncedAt ? `마지막 읽기 ${kstShort(one.ga4.lastSyncedAt)}` : '아직 읽은 적 없어요'}`
      : `광고주 ${withGa4.length}곳 · 구매 매출 (취소·환불 미반영)`;
    return { sub, status: errors ? <ControlStatus tone="warning">{errors}곳 오류</ControlStatus> : <ControlStatus tone="success">연결됨</ControlStatus> };
  };
  const lead = leadRow(); const report = reportRow(); const ga4 = ga4Row();

  return <div className="data-auto-collection-page">
    <PageHeader
      title="데이터 자동 수집"
      description="광고 성과와 시트 데이터를 언제 자동으로 가져오는지, 최근에 잘 받아왔는지 봐요."
      action={<Link className="btn secondary" to="/ad-accounts/data-sync"><RefreshCw size={14} /> 수집 현황·재수집</Link>}
    />
    <div className="ctrl-grid-2 ctrl-integration-grid">
      <ControlPanel title="자동 수집 일정" description="서버가 정해진 시각에 알아서 가져와요. 따로 켜거나 설정할 필요는 없어요.">
        <div className="ctrl-work-integration-list">
          <Row icon={<CalendarClock size={18} />} title={`전체 수집 · 매일 ${hours}`} sub={`최근 3일치 계정·캠페인·소재·키워드를 모든 매체에서 다시 받아요${autoSync?.lastRunAt ? ` · 마지막 ${kstShort(autoSync.lastRunAt)}` : ''}`} status={fullStatus} />
          <Row icon={<RefreshCw size={18} />} title="오늘 숫자 새로고침" sub={`${todayWhen} · Meta·네이버·구글의 오늘 계정·캠페인 성과만 받아요`} status={todayStatus} />
          <Row icon={<FileSpreadsheet size={18} />} title="메타 잠재고객 → 시트" sub="매시 10분·40분 · 새 리드를 광고주 시트에 붙여요" status={leadStatus} to="/db-management/meta-leads" />
        </div>
        <p className="ctrl-muted">네이버 GFA·당근·TikTok은 아직 자동 수집이 없어서 보고 시트에 직접 입력해요.</p>
      </ControlPanel>
      <ControlPanel title="매체별 최근 수집" description={`${scopeLabel} · 실패한 매체는 수집 현황에서 다시 받을 수 있어요.`}>
        <div className="ctrl-work-integration-list">
          {rows == null && <Row icon={<RefreshCw size={18} />} title="불러오는 중" sub="매체별 수집 기록을 확인하고 있어요" status={<ControlStatus>확인 중</ControlStatus>} />}
          {rows != null && !visibleRows.length && <Row icon={<Store size={18} />} title="연결된 매체가 없어요" sub={filterValue ? `${filterValue}에 연결된 광고계정이 없어요` : '광고계정을 연결하면 여기에 수집 결과가 보여요'} status={<ControlStatus>연결 없음</ControlStatus>} to="/ad-accounts/connections" />}
          {visibleRows.map(r => {
            const ch = CHANNELS[r.channel] || { title: r.channel };
            const icon = ch.logo ? <MediaLogo name={ch.logo} size={28} style={{ borderRadius: 8, flexShrink: 0 }} /> : <Store size={18} />;
            return <Row key={`${r.advertiserId}-${r.channel}`} icon={icon} title={ch.title} sub={mediaSub(r)} status={mediaStatus(r)} to="/ad-accounts/data-sync" />;
          })}
        </div>
      </ControlPanel>
      <div style={{ gridColumn: '1 / -1' }}><ControlPanel title="구글 시트·GA4" description={`${scopeLabel} · 회사 구글 서비스 계정으로 시트에 쓰고 GA4 매출을 읽어요.`}>
        {overview && !overview.serviceAccount && <p className="ctrl-muted" style={{ marginTop: 0, color: '#b45309' }}>서버에 구글 서비스 계정이 아직 설정되지 않아 시트·GA4 연결을 쓸 수 없어요.</p>}
        <div className="ctrl-work-integration-list">
          <Row icon={<FileSpreadsheet size={18} />} title="메타 잠재고객 → 시트" sub={lead.sub} status={lead.status} to="/db-management/meta-leads" />
          <Row icon={<FileText size={18} />} title="시트 데일리 보고" sub={report.sub} status={report.status} to="/sheet-report" />
          <Row icon={<BarChart3 size={18} />} title="GA4 자사몰 매출" sub={ga4.sub} status={ga4.status} to="/sheet-report" />
        </div>
      </ControlPanel></div>
    </div>
  </div>;
}
