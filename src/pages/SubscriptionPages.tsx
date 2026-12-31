import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Check, Database, FileText, Inbox, Lock, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ModalPortal } from '../components/ModalPortal';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAuth } from '../context/AuthContext';
import { singleAdvertiserIdOf } from '../hooks/useOwnAdvertiser';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter, matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { AdvertiserMenuAccessCard } from './AdvertiserMenuAccess';
import { metaLeadsOpen, menuKeysWithMetaLeads } from '../utils/subscriptionMenu';
import {
  subscriptionApi, SUBSCRIPTION_STATUS_LABEL, SUBSCRIPTION_REQUEST_STATUS_LABEL, SUBSCRIPTION_REQUESTS_CHANGED,
  type AdvertiserSubscriptionRow, type FeatureEntitlements, type PublicPlan, type SubscriptionFeature,
  type SubscriptionPlanRow, type SubscriptionRequest,
} from '../utils/subscriptionApi';
import '../styles/subscription.css';

const fmtDate = (v?: string | null) => {
  if (!v) return '-';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric' });
};
const won = (v: number | null | undefined) => (v == null ? '가격 문의' : `월 ${Math.round(v).toLocaleString('ko-KR')}원`);
const statusLabel = (s?: string | null) => (s && s in SUBSCRIPTION_STATUS_LABEL ? SUBSCRIPTION_STATUS_LABEL[s as keyof typeof SUBSCRIPTION_STATUS_LABEL] : s || '-');
const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

