import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../hooks/useApi';

/**
 * 캠페인 관리 > 캠페인 만들기 (네이버 파워링크).
 * 입력 → 미리보기(서버 검사, 네이버에는 아무것도 안 만듦) → "OFF로 만들기" 순서입니다.
 * 새로 만드는 것 중 가장 위 단계는 서버가 항상 OFF로 만듭니다(lib/naverCampaignCreate.mjs).
 */
type Mode = 'new-campaign' | 'new-adgroup' | 'add-to-adgroup';
type AdType = '' | 'text' | 'rsa';
type Option = { id: string; name: string; on?: boolean; url?: string };
type Options = { channels: Option[]; campaigns: Option[]; adgroups: Option[] };
type Summary = {
  mode: Mode; offLevel: 'campaign' | 'adgroup' | 'items';
  campaign: { isNew: boolean; name: string; dailyBudget?: number; on?: boolean } | null;
  adgroup: { isNew: boolean; name: string; bidAmt: number; channelName: string; siteUrl: string; on?: boolean } | null;
  keywordCount: number; keywordSample: { keyword: string; bidAmt: number | null }[]; keywordsWithOwnBid: number;
  ad: { type: 'TEXT_45' | 'RSA_AD'; headline?: string; description?: string; headlines?: string[]; descriptions?: string[]; finalUrl: string } | null;
};
type Preview = { ok: boolean; errors: string[]; warnings: string[]; summary: Summary | null; planHash: string | null };
type Result = { ok: boolean; stoppedAt: string | null; steps: { step: string; ok: boolean; message: string }[]; created: { campaignId: string | null; adgroupId: string | null; keywordCount: number; adId: string | null }; failedKeywords: { keyword: string; reason: string }[] };

const MODES: { key: Mode; label: string }[] = [
  { key: 'new-campaign', label: '새 캠페인' },
  { key: 'new-adgroup', label: '기존 캠페인에 새 그룹' },
  { key: 'add-to-adgroup', label: '기존 그룹에 추가' },
];
const OFF_TEXT: Record<Summary['offLevel'], string> = {
  campaign: '캠페인을 OFF로 만들어요. 캠페인 관리에서 켜면 광고가 나가요.',
  adgroup: '새 광고그룹을 OFF로 만들어요. 캠페인 안 세트(광고그룹) 화면에서 켜면 광고가 나가요.',
  items: '추가하는 키워드와 소재를 각각 OFF로 만들어요. 네이버 광고관리에서 켜면 광고가 나가요.',
};
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

