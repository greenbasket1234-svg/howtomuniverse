// ============================================================
// 콘텐츠·인사이트 > 경쟁사 광고 보드 (2026-12-31, 예전 '경쟁사 분석' 자리)
// ------------------------------------------------------------
// 1) 경쟁사 등록 → 2) 공식 광고 라이브러리 바로 열기 → 3) 참고할 광고를 보드에 저장(링크·캡처·게재 시작일)
// → 4) 오래 켜진 광고 표시와 "아직 켜져 있나요" 확인 → 5) AI 패턴 정리 → 6) 콘텐츠제작소로 보내기.
// 경쟁사의 광고비·클릭·매출은 알 수 없어서 '잘되는 광고'라고 단정하지 않고, 오래 켜진 광고를 신호로만 보여줍니다.
// 무료(유료 플랜 없는 광고주 계정): 경쟁사 3곳·광고 20개. AI 정리·제작소 보내기·주간 확인 알림은 유료(PRO).
// ============================================================
import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Image as ImageIcon, Lock, Pencil, Plus, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { PaidPlanModal } from '../features/paidPlan/PaidPlanNotice';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useOwnAdvertiser } from '../hooks/useOwnAdvertiser';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { useLiveCreatives } from '../hooks/useLiveCreatives';
import { loadCreativeAnalysisRows } from '../analytics/creativeAnalysis';
import { analyzeHookCta } from '../intelligence/creative/hookCtaAnalysis';
import { studioLink } from '../data/universeMenu';
import {
  BOARD_FORMATS, BOARD_PLATFORMS, HOOK_SUGGESTIONS, competitorBoardApi, fetchShotUrl, isBoardPlanError, libraryLinks, parseMetaPageId, runningLabel, shrinkImage,
  type BoardCompetitor, type BoardData, type BoardItem, type CompetitorInput, type ItemInput,
} from '../intelligence/external/competitorBoard';

const STORAGE_KEY = 'howtom-competitor-board-advertiser';
const PRO_NOTICE = {
  title: '유료 플랜(PRO)에서 쓸 수 있어요',
  body: '경쟁사·광고 개수 제한 없이 쓰고, AI 패턴 정리와 콘텐츠제작소로 보내기, 매주 "아직 켜져 있나요" 확인 알림을 받을 수 있어요. 구독 상품을 확인하거나 담당 매니저에게 문의해 주세요.',
};
const errText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
const dateText = (v?: string | null) => (v ? new Date(v).toLocaleDateString('ko-KR') : '-');
type StatusFilter = 'all' | 'running' | 'long' | 'recheck' | 'ended';

function Modal({ title, description, children, onClose }: { title: string; description?: string; children: ReactNode; onClose: () => void }) {
  return <div className="intel-modal-back" onClick={onClose}><div className="intel-modal card intel-modal-wide" onClick={e => e.stopPropagation()}><header><div><h3>{title}</h3>{description && <p>{description}</p>}</div><button onClick={onClose} aria-label="닫기"><X size={18} /></button></header>{children}</div></div>;
}

