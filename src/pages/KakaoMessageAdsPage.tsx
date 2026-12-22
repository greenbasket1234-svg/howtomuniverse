import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { useSortableRows } from '../hooks/useSortableRows';
import { apiFetch } from '../hooks/useApi';
import { metricQuery } from '../hooks/useMetrics';

/** 카카오모먼트 "메시지" 메뉴의 메시지광고 성과. 메시지 하나당 한 줄, 발송일 기준, 성과는 메시지별 누적값입니다. */
type MessageRow = {
  advertiserId: string; advertiserName: string; messageAdId: string; channelName: string; name: string; status: string;
  sendAt: string; sendDate: string; cost: number; msgSend: number; msgSendFail: number; msgOpen: number; msgClick: number;
  purchases?: number; revenue?: number;
};

const STATUS_LABEL: Record<string, string> = { READY: '발송 예정', SENDING: '발송 중', PAUSE: '일시정지', FINISHED: '발송 종료', ADMIN_STOP: '관리자 정지' };
const won = (n: number) => `₩${Math.round(n).toLocaleString()}`;
const pct = (a: number, b: number) => (b ? `${(a / b * 100).toFixed(1)}%` : '-');
const roas = (revenue: number, cost: number) => (cost > 0 ? `${Math.round(revenue / cost * 100).toLocaleString()}%` : '-');

