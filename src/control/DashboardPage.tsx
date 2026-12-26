import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { canOpenDashboard } from '../utils/staffAccess';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { dashboardApi, type DashCard, type DashboardData, type RangeKind, type SnapshotRun } from './dashboardApi';

const RANGES: Array<[RangeKind, string]> = [['today', '오늘'], ['week', '이번 주'], ['month', '이번 달'], ['last_month', '지난달']];
const STATE_TEXT: Record<string, string> = { not_connected: '연동 전', stale: '마지막 값', error: '오류', partial: '일부' };
const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const fmt = (v: number) => Math.round(v).toLocaleString('ko-KR');
const isExternal = (link: string) => link.startsWith('/go/');

/** 회사 업무 > 통합 대시보드 */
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
      {data.sections.money && <ControlPanel title="매출·비용·이익" description="하우투엠과 안나앤컴퍼니는 따로 계산하고, 두 법인을 더한 합계는 만들지 않아요. 통합 원장 기준이고, 정산 담당이 확정하기 전 초안이 섞이면 '일부'로 표시해요.">
        <div className="dash-entity-row">
          {data.sections.money.map(en => <MoneyEntity key={en.entity} name={en.name} cards={en.cards} trend={data.trend}/>)}
        </div>
      </ControlPanel>}
      <ControlPanel title="고객" description="사업마다 따로 센 숫자예요. 같은 사람이 여러 사업에 있으면 각각 세요(중복 제거 전).">
        <CardGrid cards={data.sections.customers} trend={data.trend}/>
      </ControlPanel>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        {data.sections.units.map(u => <ControlPanel key={u.unit} title={u.name} actions={<UnitLink link={u.link}>상세 화면</UnitLink>}>
          <CardGrid cards={u.cards} trend={data.trend}/>
        </ControlPanel>)}
      </div>
      <PeoplePanel data={data}/>
      {data.canSeeMoney && <SnapshotPanel last={data.lastSnapshot || null} onDone={() => load(true)}/>}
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

type Trend = DashboardData['trend'];
export function CardGrid({ cards, trend, hide }: { cards: DashCard[]; trend?: Trend; hide?: ReadonlySet<string> }) {
  return <div className="dash-kpis">
    {cards.map(c => <DashCardView key={c.key} c={c} series={trend?.series[c.key]} days={trend?.days} hide={hide}/>)}
  </div>;
}

/** 칸 아래 출처·메모를 ' · '로 나눈 조각들 */
const noteParts = (c: DashCard) => [c.source, ...(c.note ? c.note.split(' · ') : [])].map(t => (t || '').trim()).filter(Boolean);

/**
 * 모든 칸에 똑같이 붙는 출처·메모 조각(예: '통합 원장', '2026-12 원장 기준(달 전체)', '확정 전 초안 포함(...)').
 * 칸마다 되풀이하지 않고 묶음 위에 한 번만 보여 주려고 씁니다. 화면 표시만 바꾸고 숫자·메모 내용은 그대로예요.
 */
export function sharedNoteParts(cards: DashCard[]): string[] {
  const withNotes = cards.filter(c => c.value !== null);
  if (withNotes.length < 2) return [];
  const [first, ...rest] = withNotes.map(noteParts);
  return first.filter(part => rest.every(parts => parts.includes(part)));
}

/** 매출·비용·이익의 법인 하나(하우투엠 / 안나앤컴퍼니) */
export function MoneyEntity({ name, cards, trend }: { name: string; cards: DashCard[]; trend?: Trend }) {
  const shared = sharedNoteParts(cards);
  return <section className="dash-entity">
    <h4>{name}</h4>
    {shared.length > 0 && <p className="dash-entity-note">{shared.join(' · ')}</p>}
    <CardGrid cards={cards} trend={trend} hide={new Set(shared)}/>
  </section>;
}

