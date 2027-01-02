import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, FileText, Link2, Pencil, Plus, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { AdPlanView } from '../components/adPlans/AdPlanView';
import { useAuth } from '../context/AuthContext';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { adPlansApi, planTime, type AdPlan, type AdPlanInput, type AdPlanMeta } from '../utils/adPlansApi';

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** 보고서 > 운영 기획안: 직원은 쓰고 공개하고, 광고주 계정은 공개한 기획안을 보기만 합니다. */
export function AdPlansPage() {
  const { user } = useAuth();
  return user?.isAdvertiserAccount ? <AdvertiserAdPlans advertiserId={user.advertiserIds?.[0] ?? ''}/> : <StaffAdPlans/>;
}

/** 목록과 고른 기획안을 함께 읽습니다. 광고주를 바꾸면 늦게 온 예전 응답은 버립니다. */
function usePlans(advertiserId: string) {
  const [plans, setPlans] = useState<AdPlanMeta[] | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [plan, setPlan] = useState<AdPlan | null>(null);
  const [error, setError] = useState('');
  const [rev, setRev] = useState(0);
  const [aiAvailable, setAiAvailable] = useState(false);
  useEffect(() => { setPlans(null); setSelectedId(''); setPlan(null); setError(''); }, [advertiserId]);
  useEffect(() => {
    if (!advertiserId) return;
    let alive = true;
    adPlansApi.list(advertiserId).then(({ plans: list, aiAvailable: ai }) => {
      if (!alive) return;
      setPlans(list); setAiAvailable(Boolean(ai));
      setSelectedId(current => (list.some(p => p.id === current) ? current : list[0]?.id ?? ''));
    }).catch(err => { if (alive) setError(errorText(err, '기획안을 불러오지 못했어요.')); });
    return () => { alive = false; };
  }, [advertiserId, rev]);
  useEffect(() => {
    if (!selectedId) { setPlan(null); return; }
    let alive = true;
    adPlansApi.get(selectedId).then(p => { if (alive) setPlan(p); }).catch(err => { if (alive) { setPlan(null); setError(errorText(err, '기획안을 불러오지 못했어요.')); } });
    return () => { alive = false; };
  }, [selectedId, rev]);
  const reload = useCallback((id?: string) => { setError(''); if (id !== undefined) setSelectedId(id); setRev(n => n + 1); }, []);
  // AI가 만드는 동안에는 5초마다 다시 읽어, 다 되면 바로 보이게 합니다.
  const running = Boolean(plans?.some(p => p.aiStatus === 'running'));
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setRev(n => n + 1); }, 5000);
    return () => window.clearInterval(timer);
  }, [running]);
  // 목록에서 다른 기획안을 고른 직후, 예전 본문이 잠깐 보이지 않게 합니다.
  return { plans, selectedId, setSelectedId, plan: plan?.id === selectedId ? plan : null, error, setError, reload, running, aiAvailable };
}

