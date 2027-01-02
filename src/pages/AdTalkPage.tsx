import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileText, ImagePlus, Lightbulb, MessageCircle, Paperclip, Pencil, Plus, RotateCcw, Send, Trash2, Wallet, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { LedgerPager } from '../control/LedgerPager';
import { useAuth } from '../context/AuthContext';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { AD_TALK_NAME } from '../data/universeMenu';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { PLATFORM_LABEL, type PlatformKey } from '../types/operations';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { adTalkApi, checkTalkFiles, isOpenTalk, TALK_KIND_LABEL, TALK_STATUS_LABEL, toUploads, type TalkFile, type TalkItem, type TalkKind, type TalkMessage, type TalkStatus } from '../utils/adTalkApi';
import '../styles/ad-talk.css';

const PAGE_SIZE = 10;
const POLL_MS = 20_000;
const KINDS: { key: TalkKind; icon: typeof Plus; hint: string; placeholder: string }[] = [
  { key: 'creative', icon: ImagePlus, hint: '이미지·영상·문구를 만들어 주세요', placeholder: '어떤 소재가 필요한지, 꼭 들어갈 문구와 사이즈를 적어 주세요.' },
  { key: 'confirm', icon: CheckCircle2, hint: '시안이나 문구를 확인해 주세요', placeholder: '확인할 내용을 적고 파일을 붙여 주세요.' },
  { key: 'proposal', icon: Lightbulb, hint: '새로운 아이디어가 있어요', placeholder: '해 보고 싶은 광고나 이벤트를 편하게 적어 주세요.' },
  { key: 'budget', icon: Wallet, hint: '광고 예산을 바꾸고 싶어요', placeholder: '바꾸려는 이유나 적용할 캠페인이 있으면 적어 주세요.' },
  { key: 'etc', icon: MessageCircle, hint: '그 밖에 궁금한 점이 있어요', placeholder: '궁금한 점을 적어 주세요.' },
];
const PLATFORMS: PlatformKey[] = ['meta', 'naver', 'google', 'karrot', 'kakao', 'tiktok', 'youtube', 'instagram', 'blog'];
const FILTERS: { key: 'open' | 'review' | 'done' | 'all'; label: string; match: (i: TalkItem) => boolean }[] = [
  { key: 'open', label: '진행 중', match: isOpenTalk },
  { key: 'review', label: '광고주 확인', match: i => i.status === 'review' },
  { key: 'done', label: '완료', match: i => i.status === 'done' },
  { key: 'all', label: '전체', match: () => true },
];
const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul' }) : '');
const platformLabel = (p: string) => PLATFORM_LABEL[p as PlatformKey] ?? '';
const budgetText = (i: TalkItem) => (i.budgetAmount ? `${i.budgetType === 'monthly' ? '월' : '하루'} ${i.budgetAmount.toLocaleString('ko-KR')}원` : '');
const Pill = ({ status }: { status: TalkStatus }) => <span className={`adt-pill ${status}`}>{TALK_STATUS_LABEL[status]}</span>;

const FILTER_TRASH = 'trash' as const;
type Filter = (typeof FILTERS)[number]['key'] | typeof FILTER_TRASH;
/** editId가 있으면 그 요청을 고치는 창입니다. */
type Draft = { kind: TalkKind; title: string; body: string; dueOn: string; editId?: string; advertiserId?: string; platform?: string; budgetType?: 'daily' | 'monthly'; budgetAmount?: string };

