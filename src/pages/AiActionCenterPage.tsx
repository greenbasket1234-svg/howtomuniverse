import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Play, RefreshCw, Search, Settings2, Trash2, Zap } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ChannelTag } from '../components/ChannelTag';
import { Badge } from '../components/Badge';
import { ModalPortal } from '../components/ModalPortal';
import { PaidPlanLockedPage } from '../features/paidPlan/PaidPlanNotice';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useOwnAdvertiser } from '../hooks/useOwnAdvertiser';
import type { Advertiser } from '../data/advertisers';
import { useAuth } from '../context/AuthContext';
import {
  aiActionsApi, isPlanRequiredError, DEFAULT_AI_THRESHOLDS, SIGNAL_LABEL, SIGNAL_HELP, UNIT_LABEL, NAVER_BIZMONEY_RUN_TYPE,
  type AiActionRun, type NaverBizmoneyStatus, type AiRecommendation, type AiRecommendationResponse, type AiSignalCode, type AiThresholds, type AiUnit,
  type PerformanceRule, type PerformanceRuleConfig,
  type NaverBidDevice, type NaverBidKeyword, type NaverBidSuggestion, type NaverBidTarget, type NaverLiveRank, type NaverLiveRankSchedule,
} from '../utils/aiActionsApi';

/**
 * 광고 운영 > AI 추천·조치
 * 모든 광고주·매체의 캠페인/세트/소재를 한 번에 보고 끄면 좋은 대상을 추천합니다.
 * 끄기는 확인 창을 거쳐야만 실행되고, 성과 규칙은 정한 시각에 알림 또는 자동 끄기를 합니다.
 * 광고주 계정은 계약·구독에서 '자동화 사용'이 켜진 유료 플랜일 때만 씁니다(서버가 402로 막습니다).
 */

type Tab = 'today' | 'rules' | 'history' | 'naver-bids';

const SIGNAL_CODES: AiSignalCode[] = ['no_conversion', 'low_roas', 'high_cpa', 'low_ctr', 'cpc_rise', 'fatigue'];
const UNITS: AiUnit[] = ['campaign', 'adset', 'creative'];

const won = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '-' : `${Math.round(n).toLocaleString('ko-KR')}원`);
const pct = (n: number | null | undefined, digits = 2) => (n == null || !Number.isFinite(n) ? '-' : `${n.toFixed(digits)}%`);
const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');

/** 유료 플랜 안내(좌측 메뉴 잠금 안내와 같은 문구) */
const PlanLock = PaidPlanLockedPage;

function ThresholdPanel({ value, onChange }: { value: AiThresholds; onChange: (next: AiThresholds) => void }) {
  const field = (key: keyof AiThresholds, label: string, step = 1) => (
    <label className="field-label" style={{ marginBottom: 8 }}>
      {label}
      <input type="number" step={step} value={value[key]} onChange={e => onChange({ ...value, [key]: Number(e.target.value) })} />
    </label>
  );
  return (
    <div className="form-grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
      {field('days', '비교 기간(일)')}
      {field('minImpressions', 'CTR 판단 최소 노출')}
      {field('lowCtrRatio', 'CTR 평균 대비 (배)', 0.1)}
      {field('cpcRisePct', 'CPC 상승 기준 (%)')}
      {field('minClicks', 'CPC 판단 최소 클릭')}
      {field('fatigueScore', '피로도 점수 기준')}
      {field('noConversionSpend', '전환 0 판단 소진액(원)', 1000)}
      {field('lowRoasPct', 'ROAS 기준 (%)')}
      {field('lowRoasSpend', 'ROAS 판단 소진액(원)', 1000)}
      {field('highCpaRatio', 'CPA 평균 대비 (배)', 0.1)}
    </div>
  );
}

function useAdvertiserOptions() {
  const [advertisers] = useAdvertisers();
  return useMemo(() => [...advertisers].sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertisers]);
}

/** 볼 수 있는 광고주가 1곳뿐인 계정이면 광고주 칸이 비어 있을 때 그 광고주로 채웁니다. */
function useDefaultOwnAdvertiser(advertisers: Advertiser[], value: string, setValue: (id: string) => void) {
  const own = useOwnAdvertiser(advertisers);
  useEffect(() => { if (own && !value) setValue(String(own.id)); }, [own, value, setValue]);
}