function AdvertiserAdPlans({ advertiserId }: { advertiserId: string }) {
  const { plans, selectedId, setSelectedId, plan, error, reload } = usePlans(advertiserId);
  return (
    <div>
      <PageHeader title="운영 기획안" description="담당자가 공유한 광고 운영 계획이에요."/>
      {error && <div className="card adp-error" role="alert">{error} <button className="btn secondary sm" onClick={() => reload()}>다시 불러오기</button></div>}
      {!plans && !error && advertiserId && <p className="adp-empty">불러오는 중…</p>}
      {(!advertiserId || (plans && !plans.length)) && <div className="card adp-blank"><FileText size={26}/><b>아직 공유된 기획안이 없어요</b><span>담당자가 기획안을 공개하면 여기에서 바로 볼 수 있어요.</span></div>}
      {plans && plans.length > 1 && (
        <select className="adp-select" aria-label="기획안 고르기" value={selectedId} onChange={e => setSelectedId(e.target.value)}>
          {plans.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      )}
      {plan && (
        <article className="card adp-card">
          <header className="adp-head"><div><h2>{plan.title}</h2>{plan.publishedAt && <p>{planTime(plan.publishedAt)} 공유</p>}</div></header>
          <AdPlanView content={plan.content}/>
        </article>
      )}
    </div>
  );
}

const EMPTY: AdPlanInput = { title: '', content: '', internalNote: '' };

function StaffAdPlans() {
  const { user } = useAuth();
  const keys = user?.permissionKeys ?? [];
  const canPublish = Boolean(user?.isOwner || keys.includes('reports.generate'));
  const canEdit = canPublish || keys.includes('reports.proposal');

  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => [...advertiserList].sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const { filterValue } = useAdvertiserFilter();
  const topBar = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  const [advertiserId, setAdvertiserId] = useState('');

  const { plans, selectedId, setSelectedId, plan, error, setError, reload, running, aiAvailable } = usePlans(advertiserId);
  const [notice, setNotice] = useState('');
  // AI가 끝나면 '쓰기 시작했어요' 안내를 지웁니다.
  const wasRunning = useRef(false);
  useEffect(() => { if (wasRunning.current && !running) setNotice(''); wasRunning.current = running; }, [running]);
  const [busy, setBusy] = useState(false);
  /** 편집 중인 내용. planId가 없으면 새 기획안 */
  const [draft, setDraft] = useState<{ planId: string | null; revision: number; input: AdPlanInput; original: AdPlanInput } | null>(null);
  /** AI에게 보낼 요청. planId가 없으면 새 기획안, 있으면 그 기획안을 고쳐 달라는 요청 */
  const [ask, setAsk] = useState<{ planId: string | null; revision: number; text: string } | null>(null);
  const dirty = Boolean(ask?.text.trim()) || Boolean(draft && JSON.stringify(draft.input) !== JSON.stringify(draft.original));
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirtyRef.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  // 상단 광고주를 바꾸면 따라가되, 저장하지 않은 글이 있으면 지우지 않고 그대로 둡니다.
  useEffect(() => { if (topBar && !dirtyRef.current) { setDraft(null); setAsk(null); setNotice(''); setAdvertiserId(String(topBar.id)); } }, [topBar]);

  const leave = () => !dirty || window.confirm('저장하지 않은 내용이 있어요. 버리고 이동할까요?');
  const go = (fn: () => void) => { if (leave()) { setDraft(null); setAsk(null); setNotice(''); setError(''); fn(); } };
  const run = async (fn: () => Promise<string>, fallback: string) => {
    setBusy(true); setError(''); setNotice('');
    try { setNotice(await fn()); } catch (err) { setError(errorText(err, fallback)); } finally { setBusy(false); }
  };

  const startNew = () => go(() => setDraft({ planId: null, revision: 0, input: EMPTY, original: EMPTY }));
  const startEdit = (p: AdPlan) => {
    const input = { title: p.title, content: p.content, internalNote: p.internalNote ?? '' };
    setNotice(''); setDraft({ planId: p.id, revision: p.revision ?? 0, input, original: input });
  };
  const change = (patch: Partial<AdPlanInput>) => setDraft(d => (d ? { ...d, input: { ...d.input, ...patch } } : d));
  const save = () => draft && run(async () => {
    const saved = draft.planId ? await adPlansApi.save(draft.planId, draft.revision, draft.input) : await adPlansApi.create(advertiserId, draft.input);
    setDraft(null); reload(saved.id);
    return saved.publishedAt ? '저장했어요. 광고주에게는 아직 예전 내용이 보여요. 바꾸려면 다시 공개해 주세요.' : '저장했어요. 아직 광고주에게는 보이지 않아요.';
  }, '저장하지 못했어요.');
  const startAsk = () => go(() => setAsk({ planId: null, revision: 0, text: '' }));
  const send = () => ask && run(async () => {
    const p = ask.planId ? await adPlansApi.requestChange(ask.planId, ask.revision, ask.text) : await adPlansApi.request(advertiserId, ask.text);
    setAsk(null); reload(p.id);
    return 'AI가 성과를 읽고 쓰기 시작했어요. 몇 분 걸릴 수 있고, 다른 화면에 다녀와도 괜찮아요.';
  }, '요청하지 못했어요.');
  const restore = (p: AdPlan) => {
    if (!window.confirm('AI가 고치기 전 내용으로 되돌릴까요?')) return;
    void run(async () => { await adPlansApi.restore(p.id, p.revision ?? 0); reload(p.id); return '이전 내용으로 되돌렸어요.'; }, '되돌리지 못했어요.');
  };
  const publish = (p: AdPlan) => {
    if (!window.confirm(`${p.advertiserName} 광고주 화면에 '${p.title}'을(를) 공개할까요? 내부 메모는 보이지 않아요. 숫자와 내용을 확인했는지 한 번 더 봐 주세요.`)) return;
    void run(async () => { await adPlansApi.publish(p.id, p.revision ?? 0); reload(p.id); return `${p.advertiserName} 광고주 화면에 공개했어요.`; }, '공개하지 못했어요.');
  };
  const shareUrl = (path: string) => `${window.location.origin}${path}`;
  const copyLink = async (path: string) => {
    try { await navigator.clipboard.writeText(shareUrl(path)); setNotice('링크를 복사했어요. 카톡에 붙여넣으면 제목이 함께 보여요.'); }
    catch { setNotice('자동으로 복사하지 못했어요. 아래 주소를 길게 눌러 복사해 주세요.'); }
  };
  const share = (p: AdPlan) => {
    if (!window.confirm('로그인 없이 볼 수 있는 링크를 만들까요? 링크를 받은 사람은 누구나 공개한 내용을 볼 수 있어요.')) return;
    void run(async () => {
      const made = await adPlansApi.share(p.id); reload(p.id);
      if (!made.sharePath) return '링크를 만들었어요.';
      // 일부 휴대폰은 서버를 다녀온 뒤 자동 복사를 막습니다. 그때는 아래 '링크 복사'를 누르게 안내합니다.
      try { await navigator.clipboard.writeText(shareUrl(made.sharePath)); return '링크를 만들고 복사했어요. 카톡에 붙여넣으면 제목이 함께 보여요.'; }
      catch { return "링크를 만들었어요. '링크 복사'를 눌러 주세요."; }
    }, '링크를 만들지 못했어요.');
  };
  const unshare = (p: AdPlan) => {
    if (!window.confirm('이 링크를 끌까요? 이미 보낸 링크도 열리지 않아요.')) return;
    void run(async () => { await adPlansApi.unshare(p.id); reload(p.id); return '링크를 껐어요.'; }, '링크를 끄지 못했어요.');
  };
  const unpublish = (p: AdPlan) => {
    if (!window.confirm('공개를 취소할까요? 광고주 화면에서 사라지고, 보낸 공유 링크도 더는 열리지 않아요.')) return;
    void run(async () => { await adPlansApi.unpublish(p.id); reload(p.id); return '공개를 취소했어요.'; }, '공개를 취소하지 못했어요.');
  };
  const remove = (p: AdPlan) => {
    if (!window.confirm(`'${p.title}' 기획안을 지울까요? 되돌릴 수 없어요.${p.publishedAt ? ' 광고주 화면에서도 사라져요.' : ''}`)) return;
    void run(async () => { await adPlansApi.remove(p.id); reload(''); return '기획안을 지웠어요.'; }, '지우지 못했어요.');
  };

  const stateText = (p: AdPlanMeta) => [
    p.publishedAt ? (p.hasUnpublishedChanges ? '공개 중 · 수정본 있음' : '공개 중') : p.aiStatus === 'running' || p.aiStatus === 'failed' ? '' : '작성 중',
    p.aiStatus === 'running' ? 'AI가 만드는 중' : p.aiStatus === 'failed' ? 'AI 요청 실패' : '',
  ].filter(Boolean).join(' · ');
  return (
    <div>
      <PageHeader title="운영 기획안" description="광고주별 운영 계획을 쓰고, 공개하면 그 광고주 화면에 보기 전용으로 나타나요."
        action={canEdit && advertiserId ? <div className="adp-tools"><button className={`btn ${aiAvailable ? 'secondary' : 'primary'}`} onClick={startNew} disabled={busy}><Plus size={15}/> 직접 쓰기</button>{aiAvailable && <button className="btn primary" onClick={startAsk} disabled={busy}><Sparkles size={15}/> AI에게 요청</button>}</div> : undefined}/>
      <div className="adp-bar">
        <select className="adp-select" aria-label="광고주" value={advertiserId} disabled={busy} onChange={e => { const next = e.target.value; go(() => setAdvertiserId(next)); }}>
          <option value="">광고주를 골라 주세요</option>
          {advertisers.map(a => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
        </select>
      </div>
      {error && <div className="card adp-error" role="alert">{error} {!draft && <button className="btn secondary sm" onClick={() => reload()}>다시 불러오기</button>}</div>}
      {notice && <div className="adp-notice" role="status">{notice}</div>}

      {ask && (
        <section className="card adp-card">
          <label className="adp-field"><span>{ask.planId ? '어떻게 고칠까요?' : '어떤 기획안이 필요한가요?'}</span>
            <textarea className="adp-ask" autoFocus maxLength={4000} value={ask.text} onChange={e => setAsk(a => (a ? { ...a, text: e.target.value } : a))}
              placeholder={ask.planId ? '예: 3월 한 달 매출 3억 기준으로 바꾸고, 제품당 메타 광고비를 단계적으로 늘려 줘' : '예: 지난달 성과를 기준으로 1월 계획을 짜 줘. 목표는 자사몰 매출 1억, 추가할 제품은 떡갈비와 만두야.'}/>
            <small>{ask.planId ? '지금 기획안을 바탕으로 고쳐요. 마음에 안 들면 이전 내용으로 되돌릴 수 있어요.' : '지난달·최근 매체 성과와 연결된 보고 시트의 자사몰 매출을 읽고 써요. 목표 매출, 기간, 제품, 마진을 적으면 더 정확해요.'}</small>
          </label>
          <div className="adp-actions">
            <button className="btn secondary" disabled={busy} onClick={() => go(() => undefined)}>취소</button>
            <button className="btn primary" disabled={busy || !ask.text.trim()} onClick={() => void send()}><Sparkles size={15}/> {busy ? '보내는 중…' : '요청하기'}</button>
          </div>
        </section>
      )}
      {draft ? (
        <section className="card adp-card">
          <label className="adp-field"><span>제목</span><input value={draft.input.title} maxLength={120} onChange={e => change({ title: e.target.value })} placeholder="예: 3월 매출 목표 운영 기획안"/></label>
          <div className="adp-split">
            <label className="adp-field"><span>본문 (광고주에게 보이는 내용)</span>
              <textarea value={draft.input.content} onChange={e => change({ content: e.target.value })} spellCheck={false} placeholder={'## 목표\n\n| 월 | 매출 목표 |\n| --- | --- |\n| 1월 | 1억 원 |\n\n- **할 일:** 내용'}/>
              <small>마크다운으로 써요. Claude 문서를 마크다운으로 내보내 그대로 붙여넣어도 돼요.</small>
            </label>
            <div className="adp-field"><span>광고주 화면 미리보기</span><div className="adp-preview"><AdPlanView content={draft.input.content}/></div></div>
          </div>
          <label className="adp-field"><span>내부 메모 (직원만 봐요)</span><textarea className="adp-note" value={draft.input.internalNote} onChange={e => change({ internalNote: e.target.value })} placeholder="승인 확인, 마진, 협의할 점 등"/></label>
          <div className="adp-actions">
            <button className="btn secondary" disabled={busy} onClick={() => go(() => undefined)}>취소</button>
            <button className="btn primary" disabled={busy || !draft.input.title.trim() || !dirty} onClick={() => void save()}>{busy ? '저장하는 중…' : '저장'}</button>
          </div>
        </section>
      ) : (
        <>
          {!advertiserId && <div className="card adp-blank"><FileText size={26}/><b>광고주를 골라 주세요</b></div>}
          {advertiserId && !plans && !error && <p className="adp-empty">불러오는 중…</p>}
          {advertiserId && plans && !plans.length && <div className="card adp-blank"><FileText size={26}/><b>아직 기획안이 없어요</b>{canEdit && <span>Claude에 유니버스를 연결하면, 대화로 만든 기획안을 "유니버스에 저장해 줘"라고 해서 여기로 보낼 수 있어요.</span>}{canEdit && aiAvailable && !ask && <button className="btn primary" onClick={startAsk}><Sparkles size={15}/> AI에게 요청</button>}</div>}
          {plans && plans.length > 0 && (
            <ul className="adp-list">
              {plans.map(p => (
                <li key={p.id}><button type="button" className={p.id === selectedId ? 'on' : ''} aria-pressed={p.id === selectedId} disabled={busy} onClick={() => go(() => setSelectedId(p.id))}>
                  <b>{p.title}</b><span className={p.publishedAt ? 'live' : ''}>{stateText(p)}</span>
                </button></li>
              ))}
            </ul>
          )}
          {plan && (
            <article className="card adp-card">
              <header className="adp-head">
                <div>
                  <h2>{plan.title}</h2>
                  <p>{stateText(plan)}{plan.updatedAt && ` · ${planTime(plan.updatedAt)}${plan.updatedBy ? ` ${plan.updatedBy}` : ''} 수정`}{plan.publishedAt && ` · ${planTime(plan.publishedAt)}${plan.publishedBy ? ` ${plan.publishedBy}` : ''} 공개`}</p>
                </div>
                <div className="adp-tools">
                  {canEdit && aiAvailable && plan.aiStatus !== 'running' && plan.content && <button className="btn secondary" disabled={busy} onClick={() => go(() => setAsk({ planId: plan.id, revision: plan.revision ?? 0, text: '' }))}><Sparkles size={15}/> AI로 고치기</button>}
                  {canEdit && plan.aiStatus !== 'running' && plan.canRestore && <button className="btn secondary" disabled={busy} onClick={() => restore(plan)}><Undo2 size={15}/> 이전 내용으로</button>}
                  {canPublish && plan.aiStatus !== 'running' && (!plan.publishedAt || plan.hasUnpublishedChanges) && <button className="btn primary" disabled={busy || !plan.content} onClick={() => publish(plan)}><Eye size={15}/> {plan.publishedAt ? '수정본 다시 공개' : '광고주에게 공개'}</button>}
                  {canPublish && plan.publishedAt && !plan.sharePath && <button className="btn secondary" disabled={busy} onClick={() => share(plan)}><Link2 size={15}/> 공유 링크 만들기</button>}
                  {canPublish && plan.publishedAt && <button className="btn secondary" disabled={busy} onClick={() => unpublish(plan)}><EyeOff size={15}/> 공개 취소</button>}
                  {canEdit && plan.aiStatus !== 'running' && <button className="btn secondary" disabled={busy} onClick={() => startEdit(plan)}><Pencil size={15}/> 고치기</button>}
                  {canEdit && (canPublish || !plan.publishedAt) && <button className="btn secondary" disabled={busy} onClick={() => remove(plan)} aria-label="기획안 지우기"><Trash2 size={15}/></button>}
                </div>
              </header>
              {plan.sharePath && (
                <div className="adp-share">
                  <label><span>공유 링크 · 로그인 없이 누구나 볼 수 있어요</span><input readOnly value={shareUrl(plan.sharePath)} onFocus={e => e.target.select()}/></label>
                  <div className="adp-tools">
                    <button className="btn primary" onClick={() => void copyLink(plan.sharePath!)}><Copy size={15}/> 링크 복사</button>
                    <a className="btn secondary" href={plan.sharePath} target="_blank" rel="noopener noreferrer">열어 보기</a>
                    {canPublish && <button className="btn secondary" disabled={busy} onClick={() => unshare(plan)}>링크 끄기</button>}
                  </div>
                </div>
              )}
              {plan.aiStatus === 'running' && <div className="adp-ai" role="status"><Sparkles size={17}/><div><b>AI가 {plan.content ? '고치는' : '쓰는'} 중이에요</b><p>{plan.aiRequest}</p></div></div>}
              {plan.aiStatus === 'failed' && <div className="adp-ai bad" role="alert"><div><b>{plan.aiError}</b><p>{plan.aiRequest}</p></div>
                {canEdit && aiAvailable && !ask && <button className="btn secondary sm" disabled={busy} onClick={() => setAsk({ planId: plan.id, revision: plan.revision ?? 0, text: plan.aiRequest ?? '' })}>다시 요청</button>}</div>}
              {plan.aiStatus === 'done' && plan.updatedBy?.startsWith('AI(') && <p className="adp-check">AI가 쓴 초안이에요. 숫자와 일정을 확인한 뒤 공개해 주세요.</p>}
              {plan.internalNote && <aside className="adp-internal"><b>내부 메모 · 광고주에게 안 보여요</b><p>{plan.internalNote}</p></aside>}
              {(plan.content || !plan.aiStatus) && <AdPlanView content={plan.content}/>}
            </article>
          )}
        </>
      )}
    </div>
  );
}