/** 광고 소통방 > 요청·소통: 광고주와 담당 매니저가 요청을 남기고 요청마다 글을 주고받습니다. */
export function AdTalkPage() {
  const { user } = useAuth();
  const isAdvertiser = Boolean(user?.isAdvertiserAccount);
  const [params, setParams] = useSearchParams();
  const openId = params.get('open') || '';
  const [items, setItems] = useState<TalkItem[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [trash, setTrash] = useState<TalkItem[]>([]);
  // 수정하거나 지운 뒤 열려 있는 대화도 다시 읽게 합니다.
  const [rev, setRev] = useState(0);
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<Draft | null>(null);

  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => [...advertiserList].sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const { filterValue } = useAdvertiserFilter();
  const topBar = useMemo(() => advertiserForFilter(advertisers, filterValue)?.id ?? '', [advertisers, filterValue]);
  const [advertiserId, setAdvertiserId] = useState('');
  useEffect(() => { if (!isAdvertiser) setAdvertiserId(topBar); }, [topBar, isAdvertiser]);

  const load = useCallback(() => Promise.all([adTalkApi.list(), adTalkApi.list(true)]).then(([list, gone]) => { setItems(list); setTrash(gone); setError(''); }).catch(err => setError(errorText(err, '요청을 불러오지 못했어요.'))), []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  // 일정에서 '이 날짜로 요청하기'를 누르고 온 경우: 날짜와 제목을 채운 새 요청 창을 엽니다.
  useEffect(() => {
    if (params.get('new') !== '1') return;
    setDraft({ kind: 'creative', title: params.get('title') || '', body: '', dueOn: params.get('date') || '' });
    setParams({}, { replace: true });
  }, [params, setParams]);

  const inScope = useCallback((i: TalkItem) => isAdvertiser || !advertiserId || i.advertiserId === advertiserId, [advertiserId, isAdvertiser]);
  const scoped = useMemo(() => (items ?? []).filter(inScope), [items, inScope]);
  const scopedTrash = useMemo(() => trash.filter(inScope), [trash, inScope]);
  const shown = useMemo(() => (filter === FILTER_TRASH ? scopedTrash : scoped.filter(FILTERS.find(f => f.key === filter)!.match)), [scoped, scopedTrash, filter]);
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  useEffect(() => setPage(1), [filter, advertiserId]);
  const open = (id: string) => setParams(id ? { open: id } : {});
  const onRead = useCallback((id: string) => setItems(list => list?.map(i => (i.id === id ? { ...i, unread: false } : i)) ?? null), []);
  const act = async (work: () => Promise<unknown>) => {
    try { await work(); setError(''); return true; }
    catch (err) { setError(errorText(err, '처리하지 못했어요. 잠시 후 다시 시도해 주세요.')); return false; }
    finally { void load(); setRev(n => n + 1); }
  };
  const actions: RowActions = {
    edit: item => void adTalkApi.get(item.id).then(({ item: now, messages }) => {
      setDraft({ editId: now.id, advertiserId: now.advertiserId, kind: now.kind, title: now.title, body: messages[0]?.body ?? '', dueOn: now.dueOn, platform: now.platform, budgetType: now.budgetType || 'daily', budgetAmount: now.budgetAmount ? now.budgetAmount.toLocaleString('ko-KR') : '' });
    }).catch(err => setError(errorText(err, '요청을 불러오지 못했어요.'))),
    trash: item => { if (window.confirm(`'${item.title}' 요청을 휴지통에 넣을까요?\n${isAdvertiser ? '담당자' : '광고주'} 화면에서도 사라지고, 휴지통에서 되살릴 수 있어요.`)) void act(() => adTalkApi.trash(item.id)).then(ok => { if (ok && openId === item.id) open(''); }); },
    restore: item => void act(() => adTalkApi.restore(item.id)).then(ok => { if (ok) setFilter(isOpenTalk(item) ? 'open' : 'all'); }),
    remove: isAdvertiser ? undefined : item => { if (window.confirm(`'${item.title}' 요청을 완전히 지울까요?\n주고받은 글과 파일도 지워지고 되돌릴 수 없어요.`)) void act(() => adTalkApi.remove(item.id)).then(ok => { if (ok && openId === item.id) open(''); }); },
  };
  const start = (kind: TalkKind) => setDraft({ kind, title: '', body: '', dueOn: '' });

  return (
    <div className="adt">
      <PageHeader title={AD_TALK_NAME}
        description={isAdvertiser ? '담당 매니저에게 요청하고, 진행 상황을 보면서 이야기해요.' : '광고주의 요청을 받고, 확인이 필요한 것을 보내요. 여기 쓴 글은 광고주에게 보여요.'}
        action={<button className="btn btn-primary" onClick={() => start(isAdvertiser ? 'creative' : 'confirm')}><Plus size={15}/>새 요청</button>}/>
      {error && <div className="inline-notice warning" role="alert">{error} <button className="btn secondary sm" onClick={() => void load()}>다시 불러오기</button></div>}
      {isAdvertiser && !openId && (
        <div className="adt-kinds">{KINDS.map(k => <button key={k.key} onClick={() => start(k.key)}><k.icon size={19}/><b>{TALK_KIND_LABEL[k.key]}</b><span>{k.hint}</span></button>)}</div>
      )}
      <div className={`adt-layout${openId ? ' has-open' : ''}`}>
        <section className="card adt-list" aria-label="요청 목록">
          {!isAdvertiser && (
            <select className="select-control" aria-label="광고주 고르기" value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
              <option value="">전체 광고주</option>{advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          <div className="adt-filters">{FILTERS.map(f => <button key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label} <em>{scoped.filter(f.match).length}</em></button>)}
            <button aria-pressed={filter === FILTER_TRASH} onClick={() => setFilter(FILTER_TRASH)}><Trash2 size={13}/>휴지통 <em>{scopedTrash.length}</em></button></div>
          {!items && !error && <p className="adt-empty">불러오는 중…</p>}
          {items && !shown.length && <p className="adt-empty">{filter === FILTER_TRASH ? '휴지통이 비어 있어요.' : scoped.length ? '여기에 해당하는 요청이 없어요.' : '아직 요청이 없어요. 새 요청을 남겨 보세요.'}</p>}
          <ul>{shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(i => (
            <li key={i.id}><button className={i.id === openId ? 'on' : ''} aria-current={i.id === openId || undefined} onClick={() => open(i.id)}>
              <span className="adt-row"><Pill status={i.status}/><small>{TALK_KIND_LABEL[i.kind]}</small>{i.unread && <i className="adt-new">새 글</i>}<time>{when(i.lastMessageAt)}</time></span>
              <b>{i.title}</b>
              <small>{[!isAdvertiser && i.advertiserName, platformLabel(i.platform), budgetText(i), i.dueOn && `희망일 ${i.dueOn}`].filter(Boolean).join(' · ') || (i.fromAdvertiser ? '광고주 요청' : '담당자 요청')}</small>
            </button><ItemActions item={i} actions={actions}/></li>))}</ul>
          {shown.length > PAGE_SIZE && <LedgerPager page={current} pageCount={pageCount} total={shown.length} onGo={setPage} label="요청"/>}
        </section>
        <section className="card adt-thread" aria-label="대화">
          {openId
            ? <Thread key={openId} rev={rev} actions={actions} id={openId} isAdvertiser={isAdvertiser} onClose={() => open('')} onChanged={load} onRead={onRead}/>
            : <div className="adt-blank"><MessageCircle size={26}/><b>요청을 고르면 대화가 열려요</b></div>}
        </section>
      </div>
      {draft && <NewRequest draft={draft} isAdvertiser={isAdvertiser} advertisers={advertisers} advertiserId={isAdvertiser ? user?.advertiserIds?.[0] ?? '' : advertiserId}
        onClose={() => setDraft(null)} onDone={item => { setDraft(null); setFilter('open'); void load(); setRev(n => n + 1); open(item.id); }}/>}
    </div>
  );
}

type RowActions = { edit: (i: TalkItem) => void; trash: (i: TalkItem) => void; restore: (i: TalkItem) => void; remove?: (i: TalkItem) => void };
/** 수정·휴지통 버튼. 할 수 있는 것만 보입니다(서버도 같은 기준으로 막습니다). */
function ItemActions({ item, actions }: { item: TalkItem; actions: RowActions }) {
  const { remove } = actions;
  if (item.deletedAt) return <div className="adt-actions">
    <button type="button" onClick={() => actions.restore(item)}><RotateCcw size={14}/>되살리기</button>
    {remove && <button type="button" className="danger" onClick={() => remove(item)}><Trash2 size={14}/>완전히 삭제</button>}
  </div>;
  if (!item.canEdit && !item.canTrash) return null;
  return <div className="adt-actions">
    {item.canEdit && <button type="button" aria-label={`${item.title} 수정`} onClick={() => actions.edit(item)}><Pencil size={14}/>수정</button>}
    {item.canTrash && <button type="button" aria-label={`${item.title} 휴지통에 넣기`} onClick={() => actions.trash(item)}><Trash2 size={14}/>삭제</button>}
  </div>;
}

function Thread({ id, rev, actions, isAdvertiser, onClose, onChanged, onRead }: { id: string; rev: number; actions: RowActions; isAdvertiser: boolean; onClose: () => void; onChanged: () => void; onRead: (id: string) => void }) {
  const [data, setData] = useState<{ item: TalkItem; messages: TalkMessage[] } | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const load = useCallback(() => adTalkApi.get(id).then(d => { if (alive.current) { setData(d); onRead(id); } }).catch(err => { if (alive.current) setError(errorText(err, '대화를 불러오지 못했어요.')); }), [id, onRead]);
  useEffect(() => {
    alive.current = true;
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL_MS);
    return () => { alive.current = false; window.clearInterval(timer); };
  }, [load]);
  // 목록에서 수정·삭제하면 쓰던 글은 두고 대화만 다시 읽습니다.
  useEffect(() => { if (rev) void load(); }, [rev, load]);
  const count = data?.messages.length ?? 0;
  useEffect(() => { const box = endRef.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, [count]);

  const run = async (work: () => Promise<unknown>, clear: boolean) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); if (clear) { setText(''); setFiles([]); } }
    catch (err) { setError(errorText(err, '저장하지 못했어요. 잠시 후 다시 시도해 주세요.')); }
    finally { setBusy(false); void load(); onChanged(); }
  };
  const send = () => {
    if (!text.trim() && !files.length) return;
    void run(async () => adTalkApi.reply(id, text, await toUploads(files)), true);
  };
  // 수정 요청은 아래 입력칸에 쓴 글을 이유로 함께 보냅니다. 붙인 파일이 있으면 먼저 보내요.
  const change = (status: TalkStatus) => {
    if (isAdvertiser && status === 'in_progress' && !text.trim()) { setError('어떤 점을 고치면 좋을지 아래에 적고 다시 눌러 주세요.'); return; }
    void run(async () => {
      if (files.length) { await adTalkApi.reply(id, '', await toUploads(files)); setFiles([]); }
      await adTalkApi.setStatus(id, status, text);
    }, true);
  };

  if (!data) return <div className="adt-blank">{error ? <><b>{error}</b><button className="btn secondary sm" onClick={onClose}>목록으로</button></> : '불러오는 중…'}</div>;
  const { item, messages } = data;
  const info = [TALK_KIND_LABEL[item.kind], !isAdvertiser && item.advertiserName, platformLabel(item.platform), item.dueOn && `희망일 ${item.dueOn}`].filter(Boolean).join(' · ');
  return <>
    <header className="adt-head">
      <button className="icon-btn adt-back" aria-label="목록으로" onClick={onClose}><ArrowLeft size={17}/></button>
      <div><h2>{item.title}</h2><p>{info}</p><ItemActions item={item} actions={actions}/></div>
      {isAdvertiser || item.deletedAt ? <Pill status={item.status}/> : (
        <select className="select-control" aria-label="상태 바꾸기" value={item.status} disabled={busy} onChange={e => change(e.target.value as TalkStatus)}>
          {(Object.keys(TALK_STATUS_LABEL) as TalkStatus[]).map(s => <option key={s} value={s} disabled={s === 'requested'}>{TALK_STATUS_LABEL[s]}</option>)}
        </select>
      )}
    </header>
    {item.budgetAmount ? <p className="adt-budget"><b>희망 예산 {budgetText(item)}</b>{isAdvertiser ? '담당자가 확인한 뒤 직접 바꿔요. 요청만으로는 예산이 바뀌지 않아요.' : '자동으로 바뀌지 않아요. 매체에서 바꾼 뒤 완료로 표시해 주세요.'}</p> : null}
    <div className="adt-messages">
      {messages.map((m, index) => {
        const ours = m.fromAdvertiser === isAdvertiser;
        const name = m.authorName || (m.fromAdvertiser ? '광고주' : '담당자');
        return <div key={m.id} className="adt-turn">
          {m.statusTo && <p className="adt-event">{name}님이 {m.statusTo === 'edited' ? '요청 내용을 고쳤어요' : m.statusTo === 'trashed' ? '휴지통에 넣었어요' : m.statusTo === 'restored' ? '되살렸어요' : m.fromAdvertiser && m.statusTo === 'done' ? '승인했어요' : m.fromAdvertiser && m.statusTo === 'in_progress' ? '수정을 요청했어요' : `'${TALK_STATUS_LABEL[m.statusTo]}'(으)로 바꿨어요`} · {when(m.createdAt)}</p>}
          {(m.body || m.files.length > 0) && <div className={`adt-msg${ours ? ' ours' : ''}`}>
            <small>{m.mine ? '나' : name} · {when(m.createdAt)}{m.edited && ' · 수정됨'}{index > 0 && m.mine && m.body && !item.deletedAt && isOpenTalk(item) && editing?.id !== m.id && <button type="button" className="adt-edit-msg" onClick={() => setEditing({ id: m.id, text: m.body })}>수정</button>}</small>
            {editing?.id === m.id ? <div className="adt-editing"><textarea autoFocus aria-label="글 고치기" rows={3} maxLength={4000} value={editing.text} onChange={e => setEditing({ id: m.id, text: e.target.value })}/><div><button className="btn sm" onClick={() => setEditing(null)}>취소</button><button className="btn btn-primary sm" disabled={busy || !editing.text.trim()} onClick={() => void run(async () => { await adTalkApi.editMessage(id, m.id, editing.text); setEditing(null); }, false)}>저장</button></div></div> : m.body && <p>{linkify(m.body)}</p>}
            {m.files.map(f => <Attachment key={f.id} requestId={id} file={f}/>)}
          </div>}
        </div>;
      })}
      <div ref={endRef}/>
    </div>
    {!item.deletedAt && isAdvertiser && item.status === 'review' && (
      <div className="adt-decide"><span>내용을 확인하고 알려 주세요.</span><button className="btn" disabled={busy} onClick={() => change('in_progress')}>수정 요청</button><button className="btn btn-primary" disabled={busy} onClick={() => change('done')}>승인</button></div>
    )}
    {!item.deletedAt && isAdvertiser && item.status === 'requested' && item.fromAdvertiser && (
      <div className="adt-decide"><span>담당자가 확인하면 진행 중으로 바뀌어요.</span><button className="btn" disabled={busy} onClick={() => { if (window.confirm('이 요청을 취소할까요?')) change('cancelled'); }}>요청 취소</button></div>
    )}
    {error && <p className="adt-error" role="alert">{error}</p>}
    {item.deletedAt ? <p className="adt-gone">{item.deletedByName || '누군가'}님이 {when(item.deletedAt)}에 휴지통에 넣었어요. 이어서 이야기하려면 되살려 주세요.</p> : <div className="adt-compose">
      <textarea aria-label="글 쓰기" rows={2} maxLength={4000} value={text} placeholder={isAdvertiser ? '담당 매니저에게 글 남기기' : '광고주에게 글 남기기'} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}/>
      <FilePicker files={files} onChange={setFiles} onError={setError}/>
      <button className="btn btn-primary" disabled={busy || (!text.trim() && !files.length)} onClick={send}><Send size={14}/>{busy ? '보내는 중…' : '보내기'}</button>
    </div>}
  </>;
}

