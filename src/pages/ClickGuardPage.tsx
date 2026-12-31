import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Play, RefreshCw, ShieldOff, ShieldPlus } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, type BadgeTone } from '../components/Badge';
import { MediaLogo } from '../components/MediaLogo';
import { PaidPlanLockedPage, CLICK_GUARD_PLAN_NOTICE } from '../features/paidPlan/PaidPlanNotice';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useOwnAdvertiser } from '../hooks/useOwnAdvertiser';
import { toastSaved, toastSaveError } from '../utils/saveToast';
import {
  clickGuardApi, clickGuardSnippet, isClickGuardPlanError,
  type ClickGuardBlock, type ClickGuardBlockStatus, type ClickGuardOverview, type ClickGuardSettings,
} from '../utils/clickGuardApi';

/**
 * 광고 운영 > 부정클릭차단
 * 광고주 랜딩 페이지에 추적 스크립트를 넣으면 광고로 들어온 방문만 기록하고, 5분마다 같은 IP·같은 기기의
 * 반복 클릭을 찾아 네이버 검색광고·구글 광고의 IP 노출 제외에 자동 등록합니다. Meta는 IP 차단을 지원하지 않습니다.
 * 광고주 계정은 구독 상품 '부정클릭차단'(월 10,000원)이 있어야 씁니다(서버가 402로 막습니다).
 */

const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const num = (n: number) => n.toLocaleString('ko-KR');

const STATUS_LABEL: Record<Exclude<ClickGuardBlockStatus, null>, { text: string; tone: BadgeTone }> = {
  blocked: { text: '차단됨', tone: 'success' },
  partial: { text: '일부 캠페인', tone: 'warning' },
  failed: { text: '실패', tone: 'danger' },
  skipped: { text: '연결 안 됨', tone: 'neutral' },
  released: { text: '해제됨', tone: 'neutral' },
};
function MediaStatus({ media, status }: { media: 'naver' | 'google'; status: ClickGuardBlockStatus }) {
  const s = status ? STATUS_LABEL[status] : STATUS_LABEL.skipped;
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><MediaLogo name={media} size={14} /><Badge tone={s.tone}>{s.text}</Badge></span>;
}

function SettingsPanel({ value, disabled, onSave }: { value: ClickGuardSettings; disabled: boolean; onSave: (next: ClickGuardSettings) => Promise<void> }) {
  const [v, setV] = useState(value);
  const [whitelist, setWhitelist] = useState(value.whitelistIps.join('\n'));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setV(value); setWhitelist(value.whitelistIps.join('\n')); }, [value]);
  const toggle = (key: 'enabled' | 'autoBlock' | 'blockNaver' | 'blockGoogle', label: string) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13 }}>
      <input type="checkbox" checked={v[key]} disabled={disabled} onChange={e => setV({ ...v, [key]: e.target.checked })} />{label}
    </label>
  );
  const field = (key: 'thresholdClicks' | 'windowHours' | 'blockDays' | 'retentionDays', label: string, min: number, max: number) => (
    <label className="field-label">{label}
      <input type="number" min={min} max={max} value={v[key]} disabled={disabled} onChange={e => setV({ ...v, [key]: Number(e.target.value) })} />
    </label>
  );
  const save = async () => {
    setSaving(true);
    try { await onSave({ ...v, whitelistIps: whitelist.split(/[\s,]+/).map(x => x.trim()).filter(Boolean) }); }
    finally { setSaving(false); }
  };
  return (
    <section className="card ops-card" style={{ marginBottom: 16 }}>
      <strong>차단 기준</strong>
      <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
        같은 IP나 같은 기기가 정한 시간 안에 정한 횟수 이상 광고를 누르면 의심 IP로 보고, 자동 차단이 켜져 있으면 네이버·구글에 바로 등록해요.
        휴대폰 통신사 IP는 여러 사람이 나눠 쓰기도 해서, 차단은 정한 기간이 지나면 자동으로 풀어요.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, marginTop: 12 }}>
        {toggle('enabled', '광고 클릭 수집')}
        {toggle('autoBlock', '의심 IP 자동 차단')}
        {toggle('blockNaver', '네이버 검색광고에 차단')}
        {toggle('blockGoogle', '구글 광고에 차단')}
      </div>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', marginTop: 12 }}>
        {field('thresholdClicks', '의심 클릭 횟수(회 이상)', 2, 50)}
        {field('windowHours', '판단 시간(시간)', 1, 168)}
        {field('blockDays', '차단 유지(일)', 1, 180)}
        {field('retentionDays', '클릭 기록 보관(일, 30~90)', 30, 90)}
      </div>
      <label className="field-label" style={{ marginTop: 8 }}>차단하지 않을 IP (사무실·광고주 매장 등, 줄마다 하나)
        <textarea rows={3} value={whitelist} disabled={disabled} onChange={e => setWhitelist(e.target.value)} placeholder="예: 211.234.10.20" />
      </label>
      {!disabled && <div style={{ marginTop: 10 }}><button className="btn primary" onClick={() => void save()} disabled={saving}>{saving ? '저장 중…' : '기준 저장'}</button></div>}
    </section>
  );
}