export function KakaoMessageAdsPage() {
  const { range } = useMetricsQuery();
  const { filterValue } = useAdvertiserFilter();
  const [rows, setRows] = useState<MessageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true); setError('');
    apiFetch<{ rows: MessageRow[] }>(`/kakao-messages?${metricQuery(range)}`)
      .then(r => { if (alive) setRows(r.rows || []); })
      .catch(e => { if (alive) { setRows([]); setError(e instanceof Error ? e.message : String(e)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [range.from, range.to]);

  const visible = useMemo(() => rows.filter(r =>
    matchesAdvertiserFilter(r.advertiserName || '', filterValue)
    && (!query || `${r.name} ${r.channelName}`.toLowerCase().includes(query.toLowerCase()))
  ), [rows, filterValue, query]);
  const { sorted, toggleSort, arrow } = useSortableRows(visible, 'sendDate', (r, k) => (r as any)[k]);
  const totals = useMemo(() => visible.reduce((a, r) => ({ cost: a.cost + r.cost, send: a.send + r.msgSend, open: a.open + r.msgOpen, click: a.click + r.msgClick, purchases: a.purchases + (r.purchases || 0), revenue: a.revenue + (r.revenue || 0) }), { cost: 0, send: 0, open: 0, click: 0, purchases: 0, revenue: 0 }), [visible]);

  const th = (key: string, label: string, right = false) => <th className="sortable-th" style={right ? { textAlign: 'right' } : undefined} onClick={() => toggleSort(key as any)}>{label}{arrow(key as any)}</th>;
  const num: React.CSSProperties = { textAlign: 'right', whiteSpace: 'nowrap' };

  return <>
    <PageHeader
      title="카카오 메시지"
      description="카카오모먼트 메시지광고의 발송·열람·클릭·비용·구매입니다. 구매·구매금액은 카카오 픽셀 7일 기준이에요. 발송일이 선택 기간에 든 메시지를 보여주고, 숫자는 메시지별 누적값이에요. 매일 자동 수집 때 최근 14일 메시지를 다시 읽어 늦게 들어온 열람·클릭을 반영합니다."
      action={<a className="btn secondary" href="https://moment.kakao.com/" target="_blank" rel="noreferrer">카카오모먼트 <ExternalLink size={14} /></a>}
    />
    <MetricsDateBar />
    {error && <div className="card" style={{ color: '#b91c1c', borderColor: '#fecaca' }}>{error}</div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 12 }}>
      <div className="card"><div className="muted">발송수</div><b style={{ fontSize: 22 }}>{totals.send.toLocaleString()}</b></div>
      <div className="card"><div className="muted">열람수</div><b style={{ fontSize: 22 }}>{totals.open.toLocaleString()}</b> <span style={{ color: '#2563eb' }}>{pct(totals.open, totals.send)}</span></div>
      <div className="card"><div className="muted">클릭수</div><b style={{ fontSize: 22 }}>{totals.click.toLocaleString()}</b> <span style={{ color: '#2563eb' }}>{pct(totals.click, totals.open)}</span></div>
      <div className="card"><div className="muted">비용 (VAT 제외)</div><b style={{ fontSize: 22 }}>{won(totals.cost)}</b></div>
      <div className="card"><div className="muted">구매금액 (7일)</div><b style={{ fontSize: 22 }}>{won(totals.revenue)}</b> <span style={{ color: '#2563eb' }}>ROAS {roas(totals.revenue, totals.cost)}</span><div className="muted" style={{ fontSize: 12 }}>구매 {totals.purchases.toLocaleString()}건</div></div>
    </div>
    <section className="card media-report-card" style={{ borderTop: '3px solid #f5c400' }}>
      <div className="media-report-toolbar">
        <div><b>메시지 {visible.length}개</b><span className="muted"> · 열람률은 열람 ÷ 발송, 클릭률은 클릭 ÷ 열람(카카오 대시보드와 같은 기준)</span></div>
        <div className="media-report-actions"><div className="inline-search"><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="메시지·채널 검색" /></div></div>
      </div>
      <div className="table-scroll fixed-scroll-box"><table className="media-report-table"><thead><tr>
        {th('sendDate', '발송일')}{th('advertiserName', '광고주')}{th('channelName', '채널')}{th('name', '메시지')}{th('status', '상태')}
        {th('msgSend', '발송수', true)}{th('msgOpen', '열람수', true)}{th('msgClick', '클릭수', true)}{th('cost', '비용', true)}{th('purchases', '구매', true)}{th('revenue', '구매금액', true)}
      </tr></thead><tbody>
        {sorted.map(r => <tr key={`${r.advertiserId}-${r.messageAdId}`}>
          <td style={{ whiteSpace: 'nowrap' }}>{r.sendAt || r.sendDate}</td>
          <td>{r.advertiserName}</td>
          <td>{r.channelName || '-'}</td>
          <td><b>{r.name}</b></td>
          <td style={{ whiteSpace: 'nowrap' }}>{STATUS_LABEL[r.status] || r.status || '-'}</td>
          <td style={num}>{r.msgSend.toLocaleString()}{r.msgSendFail > 0 && <div className="muted" style={{ fontSize: 11 }}>실패 {r.msgSendFail.toLocaleString()}</div>}</td>
          <td style={num}>{r.msgOpen.toLocaleString()} <span className="muted">{pct(r.msgOpen, r.msgSend)}</span></td>
          <td style={num}>{r.msgClick.toLocaleString()} <span className="muted">{pct(r.msgClick, r.msgOpen)}</span></td>
          <td style={num}>{won(r.cost)}</td>
          <td style={num}>{(r.purchases || 0).toLocaleString()}</td>
          <td style={num}>{won(r.revenue || 0)} <span className="muted">{roas(r.revenue || 0, r.cost)}</span></td>
        </tr>)}
        {!loading && sorted.length === 0 && <tr><td colSpan={11} className="muted" style={{ textAlign: 'center', padding: 24 }}>이 기간에 발송한 메시지가 없습니다. 카카오모먼트 광고계정이 연결된 광고주는 매일 자동 수집 때(또는 광고계정 연동 화면의 동기화) 메시지도 함께 가져와요.</td></tr>}
        {loading && <tr><td colSpan={11} className="muted" style={{ textAlign: 'center', padding: 24 }}>불러오는 중...</td></tr>}
      </tbody></table></div>
    </section>
  </>;
}