function ShotImage({ shotId, alt }: { shotId: string; alt: string }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true; let made = '';
    fetchShotUrl(shotId).then(u => { made = u; if (alive) setSrc(u); else URL.revokeObjectURL(u); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [shotId]);
  if (failed) return <span>캡처 없음</span>;
  return src ? <img src={src} alt={alt} /> : <span>불러오는 중</span>;
}

export function CompetitorBoardPage() {
  const [params] = useSearchParams();
  const [advertisersRaw] = useAdvertisers();
  const { filterValue } = useAdvertiserFilter();
  const advertisers = useMemo(() => advertisersRaw.filter(a => a.id !== 'default' && matchesAdvertiserFilter(a.name, filterValue)).sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertisersRaw, filterValue]);
  const own = useOwnAdvertiser(advertisersRaw);
  const [advertiserId, setAdvertiserId] = useState(() => params.get('advertiser') || (() => { try { return sessionStorage.getItem(STORAGE_KEY) || ''; } catch { return ''; } })());
  useEffect(() => {
    if (own) { if (advertiserId !== String(own.id)) setAdvertiserId(String(own.id)); return; }
    if (advertisers.length === 1 && advertiserId !== String(advertisers[0].id)) { setAdvertiserId(String(advertisers[0].id)); return; }
    if (advertiserId && advertisersRaw.length && !advertisers.some(a => String(a.id) === advertiserId)) setAdvertiserId('');
  }, [own, advertisers, advertisersRaw.length, advertiserId]);
  useEffect(() => { try { sessionStorage.setItem(STORAGE_KEY, advertiserId); } catch { /* 무시 */ } }, [advertiserId]);
  const fixed = Boolean(own) || advertisers.length === 1;

  const [data, setData] = useState<BoardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce(n => n + 1), []);
  useEffect(() => {
    if (!advertiserId) { setData(null); return; }
    let alive = true;
    setLoading(true);
    competitorBoardApi.load(advertiserId)
      .then(r => { if (alive) { setData(r); setError(''); } })
      .catch(err => { if (alive) { setData(null); setError(errText(err, '보드를 불러오지 못했어요.')); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [advertiserId, nonce]);

  const [paidModal, setPaidModal] = useState(false);
  const [compModal, setCompModal] = useState<BoardCompetitor | 'new' | null>(null);
  const [itemModal, setItemModal] = useState<{ item?: BoardItem; competitorId?: string } | null>(null);
  const [competitorFilter, setCompetitorFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<'recent' | 'long'>('recent');
  const [summarizing, setSummarizing] = useState(false);

  const plan = data?.plan;
  const pro = Boolean(plan?.pro);
  const limits = plan?.limits || null;
  const canAddCompetitor = !limits || (plan!.usage.competitors < limits.competitors);
  const canAddItem = !limits || (plan!.usage.items < limits.items);
  const handleError = (err: unknown, fallback: string) => { if (isBoardPlanError(err)) { setPaidModal(true); return; } setNotice(errText(err, fallback)); };

  const items = useMemo(() => {
    const list = (data?.items || []).filter(it => (!competitorFilter || it.competitorId === competitorFilter) && (!platformFilter || it.platform === platformFilter)
      && (statusFilter === 'all' || (statusFilter === 'running' && it.adStatus === 'active') || (statusFilter === 'long' && it.longRunning)
        || (statusFilter === 'recheck' && it.needsRecheck) || (statusFilter === 'ended' && it.adStatus === 'inactive')));
    return sort === 'long' ? [...list].sort((a, b) => (b.runningDays ?? -1) - (a.runningDays ?? -1)) : list;
  }, [data, competitorFilter, platformFilter, statusFilter, sort]);
  const recheckCount = (data?.items || []).filter(it => it.needsRecheck).length;
  const longCount = (data?.items || []).filter(it => it.longRunning).length;

  // 우리 광고의 후킹·CTA 성과(내부 소재 DB)와 나란히 봅니다.
  const liveCreatives = useLiveCreatives();
  const advName = data?.advertiser.name || '';
  const internal = useMemo(() => analyzeHookCta(loadCreativeAnalysisRows(undefined, liveCreatives).filter(r => !advName || r.creative.brand === advName)), [liveCreatives, advName]);

  async function check(item: BoardItem, running: boolean) {
    try { await competitorBoardApi.checkItem(item.id, running); reload(); } catch (err) { handleError(err, '저장하지 못했어요.'); }
  }
  async function remove(item: BoardItem) {
    if (!confirm('이 광고를 보드에서 지울까요?')) return;
    try { await competitorBoardApi.deleteItem(item.id); reload(); } catch (err) { handleError(err, '지우지 못했어요.'); }
  }
  async function removeCompetitor(c: BoardCompetitor) {
    if (!confirm(`${c.name}을(를) 경쟁사 목록에서 뺄까요? 저장한 광고는 보드에서 빠지고, 레퍼런스 라이브러리에는 남아요.`)) return;
    try { await competitorBoardApi.deleteCompetitor(c.id); reload(); } catch (err) { handleError(err, '지우지 못했어요.'); }
  }
  async function sendToStudio(item: BoardItem) {
    if (!pro) { setPaidModal(true); return; }
    try {
      const r = await competitorBoardApi.studio(item.id);
      window.open(studioLink(r.next), '_blank', 'noopener');
      reload();
    } catch (err) { handleError(err, '콘텐츠제작소로 보내지 못했어요.'); }
  }
  async function summarize() {
    if (!pro) { setPaidModal(true); return; }
    if (!data) return;
    setSummarizing(true); setNotice('');
    try { await competitorBoardApi.summarize(data.advertiser.id); reload(); } catch (err) { handleError(err, 'AI 정리에 실패했어요.'); } finally { setSummarizing(false); }
  }

  return <div className="intel-page">
    <PageHeader title="경쟁사 광고 보드" description="경쟁사 광고를 공식 광고 라이브러리에서 찾아보고, 참고할 광고를 모아 우리 광고 아이디어로 바꿔요."
      action={data ? <div className="intel-actions">
        <button className="btn secondary" onClick={() => (canAddCompetitor ? setCompModal('new') : setPaidModal(true))}><Plus size={15} /> 경쟁사 등록</button>
        <button className="btn primary" disabled={!data.competitors.length} onClick={() => (canAddItem ? setItemModal({}) : setPaidModal(true))}><Plus size={15} /> 광고 저장</button>
      </div> : undefined} />

    <div className="intel-source-note"><AlertTriangle size={16} /><div>
      <b>한국에서만 나가는 광고는 자동으로 가져올 수 없어요</b>
      <span>메타·구글·틱톡 모두 한국 일반 광고는 공식 API를 열어 두지 않았어요. 경쟁사 카드의 바로 열기로 공식 광고 라이브러리를 열어 보고, 참고할 광고를 저장해 주세요. 경쟁사의 광고비·클릭·매출은 알 수 없어서, 오래 켜진 광고는 성과가 아니라 "계속 돈을 쓰고 있다"는 신호로만 봐요.</span>
    </div></div>

    {!fixed && <section className="card intel-filters"><select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
      <option value="">광고주를 골라 주세요</option>
      {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select></section>}
    {!advertiserId && <section className="card intel-panel"><p className="intel-muted">광고주를 고르면 그 광고주의 경쟁사와 저장한 광고가 보여요.</p></section>}
    {error && <div className="intel-source-note" style={{ borderColor: '#f87171' }}><AlertTriangle size={16} /><div><b>불러오지 못했어요</b><span>{error}</span></div></div>}
    {notice && <div className="intel-source-note" style={{ borderColor: '#f59e0b' }}><AlertTriangle size={16} /><div><b>확인해 주세요</b><span>{notice}</span></div><button className="cboard-close" onClick={() => setNotice('')} aria-label="닫기"><X size={14} /></button></div>}
    {loading && !data && <section className="card intel-panel"><p className="intel-muted">불러오는 중...</p></section>}

    {data && <>
      {limits && <section className="card cboard-plan"><Lock size={15} /><span>무료로 쓰는 중이에요. 경쟁사 {plan!.usage.competitors}/{limits.competitors}곳, 광고 {plan!.usage.items}/{limits.items}개를 쓰고 있어요. AI 정리, 제작소로 보내기, 주간 확인 알림은 유료 플랜(PRO)에서 쓸 수 있어요.</span><button className="btn secondary intel-btn-sm" onClick={() => setPaidModal(true)}>자세히</button></section>}

      <section className="card intel-panel">
        <div className="intel-panel-head"><div><h3>경쟁사</h3><p>바로 열기를 누르면 공식 광고 라이브러리가 새 창으로 열려요. 마음에 드는 광고가 있으면 링크를 복사하거나 화면을 캡처해서 저장해 주세요.</p></div></div>
        {data.competitors.length ? <div className="cboard-competitors">{data.competitors.map(c => <article key={c.id} className="cboard-competitor">
          <header>
            <div><b>{c.name}</b><small>{[c.industry, c.websiteUrl, `저장한 광고 ${c.itemCount}개`].filter(Boolean).join(' · ')}</small></div>
            {c.priority === 'high' && <em>핵심</em>}
          </header>
          <div className="cboard-links">{libraryLinks(c).map(l => <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer" title={l.hint}>{l.label} <ExternalLink size={12} /></a>)}</div>
          <footer>
            <button className="btn primary intel-btn-sm" onClick={() => (canAddItem ? setItemModal({ competitorId: c.id }) : setPaidModal(true))}><Plus size={13} /> 이 경쟁사 광고 저장</button>
            <button className="intel-btn-sm btn secondary" onClick={() => setCompModal(c)}><Pencil size={13} /> 수정</button>
            <button className="intel-btn-sm btn secondary" onClick={() => void removeCompetitor(c)} aria-label="삭제"><Trash2 size={13} /></button>
          </footer>
          {!c.metaPageId && <p className="cboard-tip">메타 광고 라이브러리에서 경쟁사 페이지를 찾으면, 그 주소를 수정에서 붙여 넣어 두세요. 다음부터는 그 페이지 광고만 바로 열려요.</p>}
        </article>)}</div>
          : <div className="intel-empty"><p>경쟁사를 먼저 등록해 주세요. 이름만 넣어도 바로 열기 버튼이 생겨요.</p><button className="btn primary" onClick={() => setCompModal('new')}><Plus size={15} /> 경쟁사 등록</button></div>}
      </section>

      {recheckCount > 0 && <section className="card cboard-recheck"><Clock size={16} /><span>{plan!.recheckAfterDays}일 넘게 확인하지 않은 광고가 {recheckCount}개 있어요. 공식 광고 라이브러리에서 아직 켜져 있는지 보고 표시해 주세요.</span><button className="btn secondary intel-btn-sm" onClick={() => setStatusFilter('recheck')}>확인할 광고만 보기</button></section>}

      <section className="card intel-panel">
        <div className="intel-panel-head"><div><h3>저장한 광고 {data.items.length}개</h3><p>{plan!.longRunningDays}일 넘게 켜져 있는 광고는 "오래 켜진 광고"로 표시해요. 지금 {longCount}개예요. 게재 기간은 게재 시작일부터 마지막으로 켜져 있는 걸 확인한 날까지로 세요.</p></div></div>
        <div className="intel-filters cboard-filters">
          <select value={competitorFilter} onChange={e => setCompetitorFilter(e.target.value)}><option value="">경쟁사 전체</option>{data.competitors.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select value={platformFilter} onChange={e => setPlatformFilter(e.target.value)}><option value="">매체 전체</option>{BOARD_PLATFORMS.map(p => <option key={p}>{p}</option>)}</select>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as StatusFilter)}><option value="all">상태 전체</option><option value="running">켜져 있음</option><option value="long">오래 켜진 광고</option><option value="recheck">확인할 때</option><option value="ended">끝남</option></select>
          <select value={sort} onChange={e => setSort(e.target.value as 'recent' | 'long')}><option value="recent">최근 저장 순</option><option value="long">오래 켜진 순</option></select>
        </div>
        {items.length ? <div className="intel-observation-grid">{items.map(it => <article key={it.id} className="cboard-card">
          <div className={`intel-observation-preview ${it.contentType === '영상' ? 'video' : 'image'}`}>
            {it.shotId ? <ShotImage shotId={it.shotId} alt={it.headline || '저장한 광고 캡처'} /> : it.thumbnailUrl ? <img src={it.thumbnailUrl} alt="" /> : <span><ImageIcon size={18} /> {it.contentType || '광고'}</span>}
          </div>
          <div className="intel-observation-body">
            <div className="intel-badges"><span>{it.competitorName}</span><span>{it.platform}</span>{it.contentType && <span>{it.contentType}</span>}{it.longRunning && <span className="cboard-long">오래 켜진 광고</span>}{it.usedInProduction && <span>제작에 씀</span>}</div>
            {it.headline && <b>{it.headline}</b>}
            {it.body && <p>{it.body}</p>}
            <div className="intel-tags">{it.hookTypes.map(h => <span key={h}>{h}</span>)}{it.cta && <span>CTA {it.cta}</span>}</div>
            <small>{runningLabel(it) || '게재 시작일 모름'} · {it.adStatus === 'inactive' ? `끝난 날 ${dateText(it.stoppedAt)}` : `마지막 확인 ${dateText(it.lastSeenAt)}`}{it.needsRecheck ? ' · 확인할 때' : ''}</small>
            {it.note && <small className="cboard-note">메모: {it.note}</small>}
            <div className="intel-card-actions cboard-actions">
              {it.url && <a href={it.url} target="_blank" rel="noopener noreferrer">원본 <ExternalLink size={13} /></a>}
              {it.adStatus === 'active'
                ? <><button onClick={() => void check(it, true)} title="오늘 공식 광고 라이브러리에서 켜져 있는 걸 봤어요"><CheckCircle2 size={13} /> 아직 켜져 있어요</button><button onClick={() => void check(it, false)}>끝났어요</button></>
                : <button onClick={() => void check(it, true)}>다시 켜졌어요</button>}
              <button onClick={() => setItemModal({ item: it })}><Pencil size={13} /> 수정</button>
              <button onClick={() => void sendToStudio(it)} title="구성과 후킹만 참고해서 우리 브랜드 소재를 새로 만들어요">{pro ? <Wand2 size={13} /> : <Lock size={13} />} 제작소로 보내기</button>
              <button className="danger" onClick={() => void remove(it)}><Trash2 size={13} /></button>
            </div>
          </div>
        </article>)}</div> : <div className="intel-empty"><p>{data.items.length ? '조건에 맞는 광고가 없어요.' : '아직 저장한 광고가 없어요. 경쟁사 카드의 바로 열기로 광고를 찾아 저장해 주세요.'}</p></div>}
      </section>

      <div className="intel-grid-2">
        <section className="card intel-panel">
          <div className="intel-panel-head"><div><h3>AI 패턴 정리</h3><p>저장한 광고의 문구·후킹·CTA·게재 기간을 보고 자주 쓰는 방식을 정리해요. 캡처만 있고 문구가 없는 광고는 AI가 읽지 못해요.</p></div>
            <button className="btn primary intel-btn-sm" onClick={() => void summarize()} disabled={summarizing}>{pro ? <Sparkles size={13} /> : <Lock size={13} />} {summarizing ? '정리하는 중...' : data.summary ? '다시 정리하기' : 'AI로 정리하기'}</button></div>
          {data.summary ? <div className="cboard-summary">
            <p>{data.summary.summary}</p>
            {data.summary.patterns.length > 0 && <><h4>자주 보이는 패턴</h4><ul>{data.summary.patterns.map((p, i) => <li key={i}><b>{p.title}</b>{p.count ? ` (${p.count}개)` : ''}: {p.detail}</li>)}</ul></>}
            {data.summary.ideas.length > 0 && <><h4>우리 광고에 써 볼 방향</h4><ul>{data.summary.ideas.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
            {data.summary.cautions.length > 0 && <><h4>주의할 점</h4><ul>{data.summary.cautions.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
            <small>광고 {data.summary.adCount}개 기준 · {dateText(data.summary.createdAt)}{data.summary.createdBy ? ` · ${data.summary.createdBy}` : ''}</small>
          </div> : <p className="intel-muted">{pro ? '문구가 있는 광고를 2개 이상 저장하면 정리할 수 있어요.' : 'AI 정리는 유료 플랜(PRO)에서 쓸 수 있어요.'}</p>}
        </section>
        <section className="card intel-panel">
          <div className="intel-panel-head"><div><h3>우리 광고 후킹·CTA</h3><p>우리 소재 DB의 실제 성과예요. 경쟁사 패턴을 그대로 따라 하기보다 우리에게 맞는 것과 나란히 보세요.</p></div></div>
          <div className="intel-compare">
            <div className="intel-pattern-mini"><h4>우리 고성과 후킹</h4>{internal.hooks.filter(x => x.confidence.level !== 'insufficient').slice(0, 5).map((x, i) => <div key={`${x.label}-${i}`}><b>{x.label}</b><small>{x.count}개 · {x.avgScore?.toFixed(0) || '-'}점</small></div>)}{!internal.hooks.some(x => x.confidence.level !== 'insufficient') && <span>데이터 부족</span>}</div>
            <div className="intel-pattern-mini"><h4>우리 CTA</h4>{internal.ctas.slice(0, 5).map((x, i) => <div key={`${x.label}-${i}`}><b>{x.label}</b><small>{x.count}개</small></div>)}{!internal.ctas.length && <span>데이터 부족</span>}</div>
          </div>
        </section>
      </div>
    </>}

    {paidModal && <PaidPlanModal menuLabel="경쟁사 광고 보드" title={PRO_NOTICE.title} body={PRO_NOTICE.body} onClose={() => setPaidModal(false)} />}
    {compModal && data && <CompetitorModal initial={compModal === 'new' ? undefined : compModal} advertiserId={data.advertiser.id} onClose={() => setCompModal(null)} onSaved={() => { setCompModal(null); reload(); }} onPlan={() => { setCompModal(null); setPaidModal(true); }} />}
    {itemModal && data && <ItemModal competitors={data.competitors} initial={itemModal.item} competitorId={itemModal.competitorId} onClose={() => setItemModal(null)} onSaved={() => { setItemModal(null); reload(); }} onPlan={() => { setItemModal(null); setPaidModal(true); }} />}
  </div>;
}

function CompetitorModal({ initial, advertiserId, onClose, onSaved, onPlan }: { initial?: BoardCompetitor; advertiserId: string; onClose: () => void; onSaved: () => void; onPlan: () => void }) {
  const [form, setForm] = useState<Required<CompetitorInput>>({
    name: initial?.name || '', searchKeyword: initial?.searchKeyword || '', websiteUrl: initial?.websiteUrl || '',
    metaPage: initial?.metaPageId || '', googleAdvertiser: initial?.googleAdvertiserId || '', industry: initial?.industry || '', priority: initial?.priority || 'normal',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof CompetitorInput) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  const metaHint = form.metaPage && !parseMetaPageId(form.metaPage) ? '페이지 ID를 찾지 못했어요. 광고 라이브러리에서 경쟁사 페이지를 연 뒤 주소창 주소를 붙여 넣어 주세요.' : '';
  async function save() {
    if (!form.name.trim()) { setError('경쟁사 이름을 넣어 주세요.'); return; }
    setSaving(true); setError('');
    try {
      if (initial) await competitorBoardApi.updateCompetitor(initial.id, form);
      else await competitorBoardApi.addCompetitor(advertiserId, form);
      onSaved();
    } catch (err) {
      if (isBoardPlanError(err)) { onPlan(); return; }
      setError(errText(err, '저장하지 못했어요.'));
    } finally { setSaving(false); }
  }
  return <Modal title={initial ? '경쟁사 수정' : '경쟁사 등록'} description="이름만 넣어도 돼요. 메타 페이지와 구글 광고주를 넣어 두면 바로 열기가 그 경쟁사 광고만 보여줘요." onClose={onClose}>
    <div className="cboard-form">
      <label>경쟁사 이름 *<input value={form.name} onChange={set('name')} placeholder="예: 행복한 과일가게" autoFocus /></label>
      <label>검색어<input value={form.searchKeyword} onChange={set('searchKeyword')} placeholder="비우면 이름으로 검색해요" /></label>
      <label>웹사이트<input value={form.websiteUrl} onChange={set('websiteUrl')} placeholder="example.co.kr" /></label>
      <label>업종<input value={form.industry} onChange={set('industry')} placeholder="예: 신선식품" /></label>
      <label className="wide">메타 페이지(광고 라이브러리 주소나 페이지 ID)<input value={form.metaPage} onChange={set('metaPage')} placeholder="https://www.facebook.com/ads/library/?...view_all_page_id=123456..." />{metaHint && <small className="cboard-warn">{metaHint}</small>}</label>
      <label className="wide">구글 광고주(광고 투명성 센터 광고주 주소)<input value={form.googleAdvertiser} onChange={set('googleAdvertiser')} placeholder="https://adstransparency.google.com/advertiser/AR..." /></label>
      <label>중요도<select value={form.priority} onChange={set('priority')}><option value="high">핵심</option><option value="normal">보통</option><option value="low">낮음</option></select></label>
    </div>
    {error && <p className="cboard-warn">{error}</p>}
    <div className="intel-modal-actions"><button className="btn secondary" onClick={onClose}>닫기</button><button className="btn primary" onClick={() => void save()} disabled={saving}>{saving ? '저장하는 중...' : '저장'}</button></div>
  </Modal>;
}

function ItemModal({ competitors, initial, competitorId, onClose, onSaved, onPlan }: { competitors: BoardCompetitor[]; initial?: BoardItem; competitorId?: string; onClose: () => void; onSaved: () => void; onPlan: () => void }) {
  const [form, setForm] = useState({
    competitorId: initial?.competitorId || competitorId || competitors[0]?.id || '',
    platform: initial?.platform || '메타', contentType: initial?.contentType || '이미지', url: initial?.url || '',
    headline: initial?.headline || '', body: initial?.body || '', cta: initial?.cta || '', note: initial?.note || '',
    adStartedAt: initial?.adStartedAt || '', stillRunning: true,
  });
  const [hooks, setHooks] = useState<string[]>(initial?.hookTypes || []);
  const [customHook, setCustomHook] = useState('');
  const [shot, setShot] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  const toggleHook = (h: string) => setHooks(list => (list.includes(h) ? list.filter(x => x !== h) : [...list, h].slice(0, 8)));
  async function pickFile(file?: File | null) {
    if (!file) return;
    try { setShot(await shrinkImage(file)); setError(''); } catch (err) { setError(errText(err, '캡처를 읽지 못했어요.')); }
  }
  async function save() {
    if (!form.competitorId) { setError('경쟁사를 골라 주세요.'); return; }
    if (!initial && !form.url.trim() && !shot && !form.headline.trim() && !form.body.trim()) { setError('광고 링크, 캡처, 문구 중 하나는 넣어 주세요.'); return; }
    const extra = customHook.trim() ? [customHook.trim()] : [];
    const payload: ItemInput = {
      platform: form.platform, contentType: form.contentType, url: form.url.trim(), headline: form.headline, body: form.body, cta: form.cta, note: form.note,
      hookTypes: [...new Set([...hooks, ...extra])], adStartedAt: form.adStartedAt, ...(shot ? { shot } : {}),
    };
    setSaving(true); setError('');
    try {
      if (initial) await competitorBoardApi.updateItem(initial.id, payload);
      else await competitorBoardApi.addItem({ ...payload, competitorId: form.competitorId, stillRunning: form.stillRunning });
      onSaved();
    } catch (err) {
      if (isBoardPlanError(err)) { onPlan(); return; }
      setError(errText(err, '저장하지 못했어요.'));
    } finally { setSaving(false); }
  }
  return <Modal title={initial ? '저장한 광고 수정' : '광고 저장'} description="공식 광고 라이브러리에서 본 광고를 저장해요. 문구를 적어 두면 AI 정리에 쓰여요. 게재 시작일은 메타 광고 라이브러리의 '게재 시작'에 나와요." onClose={onClose}>
    <div className="cboard-form" onPaste={e => { const f = Array.from(e.clipboardData.files || [])[0]; if (f) void pickFile(f); }}>
      {!initial && <label>경쟁사 *<select value={form.competitorId} onChange={set('competitorId')}>{competitors.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <label>매체<select value={form.platform} onChange={set('platform')}>{BOARD_PLATFORMS.map(p => <option key={p}>{p}</option>)}</select></label>
      <label>형식<select value={form.contentType} onChange={set('contentType')}>{BOARD_FORMATS.map(p => <option key={p}>{p}</option>)}</select></label>
      <label>게재 시작일<input type="date" value={form.adStartedAt} onChange={set('adStartedAt')} /></label>
      <label className="wide">광고 링크<input value={form.url} onChange={set('url')} placeholder="광고 라이브러리의 광고 상세 주소나 랜딩 주소" /></label>
      <label className="wide">캡처(파일을 고르거나 이 창에 붙여 넣기)
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => void pickFile(e.target.files?.[0])} />
        {shot && <span className="cboard-shot-preview"><img src={shot} alt="캡처 미리보기" /><button type="button" onClick={() => setShot('')}>빼기</button></span>}
        {initial?.shotId && !shot && <small>이미 올린 캡처가 있어요. 새로 고르면 바뀌어요.</small>}
      </label>
      <label className="wide">제목<input value={form.headline} onChange={set('headline')} placeholder="광고 제목이나 첫 줄" /></label>
      <label className="wide">광고 문구<textarea rows={4} value={form.body} onChange={set('body')} placeholder="광고 본문을 그대로 적거나 요약해 주세요" /></label>
      <label>CTA 버튼<input value={form.cta} onChange={set('cta')} placeholder="예: 지금 구매하기" /></label>
      {!initial && <label className="cboard-check"><input type="checkbox" checked={form.stillRunning} onChange={e => setForm(f => ({ ...f, stillRunning: e.target.checked }))} /> 지금도 켜져 있어요</label>}
      <div className="wide"><span className="cboard-label">후킹 방식</span><div className="cboard-chips">{HOOK_SUGGESTIONS.map(h => <button type="button" key={h} className={hooks.includes(h) ? 'on' : ''} onClick={() => toggleHook(h)}>{h}</button>)}{hooks.filter(h => !HOOK_SUGGESTIONS.includes(h)).map(h => <button type="button" key={h} className="on" onClick={() => toggleHook(h)}>{h}</button>)}</div>
        <input value={customHook} onChange={e => setCustomHook(e.target.value)} placeholder="직접 넣기(선택)" /></div>
      <label className="wide">메모<input value={form.note} onChange={set('note')} placeholder="예: 3주째 같은 소재, 가격을 크게 씀" /></label>
    </div>
    {error && <p className="cboard-warn">{error}</p>}
    <div className="intel-modal-actions"><button className="btn secondary" onClick={onClose}>닫기</button><button className="btn primary" onClick={() => void save()} disabled={saving}>{saving ? '저장하는 중...' : '저장'}</button></div>
  </Modal>;
}