export function ClickGuardPage() {
  const [advertisersRaw] = useAdvertisers();
  const advertisers = useMemo(() => [...advertisersRaw].sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertisersRaw]);
  const own = useOwnAdvertiser(advertisers);
  const [advertiserId, setAdvertiserId] = useState('');
  useEffect(() => { if (own && !advertiserId) setAdvertiserId(String(own.id)); }, [own, advertiserId]);
  const [data, setData] = useState<ClickGuardOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [running, setRunning] = useState(false);
  const [manualIp, setManualIp] = useState('');
  const [busyId, setBusyId] = useState('');
  const [showReleased, setShowReleased] = useState(false);

  const load = useCallback(async (id: string) => {
    if (!id) { setData(null); return; }
    setLoading(true); setError('');
    try { setData(await clickGuardApi.overview(id)); setLocked(false); }
    catch (err) {
      if (isClickGuardPlanError(err)) { setLocked(true); return; }
      setError(err instanceof Error ? err.message : '불러오지 못했어요.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(advertiserId); }, [advertiserId, load]);

  const totals = useMemo(() => {
    const t = { naver: 0, google: 0, other: 0 };
    for (const r of data?.daily ?? []) t[(r.media === 'naver' || r.media === 'google') ? r.media : 'other'] += r.clicks;
    return t;
  }, [data]);
  const activeBlocks = (data?.blocks ?? []).filter(b => b.status === 'active');
  const visibleBlocks = (data?.blocks ?? []).filter(b => showReleased || b.status !== 'released');

  const saveSettings = async (next: ClickGuardSettings) => {
    try { await clickGuardApi.saveSettings(advertiserId, next); toastSaved('차단 기준을 저장했어요.'); await load(advertiserId); }
    catch (err) { toastSaveError(err); }
  };
  const runNow = async () => {
    setRunning(true); setError('');
    try {
      const { result } = await clickGuardApi.runNow(advertiserId);
      toastSaved(`의심 IP ${result.suspicious}개 확인 · 새로 차단 ${result.blocked}개${result.failed ? ` · 실패 ${result.failed}개` : ''}`);
      if (result.errors.length) setError(result.errors.join(' / '));
      await load(advertiserId);
    } catch (err) { setError(err instanceof Error ? err.message : '확인하지 못했어요.'); }
    finally { setRunning(false); }
  };
  const block = async (ip: string) => {
    setBusyId(ip); setError('');
    try {
      const { summary } = await clickGuardApi.block(advertiserId, ip);
      if (summary.blocked) toastSaved(`${ip} 차단을 등록했어요.`); else setError(summary.errors.join(' / ') || '네이버·구글 어디에도 등록하지 못했어요. 매체 연결을 확인해 주세요.');
      setManualIp('');
      await load(advertiserId);
    } catch (err) { setError(err instanceof Error ? err.message : '차단하지 못했어요.'); }
    finally { setBusyId(''); }
  };
  const release = async (b: ClickGuardBlock) => {
    setBusyId(b.id); setError('');
    try {
      const { errors } = await clickGuardApi.release(advertiserId, b.id);
      if (errors.length) setError(errors.join(' / ')); else toastSaved(`${b.ip} 차단을 풀었어요.`);
      await load(advertiserId);
    } catch (err) { setError(err instanceof Error ? err.message : '해제하지 못했어요.'); }
    finally { setBusyId(''); }
  };
  const copySnippet = async () => {
    if (!data) return;
    try { await navigator.clipboard.writeText(clickGuardSnippet(data.siteKey)); toastSaved('설치 코드를 복사했어요.'); }
    catch { setError('복사하지 못했어요. 코드를 직접 선택해 복사해 주세요.'); }
  };

  return (
    <div>
      <PageHeader
        title="부정클릭차단"
        description="네이버 검색광고·구글 광고에서 같은 IP·같은 기기의 반복 클릭을 찾아 의심 IP를 자동으로 노출 제외에 등록해요. Meta 광고는 IP 차단을 지원하지 않아 대상이 아니에요."
      />
      <section className="card ops-card" style={{ marginBottom: 16 }}>
        <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
          <select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
            <option value="">광고주를 골라 주세요</option>
            {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {advertiserId && !locked && <button className="btn secondary" onClick={() => void load(advertiserId)} disabled={loading}><RefreshCw size={15} /> 새로고침</button>}
          {data?.canManage && <button className="btn primary" onClick={() => void runNow()} disabled={running}><Play size={15} /> {running ? '확인 중…' : '지금 확인'}</button>}
          {data && <span style={{ fontSize: 12, color: '#64748b' }}>마지막 자동 확인 {fmtTime(data.lastRunAt)} · 5분마다 확인</span>}
        </div>
        {error && <div className="db-settings-message" style={{ marginTop: 8, color: '#dc2626' }}>{error}</div>}
      </section>

      {locked && <PaidPlanLockedPage title={CLICK_GUARD_PLAN_NOTICE.title} body={CLICK_GUARD_PLAN_NOTICE.body} showFeatures={false} />}
      {!advertiserId && !locked && <section className="card ops-card" style={{ color: '#64748b', fontSize: 13 }}>광고주를 고르면 의심 클릭 현황과 차단 내역이 보여요.</section>}
      {loading && !data && <section className="card ops-card" style={{ color: '#94a3b8', fontSize: 13 }}>불러오는 중…</section>}

      {data && !locked && (
        <>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', marginBottom: 16 }}>
            <section className="card ops-card"><small style={{ color: '#64748b' }}>최근 14일 광고 클릭</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(totals.naver + totals.google + totals.other)}</div>
              <div style={{ display: 'flex', gap: 10, fontSize: 12, color: '#64748b', marginTop: 4 }}><span><MediaLogo name="naver" size={12} /> {num(totals.naver)}</span><span><MediaLogo name="google" size={12} /> {num(totals.google)}</span></div></section>
            <section className="card ops-card"><small style={{ color: '#64748b' }}>지금 의심 IP</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(data.suspects.filter(s => s.overThreshold).length)}</div><div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>최근 {data.settings.windowHours}시간 · {data.settings.thresholdClicks}회 이상</div></section>
            <section className="card ops-card"><small style={{ color: '#64748b' }}>차단 중인 IP</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(activeBlocks.length)}</div><div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>{data.settings.blockDays}일 뒤 자동 해제</div></section>
            <section className="card ops-card"><small style={{ color: '#64748b' }}>매체 연결</small>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6, fontSize: 13 }}>
                <span><MediaLogo name="naver" size={14} /> 네이버 검색광고 {data.connections.naver ? <Badge tone="success">연결됨</Badge> : <Badge tone="warning">연결 필요</Badge>}</span>
                <span><MediaLogo name="google" size={14} /> 구글 광고 {data.connections.google ? <Badge tone="success">연결됨</Badge> : <Badge tone="warning">연결 필요</Badge>}</span>
              </div></section>
          </div>

          <section className="card ops-card" style={{ marginBottom: 16 }}>
            <strong>랜딩 페이지에 설치 코드 넣기</strong>
            <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
              광고가 연결된 홈페이지·랜딩 페이지의 &lt;head&gt; 안에 아래 코드를 한 번 넣어 주세요. 광고로 들어온 방문(주소에 네이버·구글 광고 값이 붙은 경우)만 기록하고,
              일반 방문은 아무것도 보내지 않아요. 구글 광고는 '자동 태그 추가'가 켜져 있어야 해요.
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'stretch' }}>
              <code style={{ flex: 1, background: '#0f172a', color: '#e2e8f0', padding: '10px 12px', borderRadius: 8, fontSize: 12, wordBreak: 'break-all' }}>{clickGuardSnippet(data.siteKey)}</code>
              <button className="btn secondary" onClick={() => void copySnippet()}><Copy size={15} /> 복사</button>
            </div>
            {!data.subscribed && <div style={{ fontSize: 12, color: '#b45309', marginTop: 8 }}>이 광고주는 아직 '부정클릭차단' 구독이 없어요. 광고주 &gt; 계약·구독에서 상품을 적용할 수 있어요.</div>}
          </section>

          <SettingsPanel value={data.settings} disabled={!data.canManage} onSave={saveSettings} />

          <section className="card ops-card" style={{ marginBottom: 16 }}>
            <strong>의심 클릭 현황 (최근 {data.settings.windowHours}시간, 2회 이상 클릭한 IP)</strong>
            {data.suspects.length === 0 ? (
              <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 8 }}>반복 클릭한 IP가 없어요. 설치 코드를 넣은 뒤 광고 클릭이 들어오면 여기에 보여요.</div>
            ) : (
              <div style={{ overflowX: 'auto', marginTop: 8 }}>
                <table className="data-table">
                  <thead><tr><th>IP</th><th>매체</th><th style={{ textAlign: 'right' }}>클릭</th><th style={{ textAlign: 'right' }}>기기</th><th>최근 키워드</th><th>마지막 클릭</th><th>상태</th>{data.canManage && <th />}</tr></thead>
                  <tbody>
                    {data.suspects.map(s => (
                      <tr key={s.ip}>
                        <td><code>{s.ip}</code>{s.mobile && <small style={{ color: '#64748b' }}> · 모바일</small>}</td>
                        <td>{s.media.map(m => <MediaLogo key={m} name={m} size={14} style={{ marginRight: 3 }} />)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: s.overThreshold ? '#dc2626' : undefined }}>{num(s.clicks)}</td>
                        <td style={{ textAlign: 'right' }}>{num(s.devices)}</td>
                        <td>{s.keyword || '-'}</td>
                        <td>{fmtTime(s.last_at)}</td>
                        <td>{s.blocked ? <Badge tone="success">차단 중</Badge> : s.overThreshold ? <Badge tone="danger">의심</Badge> : <Badge>관찰</Badge>}</td>
                        {data.canManage && <td>{!s.blocked && <button className="btn secondary sm" disabled={busyId === s.ip} onClick={() => void block(s.ip)}><ShieldPlus size={14} /> 차단</button>}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card ops-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <strong>차단 내역</strong>
              <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={showReleased} onChange={e => setShowReleased(e.target.checked)} />해제된 기록도 보기</label>
            </div>
            {data.canManage && (
              <div className="ops-toolbar" style={{ marginTop: 8 }}>
                <input value={manualIp} onChange={e => setManualIp(e.target.value)} placeholder="직접 차단할 IP (예: 1.2.3.4)" style={{ maxWidth: 240 }} />
                <button className="btn secondary" disabled={!manualIp.trim() || busyId === manualIp.trim()} onClick={() => void block(manualIp.trim())}><ShieldPlus size={15} /> 직접 차단</button>
              </div>
            )}
            {visibleBlocks.length === 0 ? (
              <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 8 }}>차단한 IP가 없어요.</div>
            ) : (
              <div style={{ overflowX: 'auto', marginTop: 8 }}>
                <table className="data-table">
                  <thead><tr><th>IP</th><th>이유</th><th>네이버</th><th>구글</th><th>차단일</th><th>자동 해제</th>{data.canManage && <th />}</tr></thead>
                  <tbody>
                    {visibleBlocks.map(b => (
                      <tr key={b.id} style={b.status === 'released' ? { opacity: 0.6 } : undefined}>
                        <td><code>{b.ip}</code><small style={{ color: '#64748b' }}> · {b.source === 'manual' ? '직접' : '자동'}</small>{b.status === 'failed' && <> <Badge tone="danger">등록 실패</Badge></>}</td>
                        <td>{b.reason || '-'}{b.last_error && <small style={{ display: 'block', color: '#dc2626' }}>{b.last_error}</small>}</td>
                        <td><MediaStatus media="naver" status={b.naver_status} /></td>
                        <td><MediaStatus media="google" status={b.google_status} /></td>
                        <td>{fmtTime(b.created_at)}</td>
                        <td>{b.status === 'released' ? `해제 ${fmtTime(b.released_at)}` : b.status === 'failed' ? '다음 확인 때 다시 시도' : fmtTime(b.expires_at)}</td>
                        {data.canManage && <td>{b.status === 'active' && <button className="btn secondary sm" disabled={busyId === b.id} onClick={() => void release(b)}><ShieldOff size={14} /> 해제</button>}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
