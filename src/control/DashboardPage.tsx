import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { canOpenDashboard } from '../utils/staffAccess';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { dashboardApi, type DashCard, type DashboardData, type RangeKind } from './dashboardApi';

const RANGES: Array<[RangeKind, string]> = [['today', '오늘'], ['week', '이번 주'], ['month', '이번 달'], ['last_month', '지난달']];
const STATE_TEXT: Record<string, string> = { not_connected: '연동 전', stale: '마지막 값', error: '오류', partial: '일부' };
const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const fmt = (v: number) => Math.round(v).toLocaleString('ko-KR');
const isExternal = (link: string) => link.startsWith('/go/');

/** 회사 전체 > 통합 대시보드 */
export function DashboardPage() {
  const [range, setRange] = useState<RangeKind>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (refresh = false) => {
    if (range === 'custom' && (!from || !to)) return;
    setBusy(true); setError('');
    try { setData(await dashboardApi.get(range, from, to, refresh)); } catch (e) { setError(errorText(e, '대시보드를 불러오지 못했어요.')); } finally { setBusy(false); }
  }, [range, from, to]);
  useEffect(() => { void load(); }, [load]);

  const notConnected = data ? countNotConnected(data) : 0;
  return <div className="ctrl-page ad-ledger settlement company-dashboard" data-no-action-modal>
    <PageHeader title="통합 대시보드" description="모든 사업을 한 화면에서 봐요. 칸마다 출처와 기준 시각이 있고, 아직 연결하지 않은 원본은 숫자 대신 '연동 전'으로 보여요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="settle-months">
      {RANGES.map(([k, label]) => <button key={k} type="button" className={`ctrl-chip${range === k ? ' active' : ''}`} onClick={() => setRange(k)}>{label}</button>)}
      <span className="settle-open" style={{ marginLeft: 0 }}>
        <input type="date" value={from} onChange={e => { setFrom(e.target.value); setRange('custom'); }} aria-label="시작 날짜"/>
        <span>~</span>
        <input type="date" value={to} onChange={e => { setTo(e.target.value); setRange('custom'); }} aria-label="끝 날짜"/>
      </span>
      {data && <span className="ctrl-muted" style={{ marginLeft: 'auto' }}>
        {data.range.label} {data.range.from} ~ {data.range.to} · {new Date(data.generatedAt).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' })} 기준{notConnected ? ` · 연동 전 ${notConnected}칸` : ''}
      </span>}
      {data?.canSeeMoney && <button type="button" className="btn secondary mini" disabled={busy} onClick={() => void load(true)}><RefreshCw size={13}/> 지금 다시 계산</button>}
    </div>
    {!data && !error && <ControlEmpty>불러오는 중...</ControlEmpty>}
    {data && <>
      {data.sections.money && <ControlPanel title="매출·비용·이익" description="하우투엠과 안나앤컴퍼니는 따로 계산하고, 두 법인을 더한 합계는 만들지 않아요. 정산 담당이 확정한 원장만 들어가요.">
        <div className="dash-entity-row" style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          {data.sections.money.map(en => <div key={en.entity}><h4 style={{ margin: '0 0 8px' }}>{en.name}</h4><CardGrid cards={en.cards}/></div>)}
        </div>
      </ControlPanel>}
      <ControlPanel title="고객" description="사업마다 따로 센 숫자예요. 같은 사람이 여러 사업에 있으면 각각 세요(중복 제거 전).">
        <CardGrid cards={data.sections.customers}/>
      </ControlPanel>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        {data.sections.units.map(u => <ControlPanel key={u.unit} title={u.name} actions={<UnitLink link={u.link}>상세 화면</UnitLink>}>
          <CardGrid cards={u.cards}/>
        </ControlPanel>)}
      </div>
      <PeoplePanel data={data}/>
      <ControlPanel title="원본 상태" description="어디서 숫자를 읽었는지, 마지막으로 언제 읽었는지 보여요.">
        {data.sources.length ? <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr><th>원본</th><th>상태</th><th>내용</th><th>읽은 시각</th></tr></thead>
          <tbody>{data.sources.map(s => <tr key={s.key}><td>{s.name}</td><td>{s.state === 'error' ? <ControlStatus tone="danger">오류</ControlStatus> : s.state === 'not_connected' ? <ControlStatus tone="neutral">연동 전</ControlStatus> : <ControlStatus tone="success">연결됨</ControlStatus>}</td>
            <td>{s.error || s.note}</td><td>{new Date(s.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</td></tr>)}</tbody></table></div>
          : <ControlEmpty>아직 연결한 원본이 없어요. 모든 칸이 '연동 전'이에요.</ControlEmpty>}
      </ControlPanel>
    </>}
  </div>;
}

function countNotConnected(d: DashboardData) {
  const all = [...(d.sections.money || []).flatMap(e => e.cards), ...d.sections.customers, ...d.sections.units.flatMap(u => u.cards)];
  return all.filter(c => c.state === 'not_connected').length;
}

function UnitLink({ link, children }: { link: string; children: ReactNode }) {
  return isExternal(link) ? <a className="btn secondary mini" href={link} target="_blank" rel="noopener noreferrer">{children} ↗</a> : <Link className="btn secondary mini" to={link}>{children}</Link>;
}

function CardGrid({ cards }: { cards: DashCard[] }) {
  return <div className="settle-kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
    {cards.map(c => <DashCardView key={c.key} c={c}/>)}
  </div>;
}

function DashCardView({ c }: { c: DashCard }) {
  const muted = c.state !== 'ok' && c.state !== 'partial';
  const body = <>
    <span>{c.label}</span>
    {c.value === null ? <b className="ctrl-muted">{STATE_TEXT[c.state] || '-'}</b> : <b style={muted ? { color: '#94a3b8' } : undefined}>{fmt(c.value)}{c.unitLabel ? ` ${c.unitLabel}` : ''}</b>}
    {c.secondary && c.value !== null && <small className="ctrl-muted" style={{ display: 'block' }}>{c.secondary.label} {fmt(c.secondary.value)}{c.unitLabel ? ` ${c.unitLabel}` : ''}</small>}
    {c.compare !== null && c.value !== null && <small className="ctrl-muted">앞 기간 {fmt(c.compare)}{c.unitLabel ? ` ${c.unitLabel}` : ''}</small>}
    {(c.note || c.source) && <small className="ctrl-muted" style={{ display: 'block' }}>{[c.source, c.note].filter(Boolean).join(' · ')}</small>}
  </>;
  if (!c.link) return <div title={c.note}>{body}</div>;
  return isExternal(c.link) ? <a href={c.link} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', color: 'inherit' }}><div>{body}</div></a>
    : <Link to={c.link} style={{ textDecoration: 'none', color: 'inherit' }}><div>{body}</div></Link>;
}

function PeoplePanel({ data }: { data: DashboardData }) {
  const p = data.sections.people;
  const cols = p.columns || [];
  return <ControlPanel title="직원별 업무·실적" description={data.canSeeMoney ? '사람마다 이 기간에 처리한 업무 수예요. 영업 실적은 대표님과 정산 담당에게만 보여요.' : '내가 이 기간에 처리한 업무 수예요.'}>
    {p.state === 'not_connected' || !p.rows.length ? <ControlEmpty>{p.note || '아직 연결하지 않았어요.'}</ControlEmpty> :
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table"><thead><tr><th>이름</th>{cols.map(c => <th key={c.key}>{c.label}</th>)}{p.salesVisible && <th>영업 실적(정산)</th>}</tr></thead>
        <tbody>{p.rows.map(r => <tr key={r.key}><td>{r.name}{r.ambiguous ? <div className="ctrl-muted">같은 이름이 있어 확인 필요</div> : null}</td>{cols.map(c => <td key={c.key}>{fmt(r.counts[c.key] || 0)}</td>)}
          {p.salesVisible && <td>{r.sales === null || r.sales === undefined ? '-' : `${fmt(r.sales)}원`}</td>}</tr>)}</tbody></table></div>}
  </ControlPanel>;
}

/** 통합 대시보드 문지기: 대표·정산 담당·'통합 대시보드' 권한 직원. 서버도 같은 기준으로 막아요. */
export function DashboardGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (canOpenDashboard(user)) return <>{children}</>;
  return <div className="ctrl-page"><PageHeader title="통합 대시보드" description=""/><ControlEmpty>통합 대시보드는 대표님, 정산 담당, '통합 대시보드' 역할을 받은 직원만 볼 수 있어요. 필요하면 대표님께 팀원 관리에서 역할을 받아 주세요.</ControlEmpty></div>;
}