/** 최근 14일 하루 기록(매일 04:30). 기록이 이틀 이상 있을 때만 그려요. */
function Spark({ series, days }: { series: Array<number | null>; days: string[] }) {
  const pts = series.map((v, i) => (v === null ? null : [i, v] as [number, number])).filter((p): p is [number, number] => p !== null);
  if (pts.length < 2) return null;
  const max = Math.max(...pts.map(p => p[1])); const min = Math.min(...pts.map(p => p[1]));
  const w = 112; const h = 22; const x = (i: number) => (i / Math.max(series.length - 1, 1)) * w; const y = (v: number) => (max === min ? h / 2 : h - ((v - min) / (max - min)) * h);
  const label = `최근 ${days.length}일 하루 기록: ${pts.map(p => `${days[p[0]].slice(5)} ${fmt(p[1])}`).join(', ')}`;
  return <svg width={w} height={h + 2} viewBox={`0 -1 ${w} ${h + 2}`} role="img" aria-label={label} style={{ display: 'block', marginTop: 4 }}>
    <title>{label}</title>
    <polyline fill="none" stroke="currentColor" strokeOpacity={0.55} strokeWidth={1.5} points={pts.map(p => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ')}/>
  </svg>;
}

function DashCardView({ c, series, days, hide }: { c: DashCard; series?: Array<number | null>; days?: string[]; hide?: ReadonlySet<string> }) {
  const muted = c.state !== 'ok' && c.state !== 'partial';
  const unit = c.unitLabel ? ` ${c.unitLabel}` : '';
  const note = noteParts(c).filter(part => !hide?.has(part)).join(' · ');
  const body = <div className="dash-card" title={c.note}>
    <span className="dash-card-label">{c.label}</span>
    {c.value === null
      ? <b className="dash-card-value is-empty">{STATE_TEXT[c.state] || '-'}</b>
      : <b className={`dash-card-value${muted ? ' is-muted' : c.value < 0 ? ' is-negative' : ''}`}>{fmt(c.value)}<small>{unit}</small></b>}
    {c.secondary && c.value !== null && <span className="dash-card-sub">{c.secondary.label} {fmt(c.secondary.value)}{unit}</span>}
    {c.compare !== null && c.value !== null && <span className="dash-card-sub">앞 기간 {fmt(c.compare)}{unit}</span>}
    {note && <span className="dash-card-note">{note}</span>}
    {series && days && <Spark series={series} days={days}/>}
  </div>;
  if (!c.link) return body;
  return isExternal(c.link) ? <a className="dash-card-link" href={c.link} target="_blank" rel="noopener noreferrer">{body}</a>
    : <Link className="dash-card-link" to={c.link}>{body}</Link>;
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

/** 매일 기록(04:30 자동)의 결과와 수동 다시 기록. 대표·정산 담당만 보여요. */
function SnapshotPanel({ last, onDone }: { last: SnapshotRun | null; onDone: () => Promise<void> }) {
  const yesterday = new Date(Date.now() + 9 * 3600 * 1000 - 86400000).toISOString().slice(0, 10);
  const [date, setDate] = useState(yesterday);
  const [runs, setRuns] = useState<SnapshotRun[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const loadRuns = () => dashboardApi.runs().then(r => setRuns(r.items)).catch(e => setError(errorText(e, '실행 기록을 불러오지 못했어요.')));
  const run = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await dashboardApi.snapshot(date);
      if (r.ok) setNotice(`${date} 기록을 다시 계산했어요(하루 ${r.result?.day ?? 0}칸, 이달 ${r.result?.month ?? 0}칸).`); else setError(`일부 원본을 읽지 못했어요: ${r.error || ''}`);
      await onDone(); await loadRuns();
    } catch (e) { setError(errorText(e, '다시 계산하지 못했어요.')); } finally { setBusy(false); }
  };
  const when = (s: string) => new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
  return <ControlPanel title="매일 기록" description="매일 새벽 4시 30분에 전날 하루와 이번 달 누적 값을 남겨 칸 아래 작은 그래프(최근 14일)에 써요. 같은 날짜를 다시 계산해도 기록은 하나예요.">
    {last ? <p>{last.ok === false ? <ControlStatus tone="danger">실패</ControlStatus> : last.ok ? <ControlStatus tone="success">완료</ControlStatus> : <ControlStatus tone="info">진행 중</ControlStatus>}{' '}
      마지막 기록: {last.date} ({last.trigger === 'auto' ? '자동' : `수동 · ${last.actor}`}, {when(last.startedAt)}){last.error ? <span className="ctrl-form-error" style={{ display: 'block' }}>{last.error}</span> : null}</p>
      : <p className="ctrl-muted">아직 기록이 없어요. 내일 새벽 4시 30분에 처음 남겨요.</p>}
    {notice && <div className="ctrl-notice">{notice}</div>}
    {error && <div className="ctrl-form-error">{error}</div>}
    <div className="settle-open" style={{ marginLeft: 0 }}>
      <input type="date" value={date} max={yesterday} onChange={e => e.target.value && setDate(e.target.value)} aria-label="다시 계산할 날짜"/>
      <button type="button" className="btn secondary" disabled={busy} onClick={() => void run()}><RefreshCw size={14}/> 이 날짜 다시 계산</button>
      <button type="button" className="btn secondary mini" onClick={() => void loadRuns()}>실행 기록 보기</button>
    </div>
    {runs && <div className="ctrl-table-wrap" data-no-universal-filter style={{ marginTop: 12 }}><table className="ctrl-table"><thead><tr><th>시각</th><th>날짜</th><th>방식</th><th>결과</th></tr></thead>
      <tbody>{runs.length ? runs.map(r => <tr key={r.id}><td>{when(r.startedAt)}</td><td>{r.date}</td><td>{r.trigger === 'auto' ? '자동' : `수동 · ${r.actor}`}</td>
        <td>{r.error ? <span className="ctrl-form-error">{r.error}</span> : !r.finishedAt ? '진행 중' : `하루 ${r.counts.day}칸 · 이달 ${r.counts.month}칸`}</td></tr>) : <tr><td colSpan={4}>아직 실행 기록이 없어요.</td></tr>}</tbody></table></div>}
  </ControlPanel>;
}

/** 통합 대시보드 문지기: 대표·정산 담당·'통합 대시보드' 권한 직원. 서버도 같은 기준으로 막아요. */
export function DashboardGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (canOpenDashboard(user)) return <>{children}</>;
  return <div className="ctrl-page"><PageHeader title="통합 대시보드" description=""/><ControlEmpty>통합 대시보드는 대표님, 정산 담당, '통합 대시보드' 역할을 받은 직원만 볼 수 있어요. 필요하면 대표님께 팀원 관리에서 역할을 받아 주세요.</ControlEmpty></div>;
}