/* ───────────── 오늘의 추천 ───────────── */
function TodayTab({ onPlanLocked, onMakeRule }: { onPlanLocked: () => void; onMakeRule: (thresholds: AiThresholds, advertiserId: string) => void }) {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission('campaign.edit');
  const advertisers = useAdvertiserOptions();
  const [advertiserId, setAdvertiserId] = useState('');
  useDefaultOwnAdvertiser(advertisers, advertiserId, setAdvertiserId);
  const [thresholds, setThresholds] = useState<AiThresholds>(DEFAULT_AI_THRESHOLDS);
  const [showThresholds, setShowThresholds] = useState(false);
  const [unitFilter, setUnitFilter] = useState<AiUnit | 'all'>('all');
  const [signalFilter, setSignalFilter] = useState<AiSignalCode | 'all'>('all');
  const [data, setData] = useState<AiRecommendationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<AiRecommendation[] | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ ok: number; failed: { name: string; error: string }[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(''); setSelected(new Set());
    try {
      const res = await aiActionsApi.recommendations({ advertiserId: advertiserId || undefined, thresholds });
      setData(res);
    } catch (err) {
      if (isPlanRequiredError(err)) { onPlanLocked(); return; }
      setError(err instanceof Error ? err.message : '추천을 불러오지 못했어요.');
    } finally { setLoading(false); }
  }, [advertiserId, thresholds, onPlanLocked]);

  useEffect(() => { void load(); }, [advertiserId]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (data?.items ?? []).filter(item =>
    (unitFilter === 'all' || item.unit === unitFilter) && (signalFilter === 'all' || item.signals.some(s => s.code === signalFilter))), [data, unitFilter, signalFilter]);
  const counts = useMemo(() => {
    const all = data?.items ?? [];
    return { total: all.length, high: all.filter(i => i.severity === 'high').length, spend: all.reduce((sum, i) => sum + i.metrics.dailySpend, 0) };
  }, [data]);
  const toggleable = items.filter(i => i.canToggle);
  const allChecked = toggleable.length > 0 && toggleable.every(i => selected.has(i.key));

  const toggleOne = (key: string) => setSelected(prev => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(toggleable.map(i => i.key)));

  const runOff = async () => {
    if (!confirming) return;
    setRunning(true);
    try {
      const res = await aiActionsApi.turnOff(confirming.map(i => ({ unit: i.unit, id: i.id, channel: i.channel, advertiserId: i.advertiserId, name: i.name, campaignName: i.campaignName, signals: i.signals, metrics: i.metrics })));
      const byKey = new Map(confirming.map(i => [`${i.unit}:${i.id}`, i]));
      const failed = res.results.filter(r => !r.ok).map(r => ({ name: byKey.get(`${r.unit}:${r.id}`)?.name ?? r.id, error: r.error ?? '실패' }));
      setResult({ ok: res.okCount, failed });
      setConfirming(null);
      await load();
    } catch (err) {
      if (isPlanRequiredError(err)) { onPlanLocked(); return; }
      setResult({ ok: 0, failed: [{ name: '요청', error: err instanceof Error ? err.message : '실패' }] });
      setConfirming(null);
    } finally { setRunning(false); }
  };

  return (
    <>
      <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
        <select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
          <option value="">전체 광고주</option>
          {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select value={unitFilter} onChange={e => setUnitFilter(e.target.value as AiUnit | 'all')}>
          <option value="all">모든 단위</option>
          {UNITS.map(u => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
        </select>
        <select value={signalFilter} onChange={e => setSignalFilter(e.target.value as AiSignalCode | 'all')}>
          <option value="all">모든 신호</option>
          {SIGNAL_CODES.map(code => <option key={code} value={code}>{SIGNAL_LABEL[code]}</option>)}
        </select>
        <button className="btn secondary" onClick={() => setShowThresholds(v => !v)}><Settings2 size={15} /> 기준</button>
        <button className="btn secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={15} /> 다시 분석</button>
        <span style={{ flex: 1 }} />
        <button className="btn secondary" onClick={() => onMakeRule(thresholds, advertiserId)}><Zap size={15} /> 이 기준으로 규칙 만들기</button>
        {canEdit && (
          <button className="btn primary" disabled={selected.size === 0} onClick={() => setConfirming(items.filter(i => selected.has(i.key)))}>
            선택 {selected.size}개 끄기
          </button>
        )}
      </div>

      {showThresholds && (
        <section className="card ops-card">
          <div className="ops-card-head"><div><h3>추천 기준</h3><p>바꾼 뒤 "다시 분석"을 누르면 적용돼요. 같은 광고주·매체·단위 평균과 비교합니다.</p></div>
            <button className="btn sm secondary" onClick={() => setThresholds(DEFAULT_AI_THRESHOLDS)}>기본값</button></div>
          <ThresholdPanel value={thresholds} onChange={setThresholds} />
        </section>
      )}

      <div className="ops-stat-grid">
        <div className="ops-stat"><span>끄기 추천</span><strong>{counts.total}개</strong><small>{data ? `${data.period.from} ~ ${data.period.to} 기준` : '분석 중'}</small></div>
        <div className="ops-stat"><span>우선 확인</span><strong>{counts.high}개</strong><small>신호가 겹치거나 소진이 큰 대상</small></div>
        <div className="ops-stat"><span>추천 대상 하루 평균 소진</span><strong>{won(counts.spend)}</strong><small>끄면 아낄 수 있는 금액(추정)</small></div>
        <div className="ops-stat"><span>비교 기간</span><strong>{data ? `${data.thresholds.days}일` : '-'}</strong><small>{data ? `직전 ${data.period.compareFrom} ~ ${data.period.compareTo}` : ''}</small></div>
      </div>

      {result && (
        <div className={`db-settings-message ${result.failed.length ? 'bad' : 'ok'}`} style={{ marginBottom: 12 }}>
          {result.ok}개를 껐어요.{result.failed.length > 0 && ` ${result.failed.length}개는 못 껐어요: ${result.failed.map(f => `${f.name}(${f.error})`).join(', ')}`}
        </div>
      )}
      {error && <div className="db-settings-message bad" style={{ marginBottom: 12 }}>{error}</div>}

      <section className="card ops-card" style={{ padding: 0 }}>
        <div className="table-scroll">
          <table className="ops-table">
            <thead>
              <tr>
                {canEdit && <th><input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="전체 선택" /></th>}
                <th>대상</th><th>광고주·매체</th><th>신호</th><th>점수</th>
                <th>소진</th><th>하루 평균</th><th>CTR</th><th>CPC</th><th>ROAS</th><th>CPA</th><th>전환</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={12} style={{ textAlign: 'center', color: '#94a3b8' }}>분석하는 중이에요…</td></tr>}
              {!loading && items.length === 0 && <tr><td colSpan={12} style={{ textAlign: 'center', color: '#94a3b8' }}>지금 기준으로 끌 만한 대상이 없어요.</td></tr>}
              {!loading && items.map(item => (
                <tr key={item.key}>
                  {canEdit && <td>{item.canToggle
                    ? <input type="checkbox" checked={selected.has(item.key)} onChange={() => toggleOne(item.key)} aria-label={`${item.name} 선택`} />
                    : <span title="이 매체는 이 단위를 끌 수 없어요" style={{ color: '#cbd5e1' }}>–</span>}</td>}
                  <td style={{ whiteSpace: 'normal', minWidth: 240 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {item.thumbnailUrl && <img src={item.thumbnailUrl} alt="" className="creative-thumb" style={{ objectFit: 'cover' }} />}
                      <div>
                        <Badge tone="neutral">{UNIT_LABEL[item.unit]}</Badge> <b>{item.name || item.id}</b>
                        <div style={{ fontSize: 12, color: '#8a93a5' }}>{[item.unit !== 'campaign' ? item.campaignName : '', item.unit === 'creative' ? item.adsetName : ''].filter(Boolean).join(' › ')}</div>
                      </div>
                    </div>
                  </td>
                  <td><div>{item.advertiserName}</div><ChannelTag channel={item.channel} /></td>
                  <td style={{ whiteSpace: 'normal', minWidth: 200 }}>
                    {item.signals.map(s => <span key={s.code} title={`${SIGNAL_HELP[s.code]} · ${s.detail}`} style={{ marginRight: 4, display: 'inline-block', marginBottom: 3 }}><Badge tone={s.code === 'no_conversion' || s.code === 'low_roas' ? 'danger' : 'warning'}>{s.label}</Badge></span>)}
                    <div style={{ fontSize: 12, color: '#8a93a5' }}>{item.signals.map(s => s.detail).join(' · ')}</div>
                  </td>
                  <td><Badge tone={item.severity === 'high' ? 'danger' : 'warning'}>{item.score}</Badge></td>
                  <td>{won(item.metrics.spend)}</td>
                  <td>{won(item.metrics.dailySpend)}</td>
                  <td>{pct(item.metrics.ctr)}</td>
                  <td>{won(item.metrics.cpc)}{item.metrics.cpcChange != null && <small style={{ color: item.metrics.cpcChange > 0 ? '#dc2626' : '#16a34a', marginLeft: 4 }}>{item.metrics.cpcChange > 0 ? '+' : ''}{Math.round(item.metrics.cpcChange)}%</small>}</td>
                  <td>{pct(item.metrics.roas, 0)}</td>
                  <td>{won(item.metrics.cpa)}</td>
                  <td>{item.metrics.conv.toLocaleString('ko-KR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="settings-hint">어제(한국 시간)까지 동기화된 데이터로 분석해요. 구글은 캠페인·세트만 끌 수 있고, 이미 꺼진 대상은 빠집니다.</p>

      {confirming && (
        <ModalPortal onClose={() => !running && setConfirming(null)} wide>
          <h3 style={{ marginTop: 0 }}>{confirming.length}개를 끌까요?</h3>
          <p style={{ color: '#64748b' }}>매체에서 바로 꺼지고 광고비 지출이 멈춰요. 다시 켜려면 매체별 광고 관리에서 켜야 합니다.</p>
          <div className="table-scroll" style={{ maxHeight: 320 }}>
            <table className="ops-table">
              <thead><tr><th>대상</th><th>광고주·매체</th><th>하루 평균 소진</th><th>신호</th></tr></thead>
              <tbody>{confirming.map(i => (
                <tr key={i.key}><td>{UNIT_LABEL[i.unit]} · {i.name}</td><td>{i.advertiserName} <ChannelTag channel={i.channel} /></td><td>{won(i.metrics.dailySpend)}</td><td>{i.signals.map(s => s.label).join(', ')}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <p><b>합계 하루 평균 소진 {won(confirming.reduce((s, i) => s + i.metrics.dailySpend, 0))}</b></p>
          <div className="action-row">
            <button className="btn secondary" disabled={running} onClick={() => setConfirming(null)}>취소</button>
            <button className="btn primary" disabled={running} onClick={() => void runOff()}>{running ? '끄는 중…' : `${confirming.length}개 끄기`}</button>
          </div>
        </ModalPortal>
      )}
    </>
  );
}

/* ───────────── 성과 규칙 ───────────── */
const emptyConfig = (thresholds: AiThresholds = DEFAULT_AI_THRESHOLDS): PerformanceRuleConfig => ({
  units: ['creative'], signals: [...SIGNAL_CODES], minSignals: 1, action: 'notify', time: '10:00', maxOffPerRun: 5, thresholds,
});

type RuleDraft = { id?: string; name: string; advertiserId: string; config: PerformanceRuleConfig };

function RuleEditor({ draft, onClose, onSaved, onPlanLocked }: { draft: RuleDraft; onClose: () => void; onSaved: () => void; onPlanLocked: () => void }) {
  const { user, hasPermission } = useAuth();
  const canOff = hasPermission('campaign.edit');
  const advertisers = useAdvertiserOptions();
  const [form, setForm] = useState<RuleDraft>(draft);
  const setDraftAdvertiser = useCallback((id: string) => setForm(f => (f.id ? f : { ...f, advertiserId: id })), []);
  useDefaultOwnAdvertiser(advertisers, form.advertiserId, setDraftAdvertiser);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const scoped = Boolean(user?.isAdvertiserAccount || (user?.advertiserIds && !user?.isOwner));
  const cfg = form.config;
  const setCfg = (patch: Partial<PerformanceRuleConfig>) => setForm(f => ({ ...f, config: { ...f.config, ...patch } }));
  const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  const save = async () => {
    if (!form.name.trim()) { setError('규칙 이름을 넣어 주세요.'); return; }
    if (scoped && !form.advertiserId) { setError('광고주를 골라 주세요.'); return; }
    if (cfg.units.length === 0 || cfg.signals.length === 0) { setError('단위와 신호를 하나 이상 골라 주세요.'); return; }
    setSaving(true); setError('');
    try {
      if (form.id) await aiActionsApi.updateRule(form.id, { name: form.name.trim(), config: cfg });
      else await aiActionsApi.createRule({ name: form.name.trim(), advertiserId: form.advertiserId || null, config: cfg, enabled: true });
      onSaved();
    } catch (err) {
      if (isPlanRequiredError(err)) { onPlanLocked(); return; }
      setError(err instanceof Error ? err.message : '저장하지 못했어요.');
    } finally { setSaving(false); }
  };

  return (
    <ModalPortal onClose={() => !saving && onClose()} wide>
      <h3 style={{ marginTop: 0 }}>{form.id ? '성과 규칙 고치기' : '성과 규칙 만들기'}</h3>
      <div className="form-grid">
        <label className="field-label">규칙 이름<input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="예: 피로한 소재 매일 끄기" /></label>
        <label className="field-label">광고주
          <select value={form.advertiserId} disabled={Boolean(form.id)} onChange={e => setForm(f => ({ ...f, advertiserId: e.target.value }))}>
            {!scoped && <option value="">전체 광고주</option>}
            {scoped && <option value="">광고주 선택</option>}
            {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>
      <div className="field-label">볼 단위
        <div className="check-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          {UNITS.map(u => <label key={u}><input type="checkbox" checked={cfg.units.includes(u)} onChange={() => setCfg({ units: toggleIn(cfg.units, u) })} />{UNIT_LABEL[u]}</label>)}
        </div>
      </div>
      <div className="field-label">신호 (하나라도 걸리면 대상)
        <div className="check-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          {SIGNAL_CODES.map(code => <label key={code} title={SIGNAL_HELP[code]}><input type="checkbox" checked={cfg.signals.includes(code)} onChange={() => setCfg({ signals: toggleIn(cfg.signals, code) })} />{SIGNAL_LABEL[code]}</label>)}
        </div>
      </div>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <label className="field-label">최소 신호 수<input type="number" min={1} max={6} value={cfg.minSignals} onChange={e => setCfg({ minSignals: Number(e.target.value) })} /></label>
        <label className="field-label">할 일
          <select value={cfg.action} onChange={e => setCfg({ action: e.target.value as 'notify' | 'off' })}>
            <option value="notify">알림만 보내기</option>
            <option value="off" disabled={!canOff}>자동으로 끄기</option>
          </select>
        </label>
        <label className="field-label">매일 실행 시각<input type="time" value={cfg.time} onChange={e => setCfg({ time: e.target.value })} /></label>
        <label className="field-label">한 번에 최대 끄기<input type="number" min={1} max={20} value={cfg.maxOffPerRun} onChange={e => setCfg({ maxOffPerRun: Number(e.target.value) })} /></label>
      </div>
      {cfg.action === 'off' && <div className="db-settings-message bad" style={{ marginBottom: 12 }}>자동으로 끄기는 매일 정한 시각에 확인 없이 매체에서 광고를 끕니다. 점수가 높은 순으로 최대 {cfg.maxOffPerRun}개까지 끄고 처리 기록에 남겨요.</div>}
      <details><summary style={{ cursor: 'pointer', fontWeight: 700, marginBottom: 10 }}>판단 기준</summary><ThresholdPanel value={cfg.thresholds} onChange={thresholds => setCfg({ thresholds })} /></details>
      {error && <div className="db-settings-message bad">{error}</div>}
      <div className="action-row">
        <button className="btn secondary" disabled={saving} onClick={onClose}>취소</button>
        <button className="btn primary" disabled={saving} onClick={() => void save()}>{saving ? '저장 중…' : '저장'}</button>
      </div>
    </ModalPortal>
  );
}

function RulesTab({ draftFromToday, onDraftUsed, onPlanLocked }: { draftFromToday: RuleDraft | null; onDraftUsed: () => void; onPlanLocked: () => void }) {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('automation.manage');
  const advertisers = useAdvertiserOptions();
  const nameOf = (id: string | null) => (id ? advertisers.find(a => a.id === id)?.name ?? '광고주' : '전체 광고주');
  const [rules, setRules] = useState<PerformanceRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<RuleDraft | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setRules(await aiActionsApi.listRules()); }
    catch (err) { setError(err instanceof Error ? err.message : '규칙을 불러오지 못했어요.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (draftFromToday) { setEditing(draftFromToday); onDraftUsed(); } }, [draftFromToday, onDraftUsed]);

  const handle = async (fn: () => Promise<unknown>, done: string) => {
    setMessage('');
    try { await fn(); setMessage(done); await load(); }
    catch (err) { if (isPlanRequiredError(err)) { onPlanLocked(); return; } setMessage(err instanceof Error ? err.message : '실패했어요.'); }
  };

  const describe = (c: PerformanceRuleConfig) =>
    `${c.units.map(u => UNIT_LABEL[u]).join('·')} / ${c.signals.length === SIGNAL_CODES.length ? '모든 신호' : c.signals.map(s => SIGNAL_LABEL[s]).join('·')}${c.minSignals > 1 ? ` (${c.minSignals}개 이상)` : ''}`;

  return (
    <>
      <div className="ops-toolbar">
        <span style={{ color: '#64748b' }}>매일 정한 시각에 추천 기준으로 확인해 알림을 보내거나 자동으로 끕니다.</span>
        <span style={{ flex: 1 }} />
        {canManage && <button className="btn primary" onClick={() => setEditing({ name: '', advertiserId: '', config: emptyConfig() })}><Zap size={15} /> 규칙 만들기</button>}
      </div>
      {message && <div className="db-settings-message ok" style={{ marginBottom: 12 }}>{message}</div>}
      {error && <div className="db-settings-message bad" style={{ marginBottom: 12 }}>{error}</div>}
      <section className="card ops-card" style={{ padding: 0 }}>
        <div className="table-scroll">
          <table className="ops-table">
            <thead><tr><th>규칙</th><th>광고주</th><th>대상·신호</th><th>할 일</th><th>실행 시각</th><th>마지막 실행</th><th>사용</th><th /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={8} style={{ textAlign: 'center', color: '#94a3b8' }}>불러오는 중…</td></tr>}
              {!loading && rules.length === 0 && <tr><td colSpan={8} style={{ textAlign: 'center', color: '#94a3b8' }}>아직 규칙이 없어요. 오늘의 추천에서 기준을 맞춘 뒤 "이 기준으로 규칙 만들기"를 눌러도 돼요.</td></tr>}
              {!loading && rules.map(rule => (
                <tr key={rule.id}>
                  <td><b>{rule.name}</b></td>
                  <td>{nameOf(rule.advertiser_id)}</td>
                  <td style={{ whiteSpace: 'normal' }}>{describe(rule.config)}</td>
                  <td><Badge tone={rule.config.action === 'off' ? 'danger' : 'accent'}>{rule.config.action === 'off' ? `자동 끄기(최대 ${rule.config.maxOffPerRun}개)` : '알림'}</Badge></td>
                  <td>매일 {rule.config.time}</td>
                  <td>{fmtTime(rule.last_run_at)}</td>
                  <td>
                    <button className={`toggle${rule.enabled ? ' on' : ''}`} disabled={!canManage} aria-label="사용"
                      onClick={() => void handle(() => aiActionsApi.updateRule(rule.id, { enabled: !rule.enabled }), rule.enabled ? '규칙을 멈췄어요.' : '규칙을 켰어요.')}><span /></button>
                  </td>
                  <td style={{ display: 'flex', gap: 4 }}>
                    {canManage && <>
                      <button className="btn sm secondary" onClick={() => setEditing({ id: rule.id, name: rule.name, advertiserId: rule.advertiser_id ?? '', config: rule.config })}>고치기</button>
                      <button className="btn sm secondary" title="지금 한 번 실행" onClick={() => {
                        if (rule.config.action === 'off' && !window.confirm(`"${rule.name}" 규칙을 지금 실행하면 조건에 맞는 광고를 최대 ${rule.config.maxOffPerRun}개까지 바로 끕니다. 실행할까요?`)) return;
                        void handle(() => aiActionsApi.runRule(rule.id), '실행했어요. 결과는 처리 기록에 있어요.');
                      }}><Play size={13} /></button>
                      <button className="icon-btn danger" title="삭제" onClick={() => { if (window.confirm(`"${rule.name}" 규칙을 삭제할까요?`)) void handle(() => aiActionsApi.deleteRule(rule.id), '규칙을 삭제했어요.'); }}><Trash2 size={15} /></button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {editing && <RuleEditor draft={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setMessage('규칙을 저장했어요.'); void load(); }} onPlanLocked={onPlanLocked} />}
    </>
  );
}

/* ───────────── 처리 기록 ───────────── */
/** 네이버 비즈머니: 계정별 마지막 확인 잔액. 0원이 된 순간·충전된 순간은 아래 처리 기록에 남습니다. */
function NaverBizmoneyPanel({ onChecked }: { onChecked: () => void }) {
  const { user } = useAuth();
  const canCheckNow = Boolean(user?.isOwner || (user?.advertiserIds === null && !user?.isAdvertiserAccount));
  const [items, setItems] = useState<NaverBizmoneyStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const load = useCallback(() => {
    aiActionsApi.naverBizmoney().then(setItems).catch(() => setItems([])).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);
  const checkNow = async () => {
    setChecking(true); setMessage('');
    try {
      const r = await aiActionsApi.checkNaverBizmoney();
      setMessage(r.skipped ? r.skipped : `네이버 계정 ${r.checked}개 확인 · 0원 ${r.exhausted}개${r.failed ? ` · 확인 실패 ${r.failed}개` : ''}${r.recorded ? ` · 새 기록 ${r.recorded}건` : ''}`);
      load(); onChecked();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '확인하지 못했어요.');
    } finally {
      setChecking(false);
    }
  };
  const empties = items.filter(i => i.exhausted);
  return (
    <section className="card ops-card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <strong>네이버 비즈머니</strong>
          <div style={{ fontSize: 13, color: '#64748b' }}>30분마다 잔액을 확인해요. 0원이 되면 광고가 노출되지 않아 처리 기록에 남겨요.</div>
        </div>
        {canCheckNow && <button className="btn sm secondary" disabled={checking} onClick={() => void checkNow()}><RefreshCw size={14} /> {checking ? '확인 중…' : '지금 확인'}</button>}
      </div>
      {message && <div className="db-settings-message" style={{ marginTop: 8 }}>{message}</div>}
      {loading ? null : items.length === 0 ? (
        <div style={{ marginTop: 8, fontSize: 13, color: '#94a3b8' }}>아직 확인한 네이버 계정이 없어요.</div>
      ) : (
        <div className="table-scroll" style={{ marginTop: 8 }}>
          <table className="ops-table">
            <thead><tr><th>광고주</th><th>네이버 계정</th><th>잔액</th><th>상태</th><th>마지막 확인</th></tr></thead>
            <tbody>
              {[...empties, ...items.filter(i => !i.exhausted)].map(i => (
                <tr key={`${i.advertiser_id}-${i.account_id}`}>
                  <td>{i.advertiser_name}</td>
                  <td>{i.account_id}</td>
                  <td>{i.balance == null ? '-' : won(Number(i.balance))}</td>
                  <td>
                    {i.exhausted ? <Badge tone="danger">잔액 없음{i.exhausted_since ? ` · ${fmtTime(i.exhausted_since)}부터` : ''}</Badge> : i.balance == null ? <Badge tone="neutral">확인 전</Badge> : <Badge tone="success">정상</Badge>}
                    {i.last_error && <div style={{ fontSize: 12, color: '#dc2626', whiteSpace: 'normal' }}>최근 확인 실패: {i.last_error}</div>}
                  </td>
                  <td>{fmtTime(i.checked_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function HistoryTab() {
  const [runs, setRuns] = useState<AiActionRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadRuns = useCallback(() => {
    aiActionsApi.history().then(setRuns).catch(err => setError(err instanceof Error ? err.message : '기록을 불러오지 못했어요.')).finally(() => setLoading(false));
  }, []);
  useEffect(() => { loadRuns(); }, [loadRuns]);
  const kindLabel = (run: AiActionRun) => {
    if (run.rule_type === 'ai_action') return '직접 끄기';
    if (run.rule_type === NAVER_BIZMONEY_RUN_TYPE) return '네이버 비즈머니';
    return `규칙 · ${run.rule_name ?? ''}`;
  };
  const resultBadge = (run: AiActionRun) => {
    if (run.rule_type === NAVER_BIZMONEY_RUN_TYPE) {
      const event = (run.result as Record<string, unknown> | null)?.event;
      return event === 'recovered' ? <Badge tone="success">충전됨</Badge> : <Badge tone="danger">잔액 없음</Badge>;
    }
    return <Badge tone={run.status === 'success' ? 'success' : run.status === 'failed' ? 'danger' : 'neutral'}>{run.status === 'success' ? '완료' : run.status === 'failed' ? '실패' : '진행 중'}</Badge>;
  };
  const summary = (run: AiActionRun) => {
    const r = (run.result ?? {}) as Record<string, unknown>;
    if (run.rule_type === NAVER_BIZMONEY_RUN_TYPE) {
      const name = String(r.advertiserName ?? '');
      const account = r.accountId ? ` (네이버 계정 ${String(r.accountId)})` : '';
      return r.event === 'recovered'
        ? `${name}${account} 비즈머니 충전 확인 · 잔액 ${won(Number(r.balance ?? 0))}`
        : `${name}${account} 비즈머니 잔액 ${won(Number(r.balance ?? 0))} · 광고가 노출되지 않아요`;
    }
    if (run.rule_type === 'ai_action') {
      const unit = UNIT_LABEL[r.unit as AiUnit] ?? '';
      return `${unit} "${String(r.name ?? r.id ?? '')}" 끄기${Array.isArray(r.signals) ? ` · ${(r.signals as string[]).map(s => SIGNAL_LABEL[s as AiSignalCode] ?? s).join(', ')}` : ''}`;
    }
    const matched = Number(r.matched ?? 0); const off = Array.isArray(r.turnedOff) ? r.turnedOff.length : 0;
    return r.action === 'off' ? `조건에 맞는 ${matched}개 중 ${off}개 끔` : `조건에 맞는 ${matched}개 알림`;
  };
  return (
    <>
    <NaverBizmoneyPanel onChecked={loadRuns} />
    <section className="card ops-card" style={{ padding: 0 }}>
      {error && <div className="db-settings-message bad">{error}</div>}
      <div className="table-scroll">
        <table className="ops-table">
          <thead><tr><th>시각</th><th>구분</th><th>내용</th><th>결과</th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={4} style={{ textAlign: 'center', color: '#94a3b8' }}>불러오는 중…</td></tr>}
            {!loading && runs.length === 0 && <tr><td colSpan={4} style={{ textAlign: 'center', color: '#94a3b8' }}>아직 기록이 없어요.</td></tr>}
            {!loading && runs.map(run => (
              <tr key={run.id}>
                <td>{fmtTime(run.started_at)}</td>
                <td>{kindLabel(run)}{run.trigger === 'schedule' ? ' (예약)' : ''}</td>
                <td style={{ whiteSpace: 'normal' }}>{summary(run)}</td>
                <td>{resultBadge(run)}{run.error && <div style={{ fontSize: 12, color: '#dc2626', whiteSpace: 'normal' }}>{run.error}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
    </>
  );
}

/* ───────────── 네이버 순위 입찰 (제안만) ───────────── */
const BID_ACTION_LABEL: Record<NaverBidSuggestion['action'], { text: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent' }> = {
  raise: { text: '올리기', tone: 'warning' },
  lower: { text: '내리기', tone: 'success' },
  keep: { text: '유지', tone: 'neutral' },
  set: { text: '새로 정하기', tone: 'accent' },
  unknown: { text: '판단 어려움', tone: 'neutral' },
};
const deviceLabel = (d: NaverBidDevice) => (d === 'PC' ? 'PC' : '모바일');
const LIVE_RANK_LABEL: Record<NaverLiveRank['status'], string> = {
  found: '노출', not_shown: '안 보임', no_ads: '읽지 못함', no_site: '사이트 주소 없음', blocked: '네이버가 막음', error: '확인 실패',
};

/** 참고용 실시간 순위: 최근 확인값 + 지난번과 비교 */
function LiveRankCell({ checks }: { checks: NaverLiveRank[] }) {
  const [now, prev] = checks;
  if (!now) return <span style={{ color: '#94a3b8' }}>아직 없음</span>;
  let change: ReactNode = null;
  if (now.status === 'found' && prev?.status === 'found' && now.rank != null && prev.rank != null && now.rank !== prev.rank) {
    const up = now.rank < prev.rank; // 숫자가 작아지면 순위가 오른 것
    change = <span style={{ color: up ? '#16a34a' : '#dc2626', fontSize: 12, marginLeft: 4 }}>{up ? '▲' : '▼'}{Math.abs(now.rank - prev.rank)}</span>;
  }
  return (
    <span title={now.note ?? undefined}>
      {now.status === 'found' ? <strong>{now.rank}위</strong> : <span style={{ color: now.status === 'not_shown' ? '#475569' : '#b45309' }}>{LIVE_RANK_LABEL[now.status]}</span>}
      {change}
      <div style={{ fontSize: 12, color: '#94a3b8' }}>{fmtTime(now.checked_at)}{now.ad_count ? ` · 광고 ${now.ad_count}개 중` : ''}</div>
    </span>
  );
}

function NaverBidsTab({ onPlanLocked }: { onPlanLocked: () => void }) {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('automation.manage');
  const advertisers = useAdvertiserOptions();
  const [advertiserId, setAdvertiserId] = useState('');
  useDefaultOwnAdvertiser(advertisers, advertiserId, setAdvertiserId);
  const [keywords, setKeywords] = useState<NaverBidKeyword[]>([]);
  const [targets, setTargets] = useState<NaverBidTarget[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<{ keywordId: string; device: NaverBidDevice; targetRank: number; maxBid: number; maxChangeWon: number }>({ keywordId: '', device: 'PC', targetRank: 3, maxBid: 1000, maxChangeWon: 100 });
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<{ checkedAt: string; rankDate: string; items: NaverBidSuggestion[]; errors: string[] } | null>(null);
  const [liveRanks, setLiveRanks] = useState<NaverLiveRank[]>([]);
  const [liveSchedule, setLiveSchedule] = useState<NaverLiveRankSchedule | null>(null);
  const [liveChecking, setLiveChecking] = useState(false);
  const [liveMessage, setLiveMessage] = useState('');

  const load = useCallback(async (id: string) => {
    if (!id) { setKeywords([]); setTargets([]); return; }
    setLoading(true); setError('');
    try {
      const res = await aiActionsApi.naverBids(id);
      setKeywords(res.keywords); setTargets(res.targets);
      setLiveRanks(res.liveRanks ?? []); setLiveSchedule(res.liveRankSchedule ?? null);
    } catch (err) {
      if (isPlanRequiredError(err)) { onPlanLocked(); return; }
      setError(err instanceof Error ? err.message : '키워드를 불러오지 못했어요.');
    } finally { setLoading(false); }
  }, [onPlanLocked]);
  useEffect(() => { setSuggestions(null); void load(advertiserId); }, [advertiserId, load]);

  const save = async () => {
    const kw = keywords.find(k => k.keyword_id === form.keywordId);
    if (!advertiserId || !kw) { setError('키워드를 골라 주세요.'); return; }
    setSaving(true); setError('');
    try {
      await aiActionsApi.saveNaverBidTarget({
        advertiserId, keywordId: kw.keyword_id, keyword: kw.keyword, adgroupId: kw.adgroup_id, adgroupName: kw.adgroup_name, campaignName: kw.campaign_name,
        device: form.device, targetRank: form.targetRank, maxBid: form.maxBid, maxChangeWon: form.maxChangeWon, enabled: true,
      });
      setForm(f => ({ ...f, keywordId: '' }));
      await load(advertiserId);
    } catch (err) {
      if (isPlanRequiredError(err)) { onPlanLocked(); return; }
      setError(err instanceof Error ? err.message : '저장하지 못했어요.');
    } finally { setSaving(false); }
  };
  const remove = async (t: NaverBidTarget) => {
    try { await aiActionsApi.deleteNaverBidTarget(advertiserId, t.keyword_id, t.device); await load(advertiserId); }
    catch (err) { setError(err instanceof Error ? err.message : '지우지 못했어요.'); }
  };
  const checkLiveRank = async () => {
    setLiveChecking(true); setError(''); setLiveMessage('');
    try {
      const r = await aiActionsApi.checkNaverLiveRank(advertiserId);
      setLiveMessage(`키워드 ${r.count}개의 실시간 순위를 확인하고 있어요. 약 ${Math.max(1, Math.ceil(r.estimatedSeconds / 60))}분 뒤에 자동으로 새로고침돼요.`);
      const id = advertiserId;
      window.setTimeout(() => { void load(id); setLiveMessage(''); }, (r.estimatedSeconds + 10) * 1000);
    } catch (err) {
      if (isPlanRequiredError(err)) { onPlanLocked(); return; }
      setError(err instanceof Error ? err.message : '실시간 순위를 확인하지 못했어요.');
    } finally { setLiveChecking(false); }
  };
  const suggest = async () => {
    setSuggesting(true); setError('');
    try { setSuggestions(await aiActionsApi.naverBidSuggestions(advertiserId)); }
    catch (err) {
      if (isPlanRequiredError(err)) { onPlanLocked(); return; }
      setError(err instanceof Error ? err.message : '제안을 계산하지 못했어요.');
    } finally { setSuggesting(false); }
  };

  return (
    <>
      <section className="card ops-card" style={{ marginBottom: 16 }}>
        <strong>네이버 순위 입찰 · 제안만</strong>
        <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
          키워드마다 목표 순위와 최대 입찰가를 정해 두면, 네이버 공식 API의 순위별 예상 입찰가와 어제 평균 노출순위로 제안 입찰가를 계산해요.
          지금은 제안만 보여주고 네이버 입찰가는 바꾸지 않아요. 예상 입찰가는 네이버의 추정치라 실제 순위와 다를 수 있어요.
        </div>
        <div className="ops-toolbar" style={{ marginTop: 12, flexWrap: 'wrap' }}>
          <select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
            <option value="">광고주를 골라 주세요</option>
            {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {advertiserId && <button className="btn secondary" onClick={() => void load(advertiserId)} disabled={loading}><RefreshCw size={15} /> 새로고침</button>}
          {advertiserId && targets.length > 0 && (
            <button className="btn primary" onClick={() => void suggest()} disabled={suggesting}><Play size={15} /> {suggesting ? '계산 중…' : '제안 계산'}</button>
          )}
          {advertiserId && canManage && targets.length > 0 && (
            <button className="btn secondary" onClick={() => void checkLiveRank()} disabled={liveChecking}><Search size={15} /> {liveChecking ? '시작 중…' : '실시간 순위 확인(참고)'}</button>
          )}
        </div>
        {liveMessage && <div className="db-settings-message" style={{ marginTop: 8, color: '#475569' }}>{liveMessage}</div>}
        {error && <div className="db-settings-message" style={{ marginTop: 8, color: '#dc2626' }}>{error}</div>}
      </section>

      {advertiserId && canManage && (
        <section className="card ops-card" style={{ marginBottom: 16 }}>
          <strong>키워드 목표 정하기</strong>
          <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>최근 14일 비용이 많은 키워드부터 보여요. PC는 1~10위, 모바일은 1~5위까지 정할 수 있어요.</div>
          {loading ? <div style={{ marginTop: 8, fontSize: 13, color: '#94a3b8' }}>불러오는 중…</div> : keywords.length === 0 ? (
            <div style={{ marginTop: 8, fontSize: 13, color: '#94a3b8' }}>최근 14일 수집된 네이버 키워드가 없어요. 네이버 검색광고 계정 연결과 수집을 확인해 주세요.</div>
          ) : (
            <div className="form-grid naver-bid-form">
              <label className="field-label naver-bid-keyword">키워드
                <select value={form.keywordId} onChange={e => setForm(f => ({ ...f, keywordId: e.target.value }))}>
                  <option value="">골라 주세요</option>
                  {keywords.map(k => <option key={k.keyword_id} value={k.keyword_id}>{k.keyword}{k.adgroup_name ? ` · ${k.adgroup_name}` : ''} ({won(Number(k.spend))})</option>)}
                </select>
              </label>
              <label className="field-label">기기
                <select value={form.device} onChange={e => { const device = e.target.value as NaverBidDevice; setForm(f => ({ ...f, device, targetRank: Math.min(f.targetRank, device === 'PC' ? 10 : 5) })); }}>
                  <option value="PC">PC</option><option value="MOBILE">모바일</option>
                </select>
              </label>
              <label className="field-label">목표 순위
                <input type="number" min={1} max={form.device === 'PC' ? 10 : 5} value={form.targetRank} onChange={e => setForm(f => ({ ...f, targetRank: Number(e.target.value) }))} />
              </label>
              <label className="field-label">최대 입찰가(원)
                <input type="number" min={70} step={10} value={form.maxBid} onChange={e => setForm(f => ({ ...f, maxBid: Number(e.target.value) }))} />
              </label>
              <label className="field-label">한 번에 바꿀 금액(원)
                <input type="number" min={10} step={10} value={form.maxChangeWon} onChange={e => setForm(f => ({ ...f, maxChangeWon: Number(e.target.value) }))} />
              </label>
              <button className="btn primary naver-bid-save" disabled={saving || !form.keywordId} onClick={() => void save()}>{saving ? '저장 중…' : '저장'}</button>
            </div>
          )}
        </section>
      )}

      {advertiserId && (
        <section className="card ops-card" style={{ padding: 0 }}>
          <div className="table-scroll">
            <table className="ops-table naver-bid-table">
              <thead><tr>
                <th>키워드</th><th>기기</th><th>목표 순위</th><th>실시간 순위(참고)</th><th>최대 입찰가</th><th>한 번에 바꿀 금액</th>
                {suggestions && <><th>어제 평균 순위</th><th>현재 입찰가</th><th>목표 순위 예상가</th><th>제안</th><th>이유</th></>}
                {canManage && <th />}
              </tr></thead>
              <tbody>
                {targets.length === 0 ? (
                  <tr className="naver-bid-empty"><td colSpan={12} style={{ textAlign: 'center', color: '#94a3b8', padding: 24 }}>아직 목표를 정한 키워드가 없어요.</td></tr>
                ) : targets.map(t => {
                  const s = suggestions?.items.find(i => i.keywordId === t.keyword_id && i.device === t.device);
                  return (
                    <tr key={`${t.keyword_id}-${t.device}`}>
                      <td className="naver-bid-kw">{t.keyword ?? t.keyword_id}<div style={{ fontSize: 12, color: '#94a3b8' }}>{[t.campaign_name, t.adgroup_name].filter(Boolean).join(' · ')}</div></td>
                      <td data-label="기기">{deviceLabel(t.device)}</td>
                      <td data-label="목표 순위">{t.target_rank}위</td>
                      <td data-label="실시간 순위(참고)"><LiveRankCell checks={liveRanks.filter(r => r.keyword_id === t.keyword_id && r.device === t.device)} /></td>
                      <td data-label="최대 입찰가">{won(t.max_bid)}</td>
                      <td data-label="한 번에 바꿀 금액">{t.max_change_won == null ? `±${t.max_change_pct}%` : `±${won(t.max_change_won)}`}</td>
                      {suggestions && (s ? (
                        <>
                          <td data-label="어제 평균 순위">{s.avgRank == null ? '-' : `${s.avgRank.toFixed(1)}위`}</td>
                          <td data-label="현재 입찰가">{won(s.currentBid)}{s.usesGroupBid && <div style={{ fontSize: 12, color: '#94a3b8' }}>광고그룹 입찰가 사용</div>}</td>
                          <td data-label="목표 순위 예상가">{won(s.estimateBid)}</td>
                          <td data-label="제안">
                            <Badge tone={BID_ACTION_LABEL[s.action].tone}>{BID_ACTION_LABEL[s.action].text}</Badge>
                            <div style={{ fontWeight: 600, marginTop: 2 }}>{won(s.suggestedBid)}</div>
                          </td>
                          <td className="naver-bid-reasons" data-label="이유" style={{ whiteSpace: 'normal', fontSize: 12, color: '#475569', minWidth: 220 }}>
                            {!s.found && <div style={{ color: '#dc2626' }}>네이버에서 이 키워드를 찾지 못했어요.</div>}
                            {s.keywordOff && <div>지금 꺼져 있는 키워드예요.</div>}
                            {s.reasons.map((r, i) => <div key={i}>{r}</div>)}
                          </td>
                        </>
                      ) : <td className="naver-bid-note" colSpan={5} style={{ color: '#94a3b8' }}>꺼 둔 목표라 계산하지 않았어요.</td>)}
                      {canManage && <td className="naver-bid-actions"><button className="btn sm secondary" aria-label="목표 지우기" onClick={() => void remove(t)}><Trash2 size={14} /></button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {targets.length > 0 && (
            <div style={{ padding: '10px 16px 0', fontSize: 12, color: '#64748b' }}>
              실시간 순위는 매일 {(liveSchedule?.hoursKst ?? [10, 14, 18]).join('·')}시 {liveSchedule?.minute ?? 20}분에 네이버 파워링크 광고 목록 화면에서 본 참고값이에요.
              서버 위치·시간·기기에 따라 실제로 보이는 순위와 다를 수 있고, 입찰가 계산이나 변경에는 쓰지 않아요.
            </div>
          )}
          {suggestions && (
            <div style={{ padding: '10px 16px', fontSize: 12, color: '#64748b' }}>
              {fmtTime(suggestions.checkedAt)}에 계산 · 평균 순위는 {suggestions.rankDate} 기준이에요. 입찰가는 바꾸지 않았어요.
              {suggestions.errors.map((e, i) => <div key={i} style={{ color: '#dc2626' }}>{e}</div>)}
            </div>
          )}
        </section>
      )}
    </>
  );
}

export function AiActionCenterPage({ tab }: { tab: Tab }) {
  const [locked, setLocked] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const draftFromState = (location.state as { ruleDraft?: RuleDraft } | null)?.ruleDraft ?? null;
  const onPlanLocked = useCallback(() => setLocked(true), []);
  // 규칙 편집 창을 한 번 연 뒤에는 새로고침해도 다시 열리지 않게 state를 비웁니다.
  const onDraftUsed = useCallback(() => navigate(location.pathname, { replace: true, state: null }), [navigate, location.pathname]);

  return (
    <div>
      <PageHeader title="AI 추천·조치" description="모든 광고주·매체를 한 번에 보고 CTR·CPC·소재 피로도·전환 기준으로 끄면 좋은 대상을 추천해요. 확인 후 바로 끄거나 매일 도는 규칙으로 만들 수 있어요." />
      {locked ? <PlanLock /> : (
        <>
          {tab === 'today' && <TodayTab onPlanLocked={onPlanLocked} onMakeRule={(thresholds, advertiserId) => navigate('/ai-actions/rules', { state: { ruleDraft: { name: '', advertiserId, config: emptyConfig(thresholds) } } })} />}
          {tab === 'rules' && <RulesTab draftFromToday={draftFromState} onDraftUsed={onDraftUsed} onPlanLocked={onPlanLocked} />}
          {tab === 'history' && <HistoryTab />}
          {tab === 'naver-bids' && <NaverBidsTab onPlanLocked={onPlanLocked} />}
        </>
      )}
    </div>
  );
}
