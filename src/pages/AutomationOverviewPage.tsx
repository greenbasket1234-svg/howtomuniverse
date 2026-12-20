import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, CalendarClock, Database, FileText, RefreshCw, XCircle } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { apiFetch } from '../hooks/useApi';
import { automationApi, ruleScheduleSummary, nextRunAt, type AutomationRule, type AutomationRun, type BlogPublication } from '../automation/automationApi';
import { contentStudioPath } from '../data/universeMenu';
import { CampaignRunRetry } from '../automation/CampaignRunRetry';
import { AdvertiserScopeBadge, useAutomationAdvertiserScope } from '../automation/advertiserScope';
import { latestRunByRule, ruleState } from '../automation/ruleState';

function dayKey(value: string | Date) {
  const d = value instanceof Date ? value : new Date(value); if (Number.isNaN(+d)) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const typeLabel: Record<string, string> = { report: '보고서 자동 생성', 'ad-copy': '광고 문구 자동 생성', notification: '알림 자동화', workflow: '작업 흐름', campaign: '캠페인·소재 ON/OFF' };
const statusLabel: Record<string, string> = { success: '성공', failed: '실패', running: '실행 중' };
const routeFor: Record<string, string> = { report: '/automation/report-generation', 'ad-copy': '/automation/ad-copy', notification: '/automation/notifications', workflow: '/automation/workflows', campaign: '/automation/scheduled-jobs' };
/** 스튜디오 블로그 제작 화면에서 해당 글을 바로 엽니다(?project=글ID). */
function studioBlogUrl(id: string) { return contentStudioPath(`/production/blog?project=${encodeURIComponent(id)}`); }
function fmtTime(d: Date) { return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function fmtDateTime(d: Date) { return `${d.getMonth() + 1}/${d.getDate()} ${fmtTime(d)}`; }

export function AutomationOverviewPage() {
  const [allRules, setRules] = useState<AutomationRule[]>([]);
  const [allRuns, setRuns] = useState<AutomationRun[]>([]);
  const [allBlogs, setBlogs] = useState<BlogPublication[]>([]);
  // 상단 광고주 선택을 따릅니다(골랐으면 그 광고주 규칙·실행 기록·블로그만, 2026-12-20).
  const scope = useAutomationAdvertiserScope();
  const rules = useMemo(() => allRules.filter(scope.rule), [allRules, scope]);
  const runs = useMemo(() => allRuns.filter(scope.run), [allRuns, scope]);
  const lastRuns = useMemo(() => latestRunByRule(allRuns), [allRuns]);
  const blogs = useMemo(() => allBlogs.filter(b => scope.matches(b.advertiserId, b.advertiserName)), [allBlogs, scope]);
  const [autoSync, setAutoSync] = useState<{ enabled: boolean; hoursKst: number[]; lastRunAt: string | null; lastResult: any } | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = async () => {
    setLoading(true);
    try {
      const [r, ru, sync, bl] = await Promise.all([
        automationApi.rules.list().catch(() => []),
        automationApi.runs.list().catch(() => []),
        apiFetch<{ enabled: boolean; hoursKst: number[]; lastRunAt: string | null; lastResult: any }>('/integrations/auto-sync-status').catch(() => null),
        automationApi.blogPublications.list(30).catch(() => [] as BlogPublication[]),
      ]);
      setRules(r); setRuns(ru); setAutoSync(sync); setBlogs(bl);
    } finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, []);

  const today = dayKey(new Date());
  const todayRuns = runs.filter(r => dayKey(r.started_at) === today);
  const active = rules.filter(r => r.enabled);
  // 실행이 끝난 1회 예약은 '일시중지'가 아니라 '실행 완료'라서 빼고 셉니다.
  const paused = rules.filter(r => ruleState(r, lastRuns.get(r.id)).key === 'paused');
  const failures = todayRuns.filter(r => r.status === 'failed');
  const successes = todayRuns.filter(r => r.status === 'success');
  const withNext = useMemo(() => active.map(r => ({ rule: r, at: nextRunAt(r) })).filter(x => x.at).sort((a, b) => +a.at! - +b.at!), [active]);
  const next = withNext[0];
  const health = todayRuns.length ? Math.round((successes.length / Math.max(1, todayRuns.length)) * 100) : null;

  const campaignRules = rules.filter(r => r.type === 'campaign');
  const notificationRules = rules.filter(r => r.type === 'notification');
  const reportRules = rules.filter(r => r.type === 'report');
  const adCopyRules = rules.filter(r => r.type === 'ad-copy');

  const upcomingToday = withNext.filter(x => dayKey(x.at!) === today).map(x => ({ kind: 'planned' as const, at: x.at!, rule: x.rule }));
  const runItems = todayRuns.map(r => ({ kind: 'run' as const, at: new Date(r.started_at), run: r }));
  const todayBlogs = blogs.filter(b => dayKey(b.publishedAt) === today);
  const blogItems = todayBlogs.map(b => ({ kind: 'blog' as const, at: new Date(b.publishedAt), blog: b }));
  const timeline = [...runItems, ...upcomingToday, ...blogItems].sort((a, b) => +a.at - +b.at).slice(0, 20);
  const issues = failures.map(r => ({ run: r, title: r.rule_name || r.rule_type, detail: r.error || '실행 실패 기록을 확인해 주세요.', link: '/automation/execution-logs' })).slice(0, 5);

  return <div className="automation-engine-page">
    <PageHeader title="자동화 현황" description="서버에 저장된 자동화 규칙의 활성 상태, 오늘 실행 기록, 다음 실행과 확인 필요 항목을 한 화면에서 봅니다." action={<button className="btn secondary" onClick={reload} disabled={loading}><RefreshCw size={15} /> 새로고침</button>} />
    <div className="automation-scope-row"><AdvertiserScopeBadge scope={scope} /></div>
    <div className="automation-pre-revenue-note"><b>서버 스케줄러 연동됨</b><span>여기 표시되는 실행 기록·다음 실행은 실제 서버에서 벌어진(또는 벌어질) 일입니다. 보고서·작업흐름은 아직 자동 실행 준비 중입니다.</span></div>
    <div className="auto-kpi-grid">
      <div className="auto-kpi-card"><span>활성 자동화</span><strong>{active.length}개</strong><small>전체 {rules.length}개 중</small></div>
      <div className="auto-kpi-card"><span>오늘 실행 기록</span><strong>{todayRuns.length}회</strong><small>서버에 실제 저장된 실행 기록</small></div>
      <div className="auto-kpi-card"><span>성공</span><strong className="text-success">{successes.length}회</strong><small>{todayRuns.length ? '오늘 기록 기준' : '기록 없음'}</small></div>
      <div className="auto-kpi-card"><span>실패</span><strong className={failures.length ? 'text-danger' : ''}>{failures.length}회</strong><small>확인 필요</small></div>
      <div className="auto-kpi-card"><span>다음 실행</span><strong>{next ? fmtDateTime(next.at!) : '없음'}</strong><small>{next?.rule.name || '예약 없음'}</small></div>
      <div className="auto-kpi-card"><span>일시중지</span><strong>{paused.length}개</strong><small>사용자 설정 기준</small></div>
    </div>

    <section className="auto-status-grid">
      <div className="auto-status-card"><div><Database size={18} /><b>데이터 자동 수집</b></div><strong>{autoSync?.enabled ? `매일 ${autoSync.hoursKst.join(', ')}시` : '미설정'}</strong><small>{autoSync?.lastRunAt ? `최근 실행: ${fmtDateTime(new Date(autoSync.lastRunAt))}` : '아직 실행 이력 없음'}</small></div>
      <Link to="/automation/scheduled-jobs" className="auto-status-card"><div><CalendarClock size={18} /><b>캠페인·소재 ON/OFF</b></div><strong>{campaignRules.length ? `${campaignRules.filter(r => r.enabled).length}개 예약` : '예약 없음'}</strong><small>캠페인·광고세트·소재·키워드</small></Link>
      <Link to="/automation/report-generation" className="auto-status-card"><div><Activity size={18} /><b>보고서 자동 생성</b></div><strong>{reportRules.length ? `${reportRules.filter(r => r.enabled).length}개 설정` : '설정 없음'}</strong><small>월간 보고서·다음달 제안서 초안</small></Link>
      <Link to="/automation/ad-copy" className="auto-status-card"><div><Activity size={18} /><b>광고 문구 자동 생성</b></div><strong>{adCopyRules.length ? `${adCopyRules.filter(r => r.enabled).length}개 설정` : '설정 없음'}</strong><small>실제 AI 생성 연동됨</small></Link>
      <a href={contentStudioPath('/production/blog')} target="_blank" rel="noopener noreferrer" className="auto-status-card"><div><FileText size={18} /><b>블로그 발행</b></div><strong>{todayBlogs.length ? `오늘 ${todayBlogs.length}건` : '오늘 발행 없음'}</strong><small>최근 30일 {blogs.length}건 · 콘텐츠 제작소</small></a>
      <Link to="/automation/notifications" className="auto-status-card"><div><AlertTriangle size={18} /><b>알림 자동화</b></div><strong>{notificationRules.length ? `${notificationRules.length}개 규칙` : '설정 없음'}</strong><small>예산 소진 감시(우선 지원)</small></Link>
    </section>

    <div className="auto-two-column">
      <section className="card auto-panel"><div className="auto-panel-head"><div><h3>오늘의 실행 타임라인</h3><p>실행 기록, 오늘 예정된 예약, 오늘 발행된 블로그를 시간 순서로 표시합니다.</p></div></div>
        {timeline.length === 0 ? <div className="auto-empty">오늘 실행 기록 또는 예정된 예약이 없습니다.</div> : <div className="auto-timeline">{timeline.map((item, i) => item.kind === 'blog'
          ? <a className="auto-timeline-row" style={{ color: 'inherit', textDecoration: 'none' }} title="콘텐츠 제작소에서 이 블로그 열기" key={`b-${item.blog.id}-${i}`} href={studioBlogUrl(item.blog.id)} target="_blank" rel="noopener noreferrer"><time>{fmtTime(item.at)}</time><span className="auto-dot success" /><div><b>블로그 작성 · {item.blog.title}</b><small>발행 완료{item.blog.advertiserName ? ` · ${item.blog.advertiserName}` : ''}</small></div></a>
          : item.kind === 'run'
          ? <div className="auto-timeline-row" key={`r-${item.run.id}-${i}`}><time>{fmtTime(item.at)}</time><span className={`auto-dot ${item.run.status}`} /><div><b>{item.run.rule_name || item.run.rule_type}</b><small>{statusLabel[item.run.status] || item.run.status}</small></div></div>
          : <div className="auto-timeline-row" key={`p-${item.rule.id}-${i}`}><time>{fmtTime(item.at)}</time><span className="auto-dot queued" /><div><b>{item.rule.name}</b><small>예정 · {typeLabel[item.rule.type] || item.rule.type}</small></div></div>
        )}</div>}
      </section>
      <section className="card auto-panel"><div className="auto-panel-head"><div><h3>자동화 건강도</h3><p>오늘 실행 기록의 성공률을 기준으로 계산합니다.</p></div>{health == null ? <span className="auto-health pending">평가 보류</span> : <span className={`auto-health ${health >= 90 ? 'good' : health >= 70 ? 'warning' : 'danger'}`}>{health} / 100</span>}</div>
        <div className="auto-health-lines"><div><span>정상 실행률</span><b>{todayRuns.length ? `${Math.round(successes.length / Math.max(1, todayRuns.length) * 100)}%` : '기록 없음'}</b></div><div><span>실패 실행</span><b>{failures.length}건</b></div><div><span>예약된 자동화</span><b>{active.length}개</b></div></div>
      </section>
    </div>

    {issues.length > 0 && <section className="card auto-panel auto-issue-panel"><div className="auto-panel-head"><div><h3>자동화 확인 필요 {issues.length}건</h3><p>오늘 실패한 실행 기록입니다.</p></div></div>{issues.map((issue, i) => <div className="auto-issue-row" key={`${issue.title}-${i}`}><XCircle size={17} /><div><b>{issue.title}</b><small>{issue.detail}</small><CampaignRunRetry run={issue.run} rules={rules} runs={runs} onDone={() => void reload()} /></div><Link to={issue.link}>확인</Link></div>)}</section>}

    <section className="card auto-panel"><div className="auto-panel-head"><div><h3>자동화 전체</h3><p>자동화 현황에서는 설정을 중복 편집하지 않고 각 관리 화면으로 이동합니다.</p></div><span>{rules.length + blogs.length}개</span></div>
      <div className="table-scroll"><table className="data-table auto-table"><thead><tr><th>자동화</th><th>유형</th><th>광고주</th><th>주기</th><th>다음 실행</th><th>예약 상태</th><th></th></tr></thead><tbody>
        {rules.length === 0 && blogs.length === 0 ? <tr><td colSpan={7} className="auto-table-empty">등록된 자동화가 없습니다.</td></tr> : null}
        {blogs.map(b => <tr key={`blog-${b.id}`}><td><b>{b.title}</b></td><td>블로그 발행</td><td>{b.advertiserName || '전체'}</td><td>콘텐츠 제작소{b.platform ? ` · ${b.platform}` : ''}</td><td>{fmtDateTime(new Date(b.publishedAt))} 발행</td><td><span className="auto-state active">발행</span></td><td><a href={studioBlogUrl(b.id)} target="_blank" rel="noopener noreferrer">관리</a></td></tr>)}
        {rules.map(r => { const n = nextRunAt(r); return (
          <tr key={r.id}><td><b>{r.name}</b></td><td>{typeLabel[r.type] || r.type}</td><td>{r.config?.advertiserName || '전체'}</td><td>{ruleScheduleSummary(r)}</td><td>{n ? fmtDateTime(n) : '-'}</td><td>{(() => { const st = ruleState(r, lastRuns.get(r.id)); return <span className={`auto-state ${st.key}`}>{st.key === 'paused' ? '일시중지' : st.label}{st.at ? ` · ${fmtDateTime(st.at)}` : ''}</span>; })()}</td><td><Link to={routeFor[r.type]}>관리</Link></td></tr>
        ); })}
      </tbody></table></div>
    </section>
  </div>;
}