export function NaverCampaignCreateModal({ advertisers, defaultAdvertiserId, onClose, onCreated }: {
  advertisers: { id: string | number; name: string }[];
  defaultAdvertiserId?: string;
  onClose: () => void;
  onCreated: (info: { campaignCreated: boolean }) => void;
}) {
  const [advertiserId, setAdvertiserId] = useState(defaultAdvertiserId || '');
  const [options, setOptions] = useState<Options | null>(null);
  const [optionsError, setOptionsError] = useState('');
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [form, setForm] = useState({
    mode: 'new-campaign' as Mode, campaignName: '', dailyBudget: '', campaignId: '', adgroupName: '', groupBid: '', channelId: '', adgroupId: '',
    keywords: '', adType: 'text' as AdType, landingUrl: '', headline: '', description: '', headlines: '', descriptions: '',
  });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const set = (patch: Partial<typeof form>) => { setForm(f => ({ ...f, ...patch })); setPreview(null); setError(''); };

  // 광고주를 고르면 그 계정의 사이트(비즈채널)·캠페인을 불러옵니다.
  useEffect(() => {
    if (!advertiserId) { setOptions(null); return; }
    let alive = true;
    setLoadingOptions(true); setOptionsError(''); setOptions(null);
    apiFetch<Options>(`/campaigns/create/naver/options?advertiserId=${encodeURIComponent(advertiserId)}`)
      .then(d => { if (!alive) return; setOptions({ channels: d.channels || [], campaigns: d.campaigns || [], adgroups: [] }); setForm(f => ({ ...f, campaignId: '', adgroupId: '', channelId: d.channels?.length === 1 ? d.channels[0].id : '' })); })
      .catch(e => { if (alive) setOptionsError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (alive) setLoadingOptions(false); });
    return () => { alive = false; };
  }, [advertiserId]);

  // 기존 캠페인을 고르면 그 아래 광고그룹을 불러옵니다.
  useEffect(() => {
    if (!advertiserId || !form.campaignId || form.mode === 'new-campaign') return;
    let alive = true;
    apiFetch<Options>(`/campaigns/create/naver/options?advertiserId=${encodeURIComponent(advertiserId)}&campaignId=${encodeURIComponent(form.campaignId)}`)
      .then(d => { if (alive) setOptions(o => o ? { ...o, adgroups: d.adgroups || [] } : o); })
      .catch(() => { if (alive) setOptions(o => o ? { ...o, adgroups: [] } : o); });
    return () => { alive = false; };
  }, [advertiserId, form.campaignId, form.mode]);

  const keywordLines = useMemo(() => form.keywords.split(/\r?\n/).filter(l => l.trim()).length, [form.keywords]);
  const selectedChannel = options?.channels.find(c => c.id === form.channelId);
  const newGroup = form.mode !== 'add-to-adgroup';

  const payload = () => ({ advertiserId, input: form });
  const runPreview = async () => {
    setBusy(true); setError('');
    try {
      const p = await apiFetch<Preview>('/campaigns/create/naver/preview', { method: 'POST', body: JSON.stringify(payload()) });
      setPreview(p);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const runCreate = async () => {
    if (!preview?.planHash) return;
    setBusy(true); setError('');
    try {
      const r = await apiFetch<Result>('/campaigns/create/naver', { method: 'POST', body: JSON.stringify({ ...payload(), confirm: true, planHash: preview.planHash }) });
      setResult(r);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const close = () => {
    if (result) onCreated({ campaignCreated: Boolean(result.created.campaignId) });
    onClose();
  };

  const s = preview?.summary;
  return <div className="modal-backdrop" onClick={busy ? undefined : close}>
    <div className="modal-card ncc-modal" role="dialog" aria-modal="true" aria-label="네이버 캠페인 만들기" onClick={e => e.stopPropagation()}>
      <div className="modal-head"><div><div className="modal-title">캠페인 만들기 · 네이버 파워링크</div><p className="muted-text ncc-lead">실제 네이버 계정에 만들어요. 새로 만드는 건 항상 꺼진 상태(OFF)로 만들어져서, 켜기 전에는 광고비가 나가지 않아요.</p></div><button type="button" className="icon-btn" aria-label="닫기" onClick={close} disabled={busy}><X size={20} /></button></div>

      {result ? <div className="ncc-result">
        <p className={`ncc-banner ${result.ok ? 'is-ok' : 'is-warn'}`}>{result.ok ? '다 만들었어요. 모두 꺼진 상태예요.' : result.stoppedAt ? '중간에 멈췄어요. 아래 내용을 확인해 주세요.' : '만들었지만 일부 키워드는 만들지 못했어요.'}</p>
        <ul className="ncc-steps">{result.steps.map((st, i) => <li key={i} className={st.ok ? 'is-ok' : 'is-fail'}>{st.message}</li>)}</ul>
        {result.failedKeywords.length > 0 && <details className="ncc-details"><summary>만들지 못한 키워드 {result.failedKeywords.length}개</summary><ul>{result.failedKeywords.slice(0, 100).map((f, i) => <li key={i}><b>{f.keyword}</b> {f.reason}</li>)}</ul></details>}
        {result.created.campaignId && <p className="muted-text">새 캠페인은 꺼져 있어서, 목록에서 보려면 "꺼진 캠페인도 보기"가 켜져 있어야 해요. 닫으면 자동으로 켜 드려요.</p>}
        <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={close}>닫기</button></div>
      </div> : preview?.ok && s ? <div className="ncc-preview">
        <p className="ncc-banner is-off">{OFF_TEXT[s.offLevel]}</p>
        <dl className="ncc-summary">
          <dt>광고주</dt><dd>{advertisers.find(a => String(a.id) === advertiserId)?.name || advertiserId}</dd>
          <dt>캠페인</dt><dd>{s.campaign?.isNew ? <>새로 만들기 · <b>{s.campaign.name}</b> · 하루 예산 {won(s.campaign.dailyBudget || 0)} · 균등 배분</> : <>{s.campaign?.name} <span className="muted-text">({s.campaign?.on ? '켜져 있음' : '꺼져 있음'})</span></>}</dd>
          <dt>광고그룹</dt><dd>{s.adgroup?.isNew ? <>새로 만들기 · <b>{s.adgroup.name}</b> · 기본 입찰가 {won(s.adgroup.bidAmt)} · {s.adgroup.channelName}</> : <>{s.adgroup?.name} <span className="muted-text">({s.adgroup?.on ? '켜져 있음' : '꺼져 있음'})</span></>}</dd>
          <dt>키워드</dt><dd>{s.keywordCount ? <>{s.keywordCount.toLocaleString('ko-KR')}개{s.keywordsWithOwnBid ? ` (입찰가 따로 정한 키워드 ${s.keywordsWithOwnBid}개)` : ' (그룹 입찰가 사용)'}<div className="ncc-chips">{s.keywordSample.map(k => <span key={k.keyword}>{k.keyword}{k.bidAmt !== null ? ` · ${won(k.bidAmt)}` : ''}</span>)}{s.keywordCount > s.keywordSample.length && <span>외 {(s.keywordCount - s.keywordSample.length).toLocaleString('ko-KR')}개</span>}</div></> : '없음'}</dd>
          <dt>소재</dt><dd>{s.ad ? s.ad.type === 'TEXT_45' ? <>기본형 · <b>{s.ad.headline}</b><br />{s.ad.description}<br /><span className="muted-text">{s.ad.finalUrl}</span></> : <>반응형 · 제목 {s.ad.headlines?.length}개 · 설명 {s.ad.descriptions?.length}개<br /><span className="muted-text">{s.ad.finalUrl}</span></> : '없음'}</dd>
        </dl>
        {preview.warnings.length > 0 && <ul className="ncc-warnings">{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
        {error && <p className="ncc-error">{error}</p>}
        <div className="modal-actions"><button type="button" className="btn" onClick={() => setPreview(null)} disabled={busy}>고치기</button><button type="button" className="btn btn-primary" data-no-action-modal onClick={runCreate} disabled={busy}>{busy ? '만드는 중…' : '네이버에 OFF로 만들기'}</button></div>
      </div> : <form className="ncc-form" onSubmit={e => { e.preventDefault(); runPreview(); }}>
        <label className="ncc-field"><span>광고주</span><select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}><option value="">광고주를 골라 주세요</option>{advertisers.map(a => <option key={a.id} value={String(a.id)}>{a.name}</option>)}</select></label>
        {loadingOptions && <p className="muted-text">네이버 계정 정보를 불러오는 중…</p>}
        {optionsError && <p className="ncc-error">{optionsError}</p>}
        {options && <>
          <div className="ncc-field"><span>만들 방법</span><div className="cm-seg ncc-seg">{MODES.map(m => <button type="button" key={m.key} aria-pressed={form.mode === m.key} onClick={() => set({ mode: m.key, campaignId: '', adgroupId: '' })}>{m.label}</button>)}</div></div>

          {form.mode === 'new-campaign' ? <div className="ncc-grid">
            <label className="ncc-field"><span>캠페인 이름</span><input value={form.campaignName} maxLength={50} onChange={e => set({ campaignName: e.target.value })} placeholder="예: 겨울 사과 선물" /></label>
            <label className="ncc-field"><span>하루 예산(원)</span><input inputMode="numeric" value={form.dailyBudget} onChange={e => set({ dailyBudget: e.target.value })} placeholder="예: 30000" /></label>
          </div> : <label className="ncc-field"><span>캠페인</span><select value={form.campaignId} onChange={e => set({ campaignId: e.target.value, adgroupId: '' })}><option value="">캠페인을 골라 주세요</option>{options.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}{c.on ? '' : ' (꺼짐)'}</option>)}</select></label>}

          {form.mode === 'add-to-adgroup' && <label className="ncc-field"><span>광고그룹</span><select value={form.adgroupId} disabled={!form.campaignId} onChange={e => set({ adgroupId: e.target.value })}><option value="">{form.campaignId ? '광고그룹을 골라 주세요' : '캠페인을 먼저 골라 주세요'}</option>{options.adgroups.map(g => <option key={g.id} value={g.id}>{g.name}{g.on ? '' : ' (꺼짐)'}</option>)}</select></label>}

          {newGroup && <>
            <div className="ncc-grid">
              <label className="ncc-field"><span>광고그룹 이름</span><input value={form.adgroupName} maxLength={50} onChange={e => set({ adgroupName: e.target.value })} placeholder="예: 사과 선물세트" /></label>
              <label className="ncc-field"><span>기본 입찰가(원)</span><input inputMode="numeric" value={form.groupBid} onChange={e => set({ groupBid: e.target.value })} placeholder="70~100,000" /></label>
            </div>
            <label className="ncc-field"><span>광고할 사이트(비즈채널)</span><select value={form.channelId} onChange={e => set({ channelId: e.target.value })}><option value="">사이트를 골라 주세요</option>{options.channels.map(c => <option key={c.id} value={c.id}>{c.name}{c.url && c.url !== c.name ? ` · ${c.url}` : ''}</option>)}</select>{options.channels.length === 0 && <small className="ncc-hint">등록된 사이트가 없어요. 네이버 광고관리 &gt; 비즈채널에서 먼저 등록해 주세요.</small>}</label>
          </>}

          <label className="ncc-field"><span>키워드 <small>{keywordLines ? `${keywordLines.toLocaleString('ko-KR')}줄` : ''}</small></span>
            <textarea rows={6} value={form.keywords} onChange={e => set({ keywords: e.target.value })} placeholder={'한 줄에 하나씩 넣어 주세요.\n입찰가를 따로 정하려면 "키워드, 500"처럼 쓰거나\n시트에서 키워드·입찰가 두 칸을 그대로 복사해 붙여넣으세요.'} />
            <small className="ncc-hint">입찰가를 안 쓰면 그룹 기본 입찰가를 써요. 한 번에 1,000개까지.</small></label>

          <div className="ncc-field"><span>소재</span><div className="cm-seg ncc-seg">{([['text', '기본형'], ['rsa', '반응형'], ['', '나중에']] as [AdType, string][]).map(([k, l]) => <button type="button" key={l} aria-pressed={form.adType === k} onClick={() => set({ adType: k })}>{l}</button>)}</div></div>
          {form.adType && <>
            <label className="ncc-field"><span>연결 주소(랜딩 URL)</span><input value={form.landingUrl} onChange={e => set({ landingUrl: e.target.value })} placeholder={selectedChannel?.url || 'https://'} /><small className="ncc-hint">비워 두면 사이트 주소로 연결해요. 사이트와 같은 도메인이어야 해요.</small></label>
            {form.adType === 'text' ? <>
              <label className="ncc-field"><span>제목 <small>{form.headline.trim().length}/15</small></span><input value={form.headline} onChange={e => set({ headline: e.target.value })} /></label>
              <label className="ncc-field"><span>설명 <small>{form.description.trim().length}/45</small></span><textarea rows={2} value={form.description} onChange={e => set({ description: e.target.value })} /></label>
            </> : <>
              <label className="ncc-field"><span>제목 3~15개 <small>{form.headlines.split(/\r?\n/).filter(l => l.trim()).length}개 · 한 줄에 하나, 15자까지</small></span><textarea rows={4} value={form.headlines} onChange={e => set({ headlines: e.target.value })} /></label>
              <label className="ncc-field"><span>설명 2~4개 <small>{form.descriptions.split(/\r?\n/).filter(l => l.trim()).length}개 · 한 줄에 하나, 20~45자</small></span><textarea rows={3} value={form.descriptions} onChange={e => set({ descriptions: e.target.value })} /></label>
            </>}
          </>}

          {preview && !preview.ok && <ul className="ncc-errors">{preview.errors.map((m, i) => <li key={i}>{m}</li>)}</ul>}
          {error && <p className="ncc-error">{error}</p>}
          <div className="modal-actions"><button type="button" className="btn" onClick={close} disabled={busy}>취소</button><button type="submit" className="btn btn-primary" disabled={busy || !advertiserId}>{busy ? '확인하는 중…' : '미리보기'}</button></div>
        </>}
        {!options && <div className="modal-actions"><button type="button" className="btn" onClick={close}>취소</button></div>}
      </form>}
    </div>
  </div>;
}
