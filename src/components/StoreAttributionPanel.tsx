import { useEffect, useMemo, useState } from 'react';
import { Copy, Link2, RefreshCw } from 'lucide-react';
import { apiFetch } from '../hooks/useApi';
import type { StoreAttributionResponse } from '../hooks/useStoreAttribution';
import { MACRO_TEMPLATES, buildStoreLink, hasMacroTemplate, normalizeLandingUrl, splitCreativeId } from '../utils/storeLinks';

export type StoreLinkCreative = { id: string; name: string; campaignId?: string; campaignName?: string; media: string };

const MEDIA_LABEL: Record<string, string> = { meta: '메타', google: '구글', kakao: '카카오', naver: '네이버', youtube: '유튜브', daangn: '당근', danggeun: '당근' };
const mediaLabel = (m: string) => MEDIA_LABEL[m] || m;
const LANDING_KEY = (advertiserId: string) => `howtom-store-landing:${advertiserId}`;
const codeStyle = { display: 'block', padding: '8px 10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 12, wordBreak: 'break-all' as const, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const rowStyle = { display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' as const };

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const el = document.createElement('textarea'); el.value = text; document.body.appendChild(el); el.select();
      const ok = document.execCommand('copy'); document.body.removeChild(el); return ok;
    } catch { return false; }
  }
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle');
  return <button type="button" className="btn secondary" style={{ flexShrink: 0 }} onClick={async () => { setState((await copyText(text)) ? 'ok' : 'fail'); setTimeout(() => setState('idle'), 1500); }}>
    <Copy size={13} /> {state === 'ok' ? '복사됨' : state === 'fail' ? '복사 안 됨' : '복사'}
  </button>;
}

/**
 * 소재 분석 > 자사몰 추적 링크.
 * 메타·구글은 매크로 한 줄로 모든 소재에 소재 ID가 들어가고, 카카오 등은 소재별 고정 링크를 만듭니다.
 * GA4(utm_content)에서 그 소재 ID로 자사몰 주문·매출을 가져와 표에 나란히 보여 줍니다.
 */