const USAGE_LABEL: Record<SubscriptionFeature, string> = { blog: '블로그', 'video-script': '영상 대본', document: '문서', 'ad-creation': '광고 제작', 'ai-generation': 'AI 생성' };
const LIMIT_FIELDS: { key: keyof FeatureEntitlements; label: string }[] = [
  { key: 'blogPostsPerMonth', label: '블로그 월 작성' },
  { key: 'videoScriptsPerMonth', label: '영상 대본 월 작성' },
  { key: 'documentsPerMonth', label: '문서 월 작성' },
  { key: 'adCreationsPerMonth', label: '광고 제작 월 작성' },
  { key: 'blogIntegrations', label: '블로그 외부 연동 수' },
];

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      className={`hx-sw ${checked ? 'is-on' : ''}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

/** 월 한도 입력: 칸을 벗어날 때 저장합니다(글자마다 저장하지 않게). 비우면 무제한. */
function LimitInput({ value, onSave, disabled }: { value: number | null | undefined; onSave: (v: number | null) => void; disabled?: boolean }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => { setText(value == null ? '' : String(value)); }, [value]);
  const commit = () => {
    const next = text.trim() === '' ? null : Math.max(0, Math.floor(Number(text)));
    if (next !== null && !Number.isFinite(next)) { setText(value == null ? '' : String(value)); return; }
    if (next !== (value ?? null)) onSave(next);
  };
  return <input type="number" min={0} placeholder="무제한" value={text} disabled={disabled} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

function DecisionButtons({ request, onDone }: { request: SubscriptionRequest; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const decide = async (action: 'approve' | 'reject') => {
    const ok = action === 'approve'
      ? window.confirm(`'${request.planName}' 상품을 이 광고주 구독에 바로 적용할까요?`)
      : window.confirm('이 신청을 거절할까요? 광고주 화면에 거절됨으로 보여요.');
    if (!ok) return;
    setBusy(true);
    try {
      await subscriptionApi.decideRequest(request.id, action);
      onDone(action === 'approve' ? `'${request.planName}' 상품을 적용했어요.` : '신청을 거절했어요.');
    } catch (e) { onDone(errorText(e, '처리하지 못했어요.')); }
    finally { setBusy(false); }
  };
  return (
    <span className="hx-sub26-actions">
      <button type="button" className="btn primary sm" disabled={busy} onClick={() => decide('approve')}><Check size={13} /> 승인</button>
      <button type="button" className="btn secondary sm" disabled={busy} onClick={() => decide('reject')}><X size={13} /> 거절</button>
    </span>
  );
}

/**
 * 광고주 > 계약·구독 (직원용)
 * 광고주는 상단 광고주 선택 하나로만 고릅니다(화면 안에 따로 고르는 칸이 없음).
 * 고르지 않았으면 광고주별 구독 현황을 보여주고, 광고주가 보낸 구독 신청은 위에 모아 승인·거절합니다.
 */
export function AdvertiserSubscriptionsPage() {
  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => advertiserList.filter(a => a.id !== 'default').sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const nameOf = useCallback((id: string) => advertisers.find(a => String(a.id) === id)?.name || '광고주', [advertisers]);
  const { filterValue, setFilter } = useAdvertiserFilter();
  const selectedAdvertiser = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  const selected = selectedAdvertiser ? String(selectedAdvertiser.id) : '';

  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<SubscriptionRequest[]>([]);
  const loadPending = useCallback(() => { subscriptionApi.listPendingRequests().then(setPending).catch(() => setPending([])); }, []);
  useEffect(() => { loadPending(); }, [loadPending]);

  const [subscription, setSubscription] = useState<AdvertiserSubscriptionRow | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlanRow[]>([]);
  const [requests, setRequests] = useState<SubscriptionRequest[]>([]);
  const [usages, setUsages] = useState<{ feature: SubscriptionFeature; used: number; limit?: number }[]>([]);
  const [planToApply, setPlanToApply] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async (advertiserId: string) => {
    if (!advertiserId) { setSubscription(null); return; }
    setLoading(true);
    try {
      const [sub, planList, reqs] = await Promise.all([
        subscriptionApi.getSubscription(advertiserId),
        subscriptionApi.listPlans(),
        subscriptionApi.listRequests(advertiserId).catch(() => []),
      ]);
      setSubscription(sub); setPlans(planList); setRequests(reqs);
      const features: SubscriptionFeature[] = ['blog', 'video-script', 'document', 'ad-creation'];
      const checks = await Promise.all(features.map(f => subscriptionApi.checkFeature(advertiserId, f).catch(() => null)));
      setUsages(features.map((feature, i) => ({ feature, used: checks[i]?.used ?? 0, limit: checks[i]?.limit })));
    } catch (e) {
      setMessage(errorText(e, '구독 정보를 불러오지 못했어요.'));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { setPlanToApply(''); setMessage(''); void refresh(selected); }, [selected, refresh]);

  const afterDecision = (text: string) => { setMessage(text); loadPending(); void refresh(selected); };

  const patch = async (input: Parameters<typeof subscriptionApi.patchSubscription>[1], done?: string) => {
    if (!selected) return;
    setSaving(true); setMessage('');
    try { setSubscription(await subscriptionApi.patchSubscription(selected, input)); if (done) setMessage(done); }
    catch (e) { setMessage(errorText(e, '저장하지 못했어요.')); }
    finally { setSaving(false); }
  };
  const setEntitlement = (key: keyof FeatureEntitlements, value: number | boolean | null) => patch({ entitlements: { [key]: value } as Partial<FeatureEntitlements> });
  const applyPlan = async () => {
    if (!selected || !planToApply) return;
    const plan = plans.find(p => p.id === planToApply);
    if (!window.confirm(`'${plan?.name || '상품'}'을 적용할까요? 기능 권한 월 한도와 자동화 사용이 상품 값으로 바뀌어요. 보여줄 메뉴와 메타 잠재고객 설정은 그대로예요.`)) return;
    setSaving(true); setMessage('');
    try { setSubscription(await subscriptionApi.applyPlan(selected, planToApply)); setPlanToApply(''); setMessage('상품을 적용했어요.'); void refresh(selected); }
    catch (e) { setMessage(errorText(e, '상품을 적용하지 못했어요.')); }
    finally { setSaving(false); }
  };

  // 고르지 않았을 때: 광고주별 구독 현황
  const [allSubs, setAllSubs] = useState<AdvertiserSubscriptionRow[] | null>(null);
  useEffect(() => {
    if (selected) return;
    subscriptionApi.listAllSubscriptions().then(setAllSubs).catch(() => setAllSubs([]));
  }, [selected]);
  const overview = useMemo(() => {
    const byId = new Map((allSubs ?? []).map(s => [String(s.advertiser_id), s]));
    return advertisers
      .filter(a => matchesAdvertiserFilter(a.name, filterValue))
      .map(a => ({ advertiser: a, sub: byId.get(String(a.id)) ?? null, pending: pending.find(r => r.advertiserId === String(a.id)) ?? null }));
  }, [advertisers, allSubs, pending, filterValue]);

  const selectedPending = pending.find(r => r.advertiserId === selected) ?? requests.find(r => r.status === 'pending') ?? null;
  const ent = subscription?.entitlements;

  return (
    <div className="pro26-page hx-sub26">
      <PageHeader title="계약·구독" description="상단에서 고른 광고주의 구독 상품, 기능 권한, 보여줄 메뉴를 한곳에서 관리해요. 결제는 아직 연결돼 있지 않아요." />

      {pending.length > 0 && (
        <section className="card hx-sub26-panel hx-sub26-inbox">
          <h3><Inbox size={16} /> 광고주가 보낸 구독 신청 {pending.length}건</h3>
          <div className="hx-sub26-table-wrap">
            <table className="hx-sub26-table">
              <thead><tr><th>광고주</th><th>신청 상품</th><th>신청한 사람</th><th>신청일</th><th>메모</th><th /></tr></thead>
              <tbody>{pending.map(r => (
                <tr key={r.id}>
                  <td><button type="button" className="hx-sub26-link" onClick={() => setFilter(nameOf(r.advertiserId))}>{nameOf(r.advertiserId)}</button></td>
                  <td><b>{r.planName}</b><small>{won(r.monthlyPrice)}</small></td>
                  <td>{r.requestedByName || '-'}</td>
                  <td>{fmtDate(r.createdAt)}</td>
                  <td className="hx-sub26-note">{r.note || '-'}</td>
                  <td><DecisionButtons request={r} onDone={afterDecision} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      {message && <div className="pro26-notice" role="status">{message}</div>}

      {!selected && (
        <section className="card hx-sub26-panel">
          <h3>광고주별 구독 현황</h3>
          <p className="pro26-muted">{filterValue ? `상단 검색어 '${filterValue}'에 맞는 광고주가 여러 곳이에요. 아래에서 열 광고주를 골라 주세요.` : '상단 광고주 선택에서 광고주를 고르거나, 아래에서 열기를 누르면 그 광고주의 계약·구독이 열려요.'}</p>
          <div className="hx-sub26-table-wrap">
            <table className="hx-sub26-table">
              <thead><tr><th>광고주</th><th>구독 상품</th><th>상태</th><th>다음 갱신일</th><th>자동화</th><th>메타 잠재고객</th><th /></tr></thead>
              <tbody>
                {allSubs === null && <tr><td colSpan={7} className="pro26-muted">불러오는 중...</td></tr>}
                {allSubs !== null && overview.map(({ advertiser, sub, pending: p }) => (
                  <tr key={advertiser.id}>
                    <td><b>{advertiser.name}</b>{p && <em className="hx-sub26-chip warn">신청 대기</em>}</td>
                    <td>{sub?.plan_name || '미설정'}</td>
                    <td>{sub ? statusLabel(sub.status) : '-'}</td>
                    <td>{fmtDate(sub?.renews_at)}</td>
                    <td>{sub?.entitlements?.automationEnabled ? <em className="hx-sub26-chip on">사용</em> : <span className="pro26-muted">-</span>}</td>
                    <td>{metaLeadsOpen(sub?.entitlements) ? <em className="hx-sub26-chip on">열림</em> : <span className="pro26-muted">-</span>}</td>
                    <td><button type="button" className="btn secondary sm" onClick={() => setFilter(advertiser.name)}>열기</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {selected && (loading && !subscription ? <p className="pro26-muted">불러오는 중...</p> : subscription && (
        <>
          <section className="card hx-sub26-summary">
            <div className="hx-sub26-summary-name">
              <small>광고주</small>
              <strong>{selectedAdvertiser?.name}</strong>
              <span className="pro26-muted">다른 광고주는 상단 광고주 선택에서 바꿔요.</span>
            </div>
            <dl>
              <div><dt>현재 상품</dt><dd>{subscription.plan_name || '미설정'}</dd></div>
              <div><dt>상태</dt><dd>{statusLabel(subscription.status)}</dd></div>
              <div><dt>다음 갱신 기준일</dt><dd>{fmtDate(subscription.renews_at)}</dd></div>
            </dl>
          </section>

          {selectedPending && (
            <section className="card hx-sub26-panel hx-sub26-pending">
              <div>
                <b>이 광고주가 '{selectedPending.planName}'({won(selectedPending.monthlyPrice)})을 신청했어요.</b>
                <span className="pro26-muted"> {selectedPending.requestedByName || '광고주'} · {fmtDate(selectedPending.createdAt)}{selectedPending.note ? ` · 메모: ${selectedPending.note}` : ''}</span>
              </div>
              <DecisionButtons request={selectedPending} onDone={afterDecision} />
            </section>
          )}

          <section className="card hx-sub26-panel">
            <h3>구독 상품</h3>
            <p className="pro26-muted">설정 &gt; 구독·결제 &gt; 구독 상품에서 만든 상품을 적용하면, 그 상품의 월 한도와 자동화 사용이 아래 기능 권한에 들어가요.</p>
            <div className="hx-sub26-apply">
              <select value={planToApply} onChange={e => setPlanToApply(e.target.value)} aria-label="적용할 상품">
                <option value="">적용할 상품 선택</option>
                {plans.map(p => <option key={p.id} value={p.id}>{p.name}{p.status === 'draft' ? ' (설계안)' : p.status === 'archived' ? ' (보관)' : ''}{p.monthly_price ? ` · 월 ${Number(p.monthly_price).toLocaleString('ko-KR')}원` : ''}</option>)}
              </select>
              <button type="button" className="btn primary" disabled={!planToApply || saving} onClick={applyPlan}>이 상품 적용</button>
            </div>
            {plans.length === 0 && <p className="pro26-muted">등록된 구독 상품이 없어요. 구독 상품 화면에서 먼저 만들어 주세요.</p>}
          </section>

          <section className="hx-sub26-grid">
            <article className="card hx-sub26-panel">
              <h3><Bot size={16} /> 자동화 <em className="hx-sub26-chip">유료</em></h3>
              <label className="hx-sub26-row">
                <span><b>자동화 사용</b><small>유니버스 PRO: AI 광고 관리(오늘의 조치·AI 예약 비서·예산 추천·자동화 규칙), 카카오 메시지 CRM, 경쟁사 광고 보드 AI 정리와 플러스 서비스 &gt; 고객 DB(메타 잠재고객, 잠재고객 양식 자동 연동)를 이 광고주 계정에 열어요. 꺼져 있으면 메뉴가 잠기고 구독 안내가 떠요.</small></span>
                <Toggle label="자동화 사용" checked={Boolean(ent?.automationEnabled)} disabled={saving} onChange={v => setEntitlement('automationEnabled', v)} />
              </label>
            </article>
            <article className="card hx-sub26-panel">
              <h3><Database size={16} /> 데이터·개인정보</h3>
              <label className="hx-sub26-row">
                <span><b>메타 잠재고객 보기·내려받기 (플랜 없이 열기)</b><small>'자동화 사용'이 켜져 있으면 저절로 열려요. 유니버스 PRO 없이도 이 광고주에게 고객 DB &gt; 메타 잠재고객(이름·연락처)을 열어줄 때 켜요. 직원 계정은 이 설정과 상관없어요.</small></span>
                <Toggle label="메타 잠재고객 보기·내려받기" checked={metaLeadsOpen(ent)} disabled={saving}
                  onChange={v => patch({ entitlements: { menuKeys: menuKeysWithMetaLeads(ent, subscription.plan_name, v) } }, v ? '메타 잠재고객 메뉴를 열었어요.' : '메타 잠재고객 메뉴를 닫았어요.')} />
              </label>
            </article>
            <article className="card hx-sub26-panel hx-sub26-span2">
              <h3><FileText size={16} /> 콘텐츠 기능과 월 한도</h3>
              <label className="hx-sub26-row">
                <span><b>블로그 사용</b><small>끄면 블로그 작성 한도가 0이 돼요.</small></span>
                <Toggle label="블로그 사용" checked={ent?.blogEnabled !== false} disabled={saving} onChange={v => setEntitlement('blogEnabled', v)} />
              </label>
              <div className="hx-sub26-limits">
                {LIMIT_FIELDS.map(f => (
                  <label key={f.key}><span>{f.label}</span><LimitInput value={ent?.[f.key] as number | null | undefined} disabled={saving} onSave={v => setEntitlement(f.key, v)} /></label>
                ))}
              </div>
              <div className="hx-sub26-usage">
                <b>이번 달 사용량</b>
                {usages.map(u => (
                  <div key={u.feature}><span>{USAGE_LABEL[u.feature]}</span><i><s style={{ width: `${u.limit ? Math.min(100, (u.used / u.limit) * 100) : 0}%` }} /></i><em>{u.used} / {u.limit === undefined || u.limit === null ? '무제한' : u.limit}</em></div>
                ))}
              </div>
            </article>
          </section>

          <AdvertiserMenuAccessCard advertiserId={selected} subscription={subscription} onSaved={() => refresh(selected)} hideOptIn />

          {requests.length > 0 && (
            <section className="card hx-sub26-panel">
              <h3>구독 신청 기록</h3>
              <ul className="hx-sub26-history">{requests.map(r => (
                <li key={r.id}><em className={`hx-sub26-chip ${r.status}`}>{SUBSCRIPTION_REQUEST_STATUS_LABEL[r.status]}</em><b>{r.planName}</b><span className="pro26-muted">{fmtDate(r.createdAt)} · {r.requestedByName || '-'}{r.decidedByName && r.status !== 'pending' ? ` → ${r.decidedByName}` : ''}</span></li>
              ))}</ul>
            </section>
          )}
        </>
      ))}
    </div>
  );
}

/**
 * 광고주 계정의 '구독·플랜' 화면. 판매중 상품을 비교하고 신청하면 담당 매니저에게 전달되고,
 * 매니저가 계약·구독에서 승인하면 바로 적용돼요. 결제는 붙어 있지 않습니다.
 * 서버가 요청자의 광고주만 보여주고 받습니다.
 */
export function MyPlanPage() {
  const { user } = useAuth();
  const advertiserId = singleAdvertiserIdOf(user);
  const [subscription, setSubscription] = useState<AdvertiserSubscriptionRow | null>(null);
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [requests, setRequests] = useState<SubscriptionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [choosing, setChoosing] = useState<PublicPlan | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!advertiserId) { setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const [sub, list, reqs] = await Promise.all([
        subscriptionApi.getSubscription(advertiserId),
        subscriptionApi.listAvailablePlans(),
        subscriptionApi.listRequests(advertiserId),
      ]);
      setSubscription(sub); setPlans(list); setRequests(reqs);
    } catch (e) { setError(errorText(e, '구독 정보를 불러오지 못했어요.')); }
    finally { setLoading(false); }
  }, [advertiserId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onChange = () => { void load(); };
    window.addEventListener(SUBSCRIPTION_REQUESTS_CHANGED, onChange);
    return () => window.removeEventListener(SUBSCRIPTION_REQUESTS_CHANGED, onChange);
  }, [load]);

  if (!advertiserId) {
    return (
      <div className="pro26-page hx-sub26">
        <PageHeader title="구독·플랜" description="광고주 계정에서 구독 상품을 비교하고 신청하는 화면이에요." />
        <section className="card hx-sub26-panel"><p>직원 계정은 광고주 &gt; <Link to="/advertisers/subscription">계약·구독</Link>에서 광고주별 구독을 관리하고 신청을 승인해요.</p></section>
      </div>
    );
  }

  const pendingRequest = requests.find(r => r.status === 'pending') ?? null;
  const lastDecided = requests.find(r => r.status === 'approved' || r.status === 'rejected') ?? null;
  const usable = subscription && subscription.status !== 'cancelled' && subscription.status !== 'paused';

  const submit = async () => {
    if (!choosing) return;
    setBusy(true); setError('');
    try {
      await subscriptionApi.createRequest(advertiserId, { planId: choosing.id, note });
      setNotice(`'${choosing.name}' 신청을 보냈어요. 담당 매니저가 확인하고 승인하면 바로 적용돼요.`);
      setChoosing(null); setNote('');
      await load();
    } catch (e) { setError(errorText(e, '신청하지 못했어요.')); }
    finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!pendingRequest || !window.confirm(`'${pendingRequest.planName}' 신청을 취소할까요?`)) return;
    setBusy(true); setError('');
    try { await subscriptionApi.cancelRequest(pendingRequest.id); setNotice('신청을 취소했어요.'); await load(); }
    catch (e) { setError(errorText(e, '취소하지 못했어요.')); }
    finally { setBusy(false); }
  };

  return (
    <div className="pro26-page hx-sub26">
      <PageHeader title="구독·플랜" description="상품을 비교하고 신청하면 담당 매니저에게 전달돼요. 매니저가 승인하면 바로 적용되고, 결제는 매니저가 따로 안내해 드려요." />
      {error && <div className="pro26-notice" role="alert">{error}</div>}
      {notice && <div className="pro26-notice" role="status">{notice}</div>}
      {loading && !subscription ? <p className="pro26-muted">불러오는 중...</p> : (
        <>
          {subscription && (
            <section className="card hx-sub26-summary">
              <div className="hx-sub26-summary-name"><small>지금 쓰는 상품</small><strong>{subscription.plan_name || '미설정'}</strong></div>
              <dl>
                <div><dt>상태</dt><dd>{statusLabel(subscription.status)}</dd></div>
                <div><dt>다음 갱신 기준일</dt><dd>{fmtDate(subscription.renews_at)}</dd></div>
                <div><dt>유니버스 PRO</dt><dd>{usable && subscription.entitlements?.automationEnabled ? '사용 중' : <span className="hx-sub26-locked"><Lock size={13} /> 잠김</span>}</dd></div>
              </dl>
            </section>
          )}

          {pendingRequest && (
            <section className="card hx-sub26-panel hx-sub26-pending">
              <div><b>'{pendingRequest.planName}' 신청을 담당 매니저가 확인하고 있어요.</b><span className="pro26-muted"> {fmtDate(pendingRequest.createdAt)} 신청</span></div>
              <button type="button" className="btn secondary sm" disabled={busy} onClick={cancel}>신청 취소</button>
            </section>
          )}
          {!pendingRequest && lastDecided?.status === 'rejected' && (
            <section className="card hx-sub26-panel"><b>'{lastDecided.planName}' 신청은 승인되지 않았어요.</b>{lastDecided.decisionNote && <span className="pro26-muted"> {lastDecided.decisionNote}</span>} <span className="pro26-muted">자세한 내용은 담당 매니저에게 문의해 주세요.</span></section>
          )}

          <section className="hx-sub26-plans">
            {plans.length === 0 && <div className="card hx-sub26-panel">지금 신청할 수 있는 상품이 없어요. 담당 매니저에게 문의해 주세요.</div>}
            {plans.map(plan => {
              const current = usable && subscription?.plan_id === plan.id;
              return (
                <article key={plan.id} className={`card hx-sub26-plan ${current ? 'is-current' : ''}`}>
                  <header><strong>{plan.name}</strong>{current && <em className="hx-sub26-chip on">사용 중</em>}</header>
                  <b className="hx-sub26-price">{won(plan.monthlyPrice)}{plan.monthlyPrice != null && <small>{plan.vatIncluded ? ' (VAT 포함)' : ' (VAT 별도)'}</small>}</b>
                  {plan.description && <p className="pro26-muted">{plan.description}</p>}
                  <ul>
                    {plan.features.length === 0 && <li className="pro26-muted">기본 기능</li>}
                    {plan.features.map(f => <li key={f.key}><Check size={14} /> {f.label}{!f.key.startsWith('automation') && <small>{f.limit == null ? ' 무제한' : ` 월 ${f.limit}건`}</small>}</li>)}
                  </ul>
                  <button type="button" className="btn primary" disabled={Boolean(current || pendingRequest || busy)} onClick={() => { setChoosing(plan); setNote(''); }}>
                    {current ? '사용 중인 상품' : pendingRequest ? '신청 확인 중' : '이 상품 신청'}
                  </button>
                </article>
              );
            })}
          </section>

          {requests.length > 0 && (
            <section className="card hx-sub26-panel">
              <h3>신청 기록</h3>
              <ul className="hx-sub26-history">{requests.map(r => (
                <li key={r.id}><em className={`hx-sub26-chip ${r.status}`}>{SUBSCRIPTION_REQUEST_STATUS_LABEL[r.status]}</em><b>{r.planName}</b><span className="pro26-muted">{fmtDate(r.createdAt)}</span></li>
              ))}</ul>
            </section>
          )}
        </>
      )}

      {choosing && (
        <ModalPortal onClose={() => !busy && setChoosing(null)}>
          <div className="hx-sub26-modal" role="dialog" aria-modal="true" aria-labelledby="hx-sub26-modal-title">
            <h3 id="hx-sub26-modal-title">'{choosing.name}'을 신청할까요?</h3>
            <p className="pro26-muted">{won(choosing.monthlyPrice)}{choosing.monthlyPrice != null ? (choosing.vatIncluded ? ' (VAT 포함)' : ' (VAT 별도)') : ''}. 신청하면 담당 매니저에게 전달되고, 승인되면 바로 적용돼요. 이 화면에서 결제되지는 않아요.</p>
            <label className="hx-sub26-field"><span>매니저에게 남길 말 (선택)</span><textarea rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="예: 다음 달 1일부터 쓰고 싶어요" /></label>
            <div className="action-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => setChoosing(null)}>닫기</button>
              <button type="button" className="btn primary" disabled={busy} onClick={submit}>{busy ? '보내는 중...' : '신청 보내기'}</button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