/** 글 속 http(s) 주소만 누를 수 있게 합니다. */
function linkify(text: string) {
  return text.split(/(https?:\/\/[^\s<>"']+)/g).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part));
}

function FilePicker({ files, onChange, onError }: { files: File[]; onChange: (f: File[]) => void; onError: (msg: string) => void }) {
  return <div className="adt-files">
    <label className="btn secondary sm"><Paperclip size={14}/>파일 붙이기
      <input type="file" multiple onChange={e => {
        const next = [...files, ...Array.from(e.target.files ?? [])];
        e.target.value = '';
        const problem = checkTalkFiles(next);
        onError(problem);
        if (!problem) onChange(next);
      }}/></label>
    {files.map((f, i) => <span key={`${f.name}${i}`}>{f.name}<button type="button" aria-label={`${f.name} 빼기`} onClick={() => onChange(files.filter((_, n) => n !== i))}><X size={12}/></button></span>)}
  </div>;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
function Attachment({ requestId, file }: { requestId: string; file: TalkFile }) {
  const isImage = IMAGE_TYPES.includes(file.mime);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!isImage) return;
    let alive = true; let made = '';
    adTalkApi.file(requestId, file.id).then(b => { if (alive) { made = URL.createObjectURL(new Blob([b], { type: file.mime })); setUrl(made); } }).catch(() => {});
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [requestId, file.id, file.mime, isImage]);
  const download = async () => {
    try {
      const href = URL.createObjectURL(await adTalkApi.file(requestId, file.id));
      const a = document.createElement('a');
      a.href = href; a.download = file.name; a.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch (err) { window.alert(errorText(err, '파일을 받지 못했어요.')); }
  };
  return <div className="adt-attach">
    {url && <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={file.name}/></a>}
    <button type="button" onClick={() => void download()}><FileText size={13}/>{file.name}<small>{file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))}KB` : `${(file.size / 1024 / 1024).toFixed(1)}MB`}</small></button>
  </div>;
}

function NewRequest({ draft, isAdvertiser, advertisers, advertiserId, onClose, onDone }: { draft: Draft; isAdvertiser: boolean; advertisers: { id: string; name: string }[]; advertiserId: string; onClose: () => void; onDone: (item: TalkItem) => void }) {
  const [form, setForm] = useState({ kind: draft.kind, title: draft.title, body: draft.body, dueOn: draft.dueOn, advertiserId: draft.advertiserId ?? advertiserId, platform: draft.platform ?? '', budgetType: draft.budgetType ?? 'daily' as 'daily' | 'monthly', budgetAmount: draft.budgetAmount ?? '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof form>) => setForm(f => ({ ...f, ...patch }));
  const kind = KINDS.find(k => k.key === form.kind)!;
  const close = () => {
    if (busy) return;
    if ((form.body !== draft.body || form.title !== draft.title || files.length) && !window.confirm('저장하지 않고 닫을까요?')) return;
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const submit = async () => {
    if (!form.advertiserId) { setError('광고주를 골라 주세요.'); return; }
    if (!form.title.trim()) { setError('제목을 입력해 주세요.'); return; }
    setBusy(true); setError('');
    try { onDone(draft.editId ? await adTalkApi.edit(draft.editId, form) : await adTalkApi.create({ ...form, attachments: await toUploads(files) })); }
    catch (err) { setError(errorText(err, '저장하지 못했어요. 잠시 후 다시 시도해 주세요.')); setBusy(false); }
  };
  // 스마트폰에서 상단 바에 가리지 않도록 body에 바로 띄웁니다.
  return createPortal(
    <div className="modal-backdrop adt"><div className="modal-card schedule-editor adt-new-request" role="dialog" aria-modal="true" aria-label={draft.editId ? '요청 수정' : '새 요청'}>
      <div className="modal-title-row"><div><div className="modal-title">{draft.editId ? '요청 수정' : '새 요청'}</div><p>{draft.editId ? `고친 내용은 ${isAdvertiser ? '담당자' : '광고주'}에게도 보여요.` : isAdvertiser ? '담당 매니저에게 바로 전달돼요.' : '광고주에게 보이고, 광고주가 승인하거나 수정을 요청할 수 있어요.'}</p></div><button className="icon-btn" onClick={close} aria-label="닫기"><X size={17}/></button></div>
      <div className="adt-filters">{KINDS.map(k => <button type="button" key={k.key} aria-pressed={form.kind === k.key} onClick={() => set({ kind: k.key })}>{TALK_KIND_LABEL[k.key]}</button>)}</div>
      <div className="form-grid">
        {!isAdvertiser && !draft.editId && <label className="form-span-2">광고주<select value={form.advertiserId} onChange={e => set({ advertiserId: e.target.value })}><option value="">광고주 선택</option>{advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
        <label className="form-span-2">제목<input autoFocus maxLength={120} value={form.title} onChange={e => set({ title: e.target.value })} placeholder={kind.hint}/></label>
        {form.kind === 'budget' && <><label>기준<select value={form.budgetType} onChange={e => set({ budgetType: e.target.value as 'daily' | 'monthly' })}><option value="daily">하루 예산</option><option value="monthly">월 예산</option></select></label>
          <label>희망 금액(원)<input inputMode="numeric" value={form.budgetAmount} onChange={e => { const n = e.target.value.replace(/\D/g, '').slice(0, 12); set({ budgetAmount: n ? Number(n).toLocaleString('ko-KR') : '' }); }} placeholder="예: 50,000"/></label></>}
        <label>매체<select value={form.platform} onChange={e => set({ platform: e.target.value })}><option value="">상관없음</option>{PLATFORMS.map(p => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select></label>
        <label>희망 날짜<input type="date" value={form.dueOn} onChange={e => set({ dueOn: e.target.value })}/></label>
        <label className="form-span-2">내용<textarea rows={5} maxLength={4000} value={form.body} onChange={e => set({ body: e.target.value })} placeholder={kind.placeholder}/></label>
        {!draft.editId && <div className="form-span-2"><FilePicker files={files} onChange={setFiles} onError={setError}/></div>}
      </div>
      {error && <p className="adt-error" role="alert">{error}</p>}
      <div className="modal-actions"><button className="btn" onClick={close} disabled={busy}>취소</button><button className="btn btn-primary" onClick={() => void submit()} disabled={busy}>{busy ? '저장 중…' : draft.editId ? '저장' : '요청 보내기'}</button></div>
    </div></div>,
    document.body,
  );
}