export function StoreAttributionPanel({ advertiserName, creatives, data, error, loading, onReload }: {
  advertiserName: string;
  creatives: StoreLinkCreative[];
  data: StoreAttributionResponse | null;
  error: string;
  loading: boolean;
  onReload: (refresh?: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const adv = data?.advertisers.find(a => a.name === advertiserName) || null;
  const [landing, setLanding] = useState('');
  const [propertyInput, setPropertyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const fixedMedias = useMemo(() => [...new Set(creatives.map(c => c.media))].sort((a, b) => (hasMacroTemplate(a) ? 1 : 0) - (hasMacroTemplate(b) ? 1 : 0) || a.localeCompare(b)), [creatives]);
  const [media, setMedia] = useState('');
  useEffect(() => { setMedia(m => (fixedMedias.includes(m) ? m : fixedMedias[0] || '')); }, [fixedMedias]);
  useEffect(() => { setLanding(adv ? localStorage.getItem(LANDING_KEY(adv.id)) || '' : ''); setMessage(''); }, [adv?.id]);

  const landingOk = normalizeLandingUrl(landing);
  const saveLanding = (v: string) => { setLanding(v); if (adv) localStorage.setItem(LANDING_KEY(adv.id), v.trim()); };
  const matched = new Set(creatives.map(c => splitCreativeId(c.id).adId));
  const advRows = (data?.rows || []).filter(r => r.advertiserName === advertiserName);
  const unmatched = advRows.filter(r => !matched.has(r.adId)).slice(0, 5);
  const matchedCount = advRows.filter(r => matched.has(r.adId)).length;

  const connect = async () => {
    if (!adv) return;
    setBusy(true); setMessage('');
    try {
      await apiFetch('/store-attribution/ga4', { method: 'PUT', body: JSON.stringify({ advertiserId: adv.id, propertyId: propertyInput }) });
      setPropertyInput(''); setMessage('GA4를 연결했어요. 소재별 매출을 불러오는 중이에요.'); onReload(true);
    } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!adv || !window.confirm('소재 분석에서 이 광고주의 GA4 소재별 매출을 끌까요? 시트 데일리 보고에서 쓰는 GA4는 그대로 둬요.')) return;
    setBusy(true); setMessage('');
    try { await apiFetch(`/store-attribution/ga4?advertiserId=${encodeURIComponent(adv.id)}`, { method: 'DELETE' }); onReload(); }
    catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const linked = adv?.ga4 || null;
  const summary = !advertiserName ? '광고주를 고르면 링크를 만들 수 있어요'
    : linked ? `GA4 연결됨 · 소재와 맞은 값 ${matchedCount}개` : 'GA4 미연결';

  return <section className="card creative-analysis-panel">
    <div className="creative-panel-head" style={{ cursor: 'pointer' }} onClick={() => setOpen(o => !o)}>
      <div><h3 style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Link2 size={16} /> 자사몰 추적 링크 · 소재별 자사몰 매출</h3><p>{summary}</p></div>
      <button type="button" className="btn secondary" onClick={e => { e.stopPropagation(); setOpen(o => !o); }}>{open ? '접기' : '열기'}</button>
    </div>
    {open && <div style={{ display: 'grid', gap: 16 }}>
      {error && <p style={{ color: '#dc2626', fontSize: 13 }}>{error}</p>}
      {!advertiserName ? <p className="creative-analysis-empty">위에서 광고주를 하나 고르면 GA4 연결 상태와 소재별 링크가 보여요.</p> : !adv ? <p className="creative-analysis-empty">{loading ? '불러오는 중이에요.' : '이 광고주의 GA4 연결 정보를 찾지 못했어요.'}</p> : <>
        <div style={{ display: 'grid', gap: 6 }}>
          <b>1. GA4 연결</b>
          {linked ? <>
            <span style={{ fontSize: 13 }}>속성 {linked.propertyId} · 마지막으로 불러온 시각 {linked.lastSyncedAt ? new Date(linked.lastSyncedAt).toLocaleString('ko-KR') : '아직 없음'}{linked.sharedWithReport ? ' · 시트 데일리 보고와 같은 연결' : ''}</span>
            {linked.lastError && <span style={{ color: '#dc2626', fontSize: 13 }}>{linked.lastError}</span>}
            <small style={{ color: '#64748b' }}>{linked.note}. 매체가 보고하는 전환(뷰스루·다른 기기 구매 포함)을 대신하지 않고 나란히 보는 값이에요.</small>
            {data?.canEdit && <div style={rowStyle}>
              <button type="button" className="btn secondary" disabled={busy || loading} onClick={() => onReload(true)}><RefreshCw size={13} /> 지금 다시 불러오기</button>
              <button type="button" className="btn secondary" disabled={busy} onClick={disconnect}>소재 분석에서 끄기</button>
            </div>}
          </> : data?.canEdit ? <>
            {!data.configured ? <span style={{ fontSize: 13 }}>서버에 구글 서비스 계정이 아직 설정되지 않았어요.</span> : <>
              <span style={{ fontSize: 13 }}>GA4 관리 &gt; 속성 액세스 관리에 <b>{data.serviceAccountEmail}</b>을 뷰어로 추가한 뒤, 숫자로 된 속성 ID를 넣어 주세요. 시트 데일리 보고·KPI의 자사몰 매출에는 영향이 없어요.</span>
              <div style={rowStyle}>
                <input value={propertyInput} onChange={e => setPropertyInput(e.target.value)} placeholder="GA4 속성 ID (예: 123456789)" style={{ flex: '1 1 200px', minWidth: 0, height: 34 }} />
                <button type="button" className="btn primary" disabled={busy || !propertyInput.trim()} onClick={connect}>{busy ? '확인 중…' : 'GA4 연결'}</button>
              </div>
            </>}
          </> : <span style={{ fontSize: 13 }}>담당 매니저가 GA4를 연결하면 소재별 자사몰 매출이 보여요.</span>}
          {message && <span style={{ fontSize: 13 }}>{message}</span>}
        </div>

        <div style={{ display: 'grid', gap: 6 }}>
          <b>2. 자사몰 랜딩 주소</b>
          <input value={landing} onChange={e => saveLanding(e.target.value)} placeholder="https://자사몰주소/상품페이지" style={{ height: 34 }} />
          {landing && !landingOk && <small style={{ color: '#dc2626' }}>주소를 확인해 주세요 (https://로 시작하는 주소).</small>}
          <small style={{ color: '#64748b' }}>이 브라우저에만 저장돼요. 소재별 고정 링크를 만들 때 써요.</small>
        </div>

        <div style={{ display: 'grid', gap: 10 }}>
          <b>3. 메타·구글: 한 번만 넣으면 모든 소재에 소재 ID가 들어가요</b>
          {MACRO_TEMPLATES.map(t => <div key={t.channel} style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 13 }}><b>{t.label}</b> · {t.where}</span>
            <div style={rowStyle}><code style={{ ...codeStyle, flex: '1 1 240px' }}>{t.value}</code><CopyButton text={t.value} /></div>
            <small style={{ color: '#64748b' }}>{t.note}</small>
          </div>)}
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          <b>4. 소재별 고정 링크 (카카오 등)</b>
          {!fixedMedias.length ? <p className="creative-analysis-empty">이 기간에 소재 데이터가 없어요.</p> : <>
            <label style={{ fontSize: 13 }}>매체 <select value={media} onChange={e => setMedia(e.target.value)}>{fixedMedias.map(m => <option key={m} value={m}>{mediaLabel(m)}</option>)}</select></label>
            {hasMacroTemplate(media) && <small style={{ color: '#64748b' }}>이 매체는 3번 한 줄을 쓰는 게 편해요. 고정 링크도 같은 값으로 잡혀요.</small>}
            {!landingOk ? <small style={{ color: '#64748b' }}>2번에 자사몰 주소를 넣으면 소재마다 링크가 만들어져요.</small> :
              <div style={{ display: 'grid', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
                {creatives.filter(c => c.media === media).slice(0, 100).map(c => {
                  const { adId } = splitCreativeId(c.id);
                  const link = buildStoreLink(landingOk, { channel: media, campaignId: c.campaignId, adId });
                  return link ? <div key={c.id} style={{ display: 'grid', gap: 4 }}>
                    <span style={{ fontSize: 13 }}><b>{c.name || adId}</b>{c.campaignName ? ` · ${c.campaignName}` : ''}</span>
                    <div style={rowStyle}><code style={{ ...codeStyle, flex: '1 1 240px' }}>{link}</code><CopyButton text={link} /></div>
                  </div> : null;
                })}
              </div>}
          </>}
        </div>

        {linked && unmatched.length > 0 && <div style={{ display: 'grid', gap: 4 }}>
          <b>유니버스 소재와 맞지 않은 utm_content</b>
          <small style={{ color: '#64748b' }}>이 기간 소재 목록에 없는 값이에요. 예전 링크이거나 소재 ID가 아닌 값을 넣었을 수 있어요.</small>
          {unmatched.map(r => <span key={r.adId} style={{ fontSize: 13, wordBreak: 'break-all' }}>{r.adId} · 주문 {r.purchases.toLocaleString()} · 매출 ₩{Math.round(r.revenue).toLocaleString()}{r.sources.length ? ` · ${r.sources.join(', ')}` : ''}</span>)}
        </div>}
      </>}
    </div>}
  </section>;
}
