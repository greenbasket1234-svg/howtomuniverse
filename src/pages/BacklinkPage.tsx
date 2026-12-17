import { useCallback, useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { CheckCircle2, Copy, ExternalLink, ImagePlus, Link2, Pause, Pencil, Play, Plus, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, type BadgeTone } from '../components/Badge';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { toastSaved, toastSaveError } from '../utils/saveToast';
import {
  backlinkApi, compressImage, fetchBacklinkImage, MANUAL_PLATFORM_LABEL,
  type BacklinkChannel, type BacklinkChannelInput, type BacklinkImage, type BacklinkJob, type BacklinkPost, type BacklinkPostStatus,
} from '../utils/backlinkApi';

/**
 * 플러스 서비스 > 백링크 자동화 (회사 직원 전용, 2026-12-18)
 * 광고주 URL·키워드·이미지로 AI가 채널마다 다른 글을 쓰고, 우리 소유 채널에 며칠 간격으로 나눠 올립니다.
 * 워드프레스는 자동 발행, 네이버 블로그·티스토리 같은 수동 채널은 글을 복사해 직접 올린 뒤 주소를 입력합니다.
 * 발행한 글은 7일마다 광고주 링크가 살아 있는지 확인합니다.
 */

const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const errMsg = (e: unknown) => (e instanceof Error ? e.message : '요청을 처리하지 못했어요.');

const POST_STATUS: Record<BacklinkPostStatus, { text: string; tone: BadgeTone }> = {
  queued: { text: '글 작성 대기', tone: 'neutral' },
  generating: { text: '글 작성 중', tone: 'accent' },
  review: { text: '검토 필요', tone: 'warning' },
  scheduled: { text: '발행 예약', tone: 'accent' },
  publishing: { text: '발행 중', tone: 'accent' },
  published: { text: '발행 완료', tone: 'success' },
  failed: { text: '실패', tone: 'danger' },
  canceled: { text: '취소', tone: 'neutral' },
};
const LINK_STATUS: Record<string, { text: string; tone: BadgeTone }> = {
  ok: { text: '링크 정상', tone: 'success' },
  missing: { text: '링크 없음', tone: 'danger' },
  error: { text: '확인 실패', tone: 'warning' },
};

function channelLabel(c: { kind: string; platform: string | null }) {
  return c.kind === 'wordpress' ? '워드프레스 (자동)' : `${MANUAL_PLATFORM_LABEL[c.platform || 'other'] || '기타'} (수동)`;
}

/* ───────────────────────── 채널 관리 ───────────────────────── */
const EMPTY_CHANNEL: BacklinkChannelInput = { name: '', kind: 'wordpress', platform: 'naver_blog', siteUrl: '', wpUsername: '', wpAppPassword: '', wpCategoryId: null, enabled: true, notes: '' };

function ChannelForm({ initial, editingId, onDone, onCancel }: { initial: BacklinkChannelInput; editingId: string | null; onDone: () => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<BacklinkChannelInput>) => setV(prev => ({ ...prev, ...patch }));
  const save = async () => {
    setSaving(true); setError('');
    try {
      const body = { ...v, wpCategoryId: v.wpCategoryId || null };
      if (editingId) await backlinkApi.updateChannel(editingId, body); else await backlinkApi.createChannel(body);
      toastSaved(editingId ? '채널을 고쳤어요.' : '채널을 등록했어요.');
      onDone();
    } catch (e) { setError(errMsg(e)); }
    finally { setSaving(false); }
  };
  const wp = v.kind === 'wordpress';
  return (
    <section className="card ops-card" style={{ marginBottom: 16 }}>
      <strong>{editingId ? '채널 고치기' : '채널 등록'}</strong>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 10 }}>
        {!editingId && (
          <label className="field-label">종류
            <select value={v.kind} onChange={e => set({ kind: e.target.value as 'wordpress' | 'manual' })}>
              <option value="wordpress">워드프레스 (자동 발행)</option>
              <option value="manual">수동 채널 (네이버 블로그·티스토리 등)</option>
            </select>
          </label>
        )}
        <label className="field-label">채널 이름
          <input value={v.name} onChange={e => set({ name: e.target.value })} placeholder={wp ? '예: 건강정보 매거진' : '예: 하우투엠 네이버 블로그 1'} />
        </label>
        {!wp && (
          <label className="field-label">플랫폼
            <select value={v.platform} onChange={e => set({ platform: e.target.value })}>
              {Object.entries(MANUAL_PLATFORM_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
        )}
        <label className="field-label">{wp ? '사이트 주소' : '블로그 주소 (선택)'}
          <input value={v.siteUrl || ''} onChange={e => set({ siteUrl: e.target.value })} placeholder="https://" />
        </label>
        {wp && (
          <>
            <label className="field-label">워드프레스 아이디
              <input value={v.wpUsername || ''} onChange={e => set({ wpUsername: e.target.value })} autoComplete="off" />
            </label>
            <label className="field-label">응용 프로그램 비밀번호 {editingId && <small style={{ color: '#64748b' }}>(바꿀 때만 입력)</small>}
              <input type="password" value={v.wpAppPassword || ''} onChange={e => set({ wpAppPassword: e.target.value })} autoComplete="new-password" placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" />
            </label>
            <label className="field-label">카테고리 ID (선택)
              <input type="number" min={1} value={v.wpCategoryId ?? ''} onChange={e => set({ wpCategoryId: e.target.value ? Number(e.target.value) : null })} />
            </label>
          </>
        )}
        <label className="field-label">메모 (선택)
          <input value={v.notes || ''} onChange={e => set({ notes: e.target.value })} placeholder="예: 의료·건강 주제 위주" />
        </label>
      </div>
      {wp && (
        <div style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
          워드프레스 관리자 &gt; 사용자 &gt; 프로필 맨 아래 '응용 프로그램 비밀번호'에서 새로 만든 값을 넣어 주세요. 로그인 비밀번호는 넣지 마세요. 저장하면 바로 연결을 확인해요.
        </div>
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginTop: 10 }}>
        <input type="checkbox" checked={v.enabled !== false} onChange={e => set({ enabled: e.target.checked })} />사용 (끄면 새 작업에서 고를 수 없고 자동 발행도 멈춰요)
      </label>
      {error && <div style={{ color: '#dc2626', fontSize: 13, marginTop: 8 }}>{error}</div>}
      <div className="ops-toolbar" style={{ marginTop: 10 }}>
        <button className="btn primary" disabled={saving} onClick={() => void save()}>{saving ? '저장 중…' : '저장'}</button>
        <button className="btn secondary" onClick={onCancel}>닫기</button>
      </div>
    </section>
  );
}

function ChannelsTab({ channels, canManage, encryptionReady, reload }: { channels: BacklinkChannel[]; canManage: boolean; encryptionReady: boolean; reload: () => Promise<void> }) {
  const [form, setForm] = useState<{ id: string | null; initial: BacklinkChannelInput } | null>(null);
  const [busy, setBusy] = useState('');
  const test = async (c: BacklinkChannel) => {
    setBusy(c.id);
    try { const r = await backlinkApi.testChannel(c.id); r.ok ? toastSaved('연결 정상이에요.') : toastSaveError(new Error(r.error || '연결 실패')); await reload(); }
    catch (e) { toastSaveError(e); }
    finally { setBusy(''); }
  };
  const remove = async (c: BacklinkChannel) => {
    if (!window.confirm(`'${c.name}' 채널을 지울까요? 이 채널에 아직 안 올린 글은 취소돼요(이미 올린 글 기록은 남아요).`)) return;
    setBusy(c.id);
    try { await backlinkApi.deleteChannel(c.id); toastSaved('채널을 지웠어요.'); await reload(); }
    catch (e) { toastSaveError(e); }
    finally { setBusy(''); }
  };
  return (
    <>
      {!encryptionReady && <section className="card ops-card" style={{ marginBottom: 16, color: '#b45309', fontSize: 13 }}>서버 암호화 키(SECRET_ENCRYPTION_KEY)가 없어 워드프레스 비밀번호를 저장할 수 없어요. 수동 채널만 등록할 수 있어요.</section>}
      {canManage && !form && (
        <div className="ops-toolbar" style={{ marginBottom: 12 }}>
          <button className="btn primary" onClick={() => setForm({ id: null, initial: EMPTY_CHANNEL })}><Plus size={15} /> 채널 등록</button>
        </div>
      )}
      {form && <ChannelForm key={form.id || 'new'} initial={form.initial} editingId={form.id} onCancel={() => setForm(null)} onDone={() => { setForm(null); void reload(); }} />}
      <section className="card ops-card">
        <strong>등록된 채널 {channels.length}개</strong>
        <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
          우리가 직접 운영하는 사이트·블로그만 등록해 주세요. 남의 사이트나 댓글란에 올리는 방식은 검색엔진이 스팸으로 보고 광고주 사이트 순위까지 떨어뜨릴 수 있어요.
        </div>
        {channels.length === 0 ? (
          <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 8 }}>아직 채널이 없어요.</div>
        ) : (
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="data-table">
              <thead><tr><th>이름</th><th>종류</th><th>주소</th><th>연결</th><th>사용</th>{canManage && <th />}</tr></thead>
              <tbody>
                {channels.map(c => (
                  <tr key={c.id} style={c.enabled ? undefined : { opacity: 0.55 }}>
                    <td><strong>{c.name}</strong>{c.notes && <small style={{ display: 'block', color: '#64748b' }}>{c.notes}</small>}</td>
                    <td>{channelLabel(c)}</td>
                    <td>{c.siteUrl ? <a href={c.siteUrl} target="_blank" rel="noreferrer">{c.siteUrl.replace(/^https?:\/\//, '')}</a> : '-'}</td>
                    <td>{c.kind !== 'wordpress' ? '-' : c.lastTestOk ? <Badge tone="success">정상</Badge> : c.lastTestAt ? <span><Badge tone="danger">실패</Badge>{c.lastTestError && <small style={{ display: 'block', color: '#dc2626' }}>{c.lastTestError}</small>}</span> : <Badge>확인 전</Badge>}</td>
                    <td>{c.enabled ? '켜짐' : '꺼짐'}</td>
                    {canManage && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {c.kind === 'wordpress' && <button className="btn secondary sm" disabled={busy === c.id} onClick={() => void test(c)}><RefreshCw size={13} /> 연결 확인</button>}{' '}
                        <button className="btn secondary sm" onClick={() => setForm({ id: c.id, initial: { name: c.name, platform: c.platform || 'other', siteUrl: c.siteUrl || '', wpUsername: c.wpUsername || '', wpAppPassword: '', wpCategoryId: c.wpCategoryId, enabled: c.enabled, notes: c.notes || '', kind: c.kind } })}><Pencil size={13} /> 고치기</button>{' '}
                        <button className="btn secondary sm" disabled={busy === c.id} onClick={() => void remove(c)}><Trash2 size={13} /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/* ───────────────────────── 새 작업 ───────────────────────── */
function NewJobForm({ channels, onCreated, onCancel }: { channels: BacklinkChannel[]; onCreated: (jobId: string) => void; onCancel: () => void }) {
  const [advertisers] = useAdvertisers();
  const [advertiserId, setAdvertiserId] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [brandName, setBrandName] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [images, setImages] = useState<{ name: string; dataUrl: string }[]>([]);
  const [channelIds, setChannelIds] = useState<string[]>([]);
  const [postsPerChannel, setPostsPerChannel] = useState(1);
  const [intervalDays, setIntervalDays] = useState(3);
  const [requireReview, setRequireReview] = useState(true);
  const [disclosure, setDisclosure] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const usable = channels.filter(c => c.enabled);

  const addKeywords = (raw: string) => {
    const parts = raw.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
    if (!parts.length) return;
    setKeywords(prev => [...new Set([...prev, ...parts])].slice(0, 5));
    setKeywordInput('');
  };
  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    setError('');
    const room = 8 - images.length;
    const picked = Array.from(files).filter(f => /^image\/(jpeg|png|webp)$/.test(f.type)).slice(0, room);
    try {
      const out: { name: string; dataUrl: string }[] = [];
      for (const f of picked) {
        if (f.size > 10 * 1024 * 1024) { setError(`${f.name}: 10MB가 넘는 이미지는 올릴 수 없어요.`); continue; }
        out.push(await compressImage(f));
      }
      setImages(prev => [...prev, ...out].slice(0, 8));
    } catch (e) { setError(errMsg(e)); }
  };
  const total = channelIds.length * postsPerChannel;
  const submit = async () => {
    setSaving(true); setError('');
    try {
      const pending = keywordInput.trim() ? [...new Set([...keywords, ...keywordInput.split(',').map(s => s.trim()).filter(Boolean)])].slice(0, 5) : keywords;
      const r = await backlinkApi.createJob({ advertiserId, targetUrl, brandName, keywords: pending, notes, channelIds, postsPerChannel, intervalDays, requireReview, disclosure, images });
      toastSaved(`글 ${r.posts}개를 만들기 시작했어요.${r.skippedImages > 0 ? ` (이미지 ${r.skippedImages}장은 형식·크기 문제로 뺐어요)` : ''}`);
      onCreated(r.jobId);
    } catch (e) { setError(errMsg(e)); }
    finally { setSaving(false); }
  };

  return (
    <section className="card ops-card" style={{ marginBottom: 16 }}>
      <strong>새 백링크 작업</strong>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 10 }}>
        <label className="field-label">광고주
          <select value={advertiserId} onChange={e => { setAdvertiserId(e.target.value); const a = advertisers.find(x => x.id === e.target.value); if (a && !brandName) setBrandName(a.name); }}>
            <option value="">광고주를 골라 주세요</option>
            {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="field-label">URL (링크 걸 주소)
          <input value={targetUrl} onChange={e => setTargetUrl(e.target.value)} placeholder="https://example.com" />
        </label>
        <label className="field-label">브랜드(상호)명
          <input value={brandName} onChange={e => setBrandName(e.target.value)} placeholder="글에 쓸 이름" />
        </label>
        <div className="field-label">키워드 (Enter 또는 쉼표로 구분, 최대 5개) <small style={{ color: '#64748b' }}>{keywords.length}/5</small>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', border: '1px solid #e2e8f0', borderRadius: 8, padding: 6, background: '#fff' }}>
            {keywords.map(k => (
              <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#eef2ff', color: '#3730a3', borderRadius: 999, padding: '2px 8px', fontSize: 12 }}>
                {k}<button type="button" onClick={() => setKeywords(prev => prev.filter(x => x !== k))} style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, lineHeight: 1 }} aria-label={`${k} 빼기`}><X size={12} /></button>
              </span>
            ))}
            {keywords.length < 5 && (
              <input value={keywordInput} onChange={e => { if (e.target.value.includes(',')) addKeywords(e.target.value); else setKeywordInput(e.target.value); }}
                onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addKeywords(keywordInput); } }}
                onBlur={() => addKeywords(keywordInput)}
                placeholder="예: 부산 치과, 임플란트" style={{ border: 0, flex: 1, minWidth: 140, outline: 'none' }} />
            )}
          </div>
        </div>
      </div>
      <label className="field-label" style={{ marginTop: 12 }}>광고주 정보 메모 (선택 · AI가 사실로 써도 되는 내용만)
        <textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} placeholder="예: 진료 과목, 위치, 운영 시간, 강조할 서비스. 후기·수치·수상 이력은 사실인 것만 적어 주세요." />
      </label>

      <div style={{ marginTop: 12 }}>
        <div className="field-label">이미지 (선택 · JPG·PNG, 최대 8장) <small style={{ color: '#64748b' }}>글에 자동으로 배치돼요</small></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
          {images.map((img, i) => (
            <div key={i} style={{ position: 'relative' }}>
              <img src={img.dataUrl} alt={img.name} style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 8, border: '1px solid #e2e8f0' }} />
              <button type="button" onClick={() => setImages(prev => prev.filter((_, j) => j !== i))} aria-label="이미지 빼기"
                style={{ position: 'absolute', top: 2, right: 2, background: 'rgba(15,23,42,.7)', color: '#fff', border: 0, borderRadius: 999, width: 20, height: 20, cursor: 'pointer', display: 'grid', placeItems: 'center' }}><X size={12} /></button>
            </div>
          ))}
          {images.length < 8 && (
            <label style={{ width: 84, height: 84, border: '1px dashed #94a3b8', borderRadius: 8, display: 'grid', placeItems: 'center', cursor: 'pointer', color: '#64748b' }}>
              <ImagePlus size={22} />
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple style={{ display: 'none' }} onChange={e => { void onFiles(e.target.files); e.target.value = ''; }} />
            </label>
          )}
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <div className="field-label">올릴 채널 <small style={{ color: '#64748b' }}>{channelIds.length}개 선택</small></div>
        {usable.length === 0 ? (
          <div style={{ fontSize: 13, color: '#b45309', marginTop: 6 }}>사용 중인 채널이 없어요. '채널 관리' 탭에서 먼저 등록해 주세요.</div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            <button type="button" className="btn secondary sm" onClick={() => setChannelIds(channelIds.length === usable.length ? [] : usable.map(c => c.id))}>{channelIds.length === usable.length ? '모두 해제' : '모두 선택'}</button>
            {usable.map(c => (
              <label key={c.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid #e2e8f0', borderRadius: 8, padding: '4px 10px', fontSize: 13, background: channelIds.includes(c.id) ? '#eef2ff' : '#fff' }}>
                <input type="checkbox" checked={channelIds.includes(c.id)} onChange={e => setChannelIds(prev => e.target.checked ? [...prev, c.id] : prev.filter(x => x !== c.id))} />
                {c.name} <small style={{ color: '#64748b' }}>{c.kind === 'wordpress' ? '자동' : '수동'}</small>
                {c.kind === 'wordpress' && c.lastTestOk === false && <Badge tone="danger">연결 실패</Badge>}
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginTop: 14 }}>
        <label className="field-label">채널당 글 수
          <select value={postsPerChannel} onChange={e => setPostsPerChannel(Number(e.target.value))}>{[1, 2, 3].map(n => <option key={n} value={n}>{n}개</option>)}</select>
        </label>
        <label className="field-label">같은 채널 글 간격
          <select value={intervalDays} onChange={e => setIntervalDays(Number(e.target.value))}>{[1, 2, 3, 5, 7, 14].map(n => <option key={n} value={n}>{n}일</option>)}</select>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
          <input type="checkbox" checked={requireReview} onChange={e => setRequireReview(e.target.checked)} />발행 전 검토
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
          <input type="checkbox" checked={disclosure} onChange={e => setDisclosure(e.target.checked)} />[광고] 표기 넣기
        </label>
      </div>
      <div style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
        채널끼리 몇 시간씩, 같은 채널은 {intervalDays}일 간격으로 나눠 올려요. 대가를 받고 쓰는 홍보 글은 표시광고법상 광고임을 밝혀야 해서 [광고] 표기는 켜 두는 걸 권해요.
        {!disclosure && <span style={{ color: '#b45309' }}> 표기를 끄면 법적 책임이 생길 수 있어요.</span>}
      </div>
      {error && <div style={{ color: '#dc2626', fontSize: 13, marginTop: 8 }}>{error}</div>}
      <div className="ops-toolbar" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={saving || !advertiserId || !targetUrl.trim() || (!keywords.length && !keywordInput.trim()) || !channelIds.length} onClick={() => void submit()}>
          <Send size={15} /> {saving ? '신청 중…' : `글 ${total}개 만들기`}
        </button>
        <button className="btn secondary" onClick={onCancel}>닫기</button>
      </div>
    </section>
  );
}

/* ───────────────────────── 글 하나 ───────────────────────── */
function PostPanel({ post, imageUrls, onChanged }: { post: BacklinkPost; imageUrls: string[]; onChanged: (p: BacklinkPost) => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(post.title || '');
  const [html, setHtml] = useState(post.html || '');
  const [manualUrl, setManualUrl] = useState(post.publishedUrl || '');
  const [busy, setBusy] = useState('');
  useEffect(() => { setTitle(post.title || ''); setHtml(post.html || ''); setManualUrl(post.publishedUrl || ''); }, [post]);

  const previewHtml = useMemo(() => {
    const withImages = (post.html || '').replace(/(?:<p>\s*)?\{\{IMAGE_(\d+)\}\}(?:\s*<\/p>)?/g, (_, d) => {
      const u = imageUrls[Number(d) - 1];
      return u ? `<figure><img src="${u}" alt="" style="max-width:100%;border-radius:8px"></figure>` : '';
    });
    return DOMPurify.sanitize(withImages, { ADD_ATTR: ['target'], ALLOWED_URI_REGEXP: /^(?:https?:|blob:)/i });
  }, [post.html, imageUrls]);

  const run = async (key: string, fn: () => Promise<{ post: BacklinkPost }>, done: string) => {
    setBusy(key);
    try { const r = await fn(); onChanged(r.post); toastSaved(done); }
    catch (e) { toastSaveError(e); }
    finally { setBusy(''); }
  };
  const copyBody = async () => {
    const clean = (post.html || '').replace(/(?:<p>\s*)?\{\{IMAGE_\d+\}\}(?:\s*<\/p>)?/g, '');
    const div = document.createElement('div');
    div.innerHTML = DOMPurify.sanitize(clean);
    try {
      if (typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([div.innerHTML], { type: 'text/html' }), 'text/plain': new Blob([div.innerText], { type: 'text/plain' }) })]);
      } else {
        await navigator.clipboard.writeText(div.innerText);
      }
      toastSaved('본문을 복사했어요. 블로그 글쓰기 화면에 붙여 넣으세요(이미지는 따로 올려 주세요).');
    } catch { toastSaveError(new Error('복사하지 못했어요.')); }
  };

  const canEdit = ['review', 'scheduled', 'failed'].includes(post.status);
  const wp = post.channelKind === 'wordpress';
  return (
    <div style={{ background: '#f8fafc', borderRadius: 10, padding: 14, marginTop: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {post.status === 'review' && <button className="btn primary sm" disabled={!!busy} onClick={() => void run('approve', () => backlinkApi.postAction(post.id, 'approve'), wp ? '승인했어요. 예약 시각에 올라가요.' : '승인했어요.')}><CheckCircle2 size={14} /> 승인</button>}
        {canEdit && !editing && <button className="btn secondary sm" onClick={() => setEditing(true)}><Pencil size={14} /> 고치기</button>}
        {canEdit && <button className="btn secondary sm" disabled={!!busy} onClick={() => void run('regen', () => backlinkApi.postAction(post.id, 'regenerate'), '다시 쓰기 시작했어요. 1~2분 걸려요.')}><RefreshCw size={14} /> 다시 쓰기</button>}
        {wp && canEdit && <button className="btn secondary sm" disabled={!!busy} onClick={() => { if (window.confirm('지금 바로 워드프레스에 올릴까요?')) void run('pub', () => backlinkApi.postAction(post.id, 'publish-now'), '워드프레스에 올렸어요.'); }}><Send size={14} /> 지금 발행</button>}
        {!wp && post.html && <button className="btn secondary sm" onClick={() => void copyBody()}><Copy size={14} /> 본문 복사</button>}
        {post.publishedUrl && <button className="btn secondary sm" disabled={!!busy} onClick={() => void run('check', () => backlinkApi.postAction(post.id, 'check-link'), '링크를 확인했어요.')}><Link2 size={14} /> 링크 확인</button>}
        {['queued', 'review', 'scheduled', 'failed'].includes(post.status) && <button className="btn secondary sm" disabled={!!busy} onClick={() => { if (window.confirm('이 글을 취소할까요?')) void run('cancel', () => backlinkApi.postAction(post.id, 'cancel'), '취소했어요.'); }}><X size={14} /> 취소</button>}
      </div>

      {!wp && ['review', 'scheduled', 'failed', 'published'].includes(post.status) && (
        <div className="ops-toolbar" style={{ marginBottom: 10 }}>
          <input value={manualUrl} onChange={e => setManualUrl(e.target.value)} placeholder="직접 올린 글 주소 (https://blog.naver.com/...)" style={{ flex: 1, minWidth: 240 }} />
          <button className="btn secondary sm" disabled={!!busy || !manualUrl.trim()} onClick={() => void run('manual', () => backlinkApi.manualPublished(post.id, manualUrl), '발행 주소를 저장했어요. 곧 링크를 확인해요.')}>올린 주소 저장</button>
        </div>
      )}
      {post.lastError && <div style={{ fontSize: 12, color: '#dc2626', marginBottom: 8 }}>최근 오류: {post.lastError}</div>}

      {editing ? (
        <div>
          <label className="field-label">제목<input value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label className="field-label" style={{ marginTop: 8 }}>본문 HTML <small style={{ color: '#64748b' }}>({'{{IMAGE_1}}'} 같은 표시는 이미지 자리예요. 광고주 링크는 1개 이상 있어야 해요)</small>
            <textarea rows={16} value={html} onChange={e => setHtml(e.target.value)} style={{ fontFamily: 'monospace', fontSize: 12 }} />
          </label>
          <div className="ops-toolbar" style={{ marginTop: 8 }}>
            <button className="btn primary sm" disabled={!!busy} onClick={() => void run('save', () => backlinkApi.updatePost(post.id, title, html), '글을 저장했어요.').then(() => setEditing(false))}>저장</button>
            <button className="btn secondary sm" onClick={() => { setEditing(false); setTitle(post.title || ''); setHtml(post.html || ''); }}>닫기</button>
          </div>
        </div>
      ) : post.html ? (
        <article style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '16px 20px', maxHeight: 520, overflowY: 'auto', lineHeight: 1.7, fontSize: 14 }}>
          <h3 style={{ marginTop: 0 }}>{post.title}</h3>
          {post.excerpt && <p style={{ color: '#64748b', fontSize: 13 }}>{post.excerpt}</p>}
          <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
          {post.tags.length > 0 && <div style={{ fontSize: 12, color: '#64748b', marginTop: 10 }}>{post.tags.map(t => `#${t}`).join(' ')}</div>}
        </article>
      ) : (
        <div style={{ fontSize: 13, color: '#94a3b8' }}>{post.status === 'generating' ? 'AI가 글을 쓰고 있어요…' : '아직 글이 없어요. 5분 안에 작성이 시작돼요.'}</div>
      )}
    </div>
  );
}

/* ───────────────────────── 작업 상세 ───────────────────────── */
function JobDetail({ jobId, onBack, onChanged }: { jobId: string; onBack: () => void; onChanged: () => void }) {
  const [data, setData] = useState<{ job: BacklinkJob; images: BacklinkImage[]; posts: BacklinkPost[] } | null>(null);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData(await backlinkApi.job(jobId)); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [jobId]);
  useEffect(() => { void load(); }, [load]);
  // 글 작성·발행 중이면 20초마다 새로 읽습니다.
  const busy = data?.posts.some(p => p.status === 'queued' || p.status === 'generating' || p.status === 'publishing');
  useEffect(() => { if (!busy) return; const t = setInterval(() => void load(), 20_000); return () => clearInterval(t); }, [busy, load]);
  useEffect(() => {
    let alive = true; const made: string[] = [];
    void (async () => {
      const urls: string[] = [];
      for (const img of data?.images || []) {
        try { const u = await fetchBacklinkImage(img.id); made.push(u); urls[img.position] = u; } catch { /* 빈 자리 */ }
      }
      if (alive) setImageUrls(urls);
    })();
    return () => { alive = false; made.forEach(u => URL.revokeObjectURL(u)); };
  }, [data?.images]);

  const setStatus = async (status: 'active' | 'paused' | 'canceled') => {
    if (status === 'canceled' && !window.confirm('이 작업을 취소할까요? 아직 안 올린 글은 모두 취소되고 되돌릴 수 없어요.')) return;
    try { await backlinkApi.setJobStatus(jobId, status); toastSaved(status === 'paused' ? '잠시 멈췄어요.' : status === 'active' ? '다시 시작했어요.' : '작업을 취소했어요.'); await load(); onChanged(); }
    catch (e) { toastSaveError(e); }
  };
  if (error) return <section className="card ops-card" style={{ color: '#dc2626' }}>{error} <button className="btn secondary sm" onClick={onBack}>목록으로</button></section>;
  if (!data) return <section className="card ops-card" style={{ color: '#94a3b8', fontSize: 13 }}>불러오는 중…</section>;
  const { job, posts } = data;
  const now = Date.now();
  return (
    <>
      <section className="card ops-card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <button className="btn secondary sm" onClick={onBack}>← 목록</button>
            <h3 style={{ margin: '10px 0 4px' }}>{job.advertiserName} · {job.brandName}</h3>
            <div style={{ fontSize: 13 }}><a href={job.targetUrl} target="_blank" rel="noreferrer">{job.targetUrl} <ExternalLink size={12} /></a></div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              키워드 {job.keywords.join(', ')} · 채널당 {job.postsPerChannel}개 · {job.intervalDays}일 간격 · {job.requireReview ? '발행 전 검토' : '검토 없이 자동 발행'} · {job.disclosure ? '[광고] 표기' : '표기 없음'} · 이미지 {data.images.length}장
            </div>
          </div>
          <div className="ops-toolbar" style={{ alignSelf: 'flex-start' }}>
            <button className="btn secondary" onClick={() => void load()}><RefreshCw size={15} /> 새로고침</button>
            {job.status === 'active' && <button className="btn secondary" onClick={() => void setStatus('paused')}><Pause size={15} /> 멈추기</button>}
            {job.status === 'paused' && <button className="btn primary" onClick={() => void setStatus('active')}><Play size={15} /> 다시 시작</button>}
            {job.status !== 'canceled' && <button className="btn secondary" onClick={() => void setStatus('canceled')}><X size={15} /> 작업 취소</button>}
          </div>
        </div>
        {job.status !== 'active' && <div style={{ marginTop: 8 }}><Badge tone={job.status === 'paused' ? 'warning' : 'neutral'}>{job.status === 'paused' ? '멈춤 - 글 작성·발행을 하지 않아요' : '취소된 작업'}</Badge></div>}
      </section>
      <section className="card ops-card">
        <strong>글 {posts.length}개</strong>
        <div style={{ overflowX: 'auto', marginTop: 8 }}>
          <table className="data-table">
            <thead><tr><th>채널</th><th>키워드 · 방향</th><th>제목</th><th>상태</th><th>발행 예정/완료</th><th>링크</th><th /></tr></thead>
            <tbody>
              {posts.map(p => {
                const s = POST_STATUS[p.status];
                const manualDue = p.channelKind === 'manual' && p.status === 'scheduled' && p.scheduledAt && new Date(p.scheduledAt).getTime() <= now;
                return [
                  <tr key={p.id} style={p.status === 'canceled' ? { opacity: 0.55 } : undefined}>
                    <td>{p.channelName}<small style={{ display: 'block', color: '#64748b' }}>{p.channelKind === 'wordpress' ? '자동' : MANUAL_PLATFORM_LABEL[p.channelPlatform || 'other']}</small></td>
                    <td>{p.keyword}<small style={{ display: 'block', color: '#64748b' }}>{p.angle}</small></td>
                    <td style={{ maxWidth: 280 }}>{p.title || '-'}</td>
                    <td><Badge tone={manualDue ? 'warning' : s.tone}>{manualDue ? '올릴 차례' : s.text}</Badge></td>
                    <td>{p.status === 'published' ? (p.publishedUrl ? <a href={p.publishedUrl} target="_blank" rel="noreferrer">{fmtTime(p.publishedAt)} <ExternalLink size={12} /></a> : fmtTime(p.publishedAt)) : fmtTime(p.scheduledAt)}</td>
                    <td>{p.linkStatus ? <span title={p.linkCheckedAt ? `확인 ${fmtTime(p.linkCheckedAt)}` : ''}><Badge tone={LINK_STATUS[p.linkStatus].tone}>{LINK_STATUS[p.linkStatus].text}</Badge></span> : '-'}</td>
                    <td><button className="btn secondary sm" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? '접기' : '보기'}</button></td>
                  </tr>,
                  open === p.id ? (
                    <tr key={`${p.id}-panel`}><td colSpan={7} style={{ padding: 0 }}>
                      <PostPanel post={p} imageUrls={imageUrls} onChanged={next => { setData(d => (d ? { ...d, posts: d.posts.map(x => (x.id === next.id ? next : x)) } : d)); onChanged(); }} />
                    </td></tr>
                  ) : null,
                ];
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/* ───────────────────────── 페이지 ───────────────────────── */
export function BacklinkPage() {
  const [tab, setTab] = useState<'jobs' | 'channels'>('jobs');
  const [channels, setChannels] = useState<BacklinkChannel[]>([]);
  const [meta, setMeta] = useState({ canManageChannels: false, encryptionReady: true, aiReady: true });
  const [jobs, setJobs] = useState<BacklinkJob[]>([]);
  const [creating, setCreating] = useState(false);
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadChannels = useCallback(async () => {
    const r = await backlinkApi.channels();
    setChannels(r.channels);
    setMeta({ canManageChannels: r.canManageChannels, encryptionReady: r.encryptionReady, aiReady: r.aiReady });
  }, []);
  const loadJobs = useCallback(async () => { setJobs((await backlinkApi.jobs()).jobs); }, []);
  const loadAll = useCallback(async () => {
    setLoading(true);
    try { await Promise.all([loadChannels(), loadJobs()]); setError(''); }
    catch (e) { setError(errMsg(e)); }
    finally { setLoading(false); }
  }, [loadChannels, loadJobs]);
  useEffect(() => { void loadAll(); }, [loadAll]);

  return (
    <div>
      <PageHeader
        title="백링크 자동화"
        description="광고주 URL·키워드·이미지를 넣으면 AI가 채널마다 다른 홍보 글을 쓰고, 우리가 운영하는 사이트·블로그에 며칠 간격으로 나눠 올려요. 올린 글에 링크가 살아 있는지도 7일마다 확인해요."
      />
      <section className="card ops-card" style={{ marginBottom: 16 }}>
        <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
          <button className={`btn ${tab === 'jobs' ? 'primary' : 'secondary'}`} onClick={() => { setTab('jobs'); }}>작업</button>
          <button className={`btn ${tab === 'channels' ? 'primary' : 'secondary'}`} onClick={() => { setTab('channels'); setOpenJob(null); }}>채널 관리 ({channels.length})</button>
          <button className="btn secondary" onClick={() => void loadAll()} disabled={loading}><RefreshCw size={15} /> 새로고침</button>
        </div>
        {!meta.aiReady && <div style={{ color: '#b45309', fontSize: 13, marginTop: 8 }}>서버에 ANTHROPIC_API_KEY가 없어 AI 글 작성이 멈춰 있어요.</div>}
        {error && <div style={{ color: '#dc2626', fontSize: 13, marginTop: 8 }}>{error}</div>}
      </section>

      {tab === 'channels' && <ChannelsTab channels={channels} canManage={meta.canManageChannels} encryptionReady={meta.encryptionReady} reload={loadChannels} />}

      {tab === 'jobs' && openJob && <JobDetail jobId={openJob} onBack={() => { setOpenJob(null); void loadJobs(); }} onChanged={() => void loadJobs()} />}

      {tab === 'jobs' && !openJob && (
        <>
          {creating ? (
            <NewJobForm channels={channels} onCancel={() => setCreating(false)} onCreated={id => { setCreating(false); void loadJobs(); setOpenJob(id); }} />
          ) : (
            <div className="ops-toolbar" style={{ marginBottom: 12 }}>
              <button className="btn primary" onClick={() => setCreating(true)}><Plus size={15} /> 새 작업</button>
            </div>
          )}
          <section className="card ops-card">
            <strong>작업 목록</strong>
            {loading && !jobs.length ? (
              <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 8 }}>불러오는 중…</div>
            ) : jobs.length === 0 ? (
              <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 8 }}>아직 작업이 없어요. 채널을 등록한 뒤 '새 작업'을 눌러 주세요.</div>
            ) : (
              <div style={{ overflowX: 'auto', marginTop: 8 }}>
                <table className="data-table">
                  <thead><tr><th>광고주</th><th>URL · 키워드</th><th style={{ textAlign: 'right' }}>발행</th><th>진행</th><th>링크</th><th>상태</th><th>신청</th></tr></thead>
                  <tbody>
                    {jobs.map(j => {
                      const s = j.summary!;
                      return (
                        <tr key={j.id} onClick={() => setOpenJob(j.id)} style={{ cursor: 'pointer', opacity: j.status === 'canceled' ? 0.55 : 1 }}>
                          <td><strong>{j.advertiserName}</strong></td>
                          <td>{j.targetUrl.replace(/^https?:\/\//, '')}<small style={{ display: 'block', color: '#64748b' }}>{j.keywords.join(', ')}</small></td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{s.published}/{s.total}</td>
                          <td style={{ fontSize: 12 }}>
                            {s.review > 0 && <Badge tone="warning">검토 {s.review}</Badge>}{' '}
                            {s.pending > 0 && <Badge tone="accent">작성 {s.pending}</Badge>}{' '}
                            {s.scheduled > 0 && <Badge>예약 {s.scheduled}</Badge>}{' '}
                            {s.failed > 0 && <Badge tone="danger">실패 {s.failed}</Badge>}
                          </td>
                          <td style={{ fontSize: 12 }}>{s.linkOk > 0 && <Badge tone="success">정상 {s.linkOk}</Badge>} {s.linkMissing > 0 && <Badge tone="danger">없음 {s.linkMissing}</Badge>}{!s.linkOk && !s.linkMissing && '-'}</td>
                          <td>{j.status === 'active' ? <Badge tone="success">진행</Badge> : j.status === 'paused' ? <Badge tone="warning">멈춤</Badge> : <Badge>취소</Badge>}</td>
                          <td>{fmtTime(j.createdAt)}<small style={{ display: 'block', color: '#64748b' }}>{j.createdBy || ''}</small></td>
                        </tr>
                      );
                    })}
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
