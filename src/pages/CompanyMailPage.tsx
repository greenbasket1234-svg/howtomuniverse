import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import DOMPurify from 'dompurify';
import { ArrowLeft, Download, Paperclip, Search } from 'lucide-react';
import { API_BASE } from '../config/runtime';
import { apiFetch } from '../hooks/useApi';
import { ControlPanel } from '../control/ControlUi';
import '../styles/company-mail.css';

type Config = {
  ready: boolean; isOwner: boolean; own: string | null; domains: string[];
  mailboxes?: { address: string; name: string }[];
  setup?: { clientId: string | null; clientEmail: string | null; scope: string };
};
type Summary = { id: string; from: string; to: string; subject: string; date: string | null; snippet: string; unread: boolean };
type Detail = Summary & { cc: string; text: string | null; html: string | null; attachments: { id: string; name: string; size: number }[] };
type Folder = 'inbox' | 'sent' | 'all';
type ApiError = Error & { code?: string };

const FOLDERS: [Folder, string][] = [['inbox', '받은 메일'], ['sent', '보낸 메일'], ['all', '전체']];
const kst = (v: string | null) => (v ? new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const kstFull = (v: string | null) => (v ? new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'long', timeStyle: 'short' }) : '');
/** "홍길동 <a@b.c>" → 홍길동 */
const personName = (v: string) => v.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '').trim() || v;
const fileSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const SETUP_CODES = ['MAIL_NOT_AUTHORIZED', 'GMAIL_API_OFF', 'MAIL_NO_KEY'];

/**
 * 메일 본문을 격리된 틀(iframe)에 넣을 문서로 만듭니다. 스크립트는 거르고(DOMPurify) 틀에서도 막습니다(sandbox + CSP).
 * 외부 이미지는 본인 메일함에서만 바로 보여요. 불러오면 보낸 쪽이 열어 본 사실을 알 수 있어, 대표가 직원 메일을 볼 때는 막아 둡니다.
 */
export function mailFrameHtml(html: string, showImages: boolean): string {
  const clean = DOMPurify.sanitize(html, { FORBID_TAGS: ['form', 'input', 'button', 'meta', 'base', 'link', 'iframe', 'object', 'embed'], ALLOW_DATA_ATTR: false });
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${showImages ? ' https: http:' : ''}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><base target="_blank"><style>body{margin:0;padding:4px;font:14px/1.6 system-ui,sans-serif;color:#16161d;word-break:break-word}img{max-width:100%;height:auto}</style></head><body>${clean}</body></html>`;
}

/** HOWTOM HQ > 메일: 회사 Gmail 읽기 전용. 내용은 저장하지 않고 열 때마다 Gmail에서 불러옵니다. */
export function CompanyMailPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [mailbox, setMailbox] = useState('');
  const [typed, setTyped] = useState('');
  const [folder, setFolder] = useState<Folder>('inbox');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Summary[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [openId, setOpenId] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [images, setImages] = useState(false);
  const [views, setViews] = useState<{ at: string; kind: string }[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ text: string; setup: boolean } | null>(null);
  const [detailError, setDetailError] = useState('');
  const listRun = useRef(0);
  const openRun = useRef(0);

  useEffect(() => {
    apiFetch<Config>('/mail/config').then(c => {
      setConfig(c);
      setMailbox(c.own || '');
      if (!c.ready || !c.own) setLoading(false);
    }).catch((e: Error) => { setError({ text: e.message, setup: false }); setLoading(false); });
  }, []);

  const load = useCallback(async (pageToken?: string) => {
    if (!config?.ready || !mailbox) return;
    const run = ++listRun.current;
    setLoading(true); setError(null);
    if (!pageToken) { setItems([]); setNext(null); }
    try {
      const p = new URLSearchParams({ mailbox, folder, q: search, ...(pageToken ? { pageToken } : {}) });
      const r = await apiFetch<{ messages: Summary[]; nextPageToken: string | null }>(`/mail/messages?${p}`);
      if (run !== listRun.current) return; // 그 사이 다른 메일함·검색으로 바꿨으면 버립니다.
      setItems(prev => (pageToken ? [...prev, ...r.messages] : r.messages));
      setNext(r.nextPageToken);
    } catch (e) {
      if (run === listRun.current) setError({ text: (e as Error).message, setup: SETUP_CODES.includes((e as ApiError).code || '') });
    } finally { if (run === listRun.current) setLoading(false); }
  }, [config, mailbox, folder, search]);
  const closeMail = () => { openRun.current++; setOpenId(''); setDetail(null); setDetailError(''); };
  useEffect(() => { closeMail(); void load(); }, [load]);

  const open = async (id: string) => {
    const run = ++openRun.current;
    setOpenId(id); setDetail(null); setDetailError(''); setImages(Boolean(config?.own) && mailbox.toLowerCase() === config?.own?.toLowerCase());
    try {
      const d = await apiFetch<Detail>(`/mail/messages/${id}?${new URLSearchParams({ mailbox })}`);
      if (run === openRun.current) setDetail(d);
    } catch (e) { if (run === openRun.current) setDetailError((e as Error).message); }
  };

  const download = async (file: { id: string; name: string }) => {
    setDetailError('');
    try {
      const token = localStorage.getItem('acc_token');
      const r = await fetch(`${API_BASE}/mail/messages/${openId}/attachments/${encodeURIComponent(file.id)}?${new URLSearchParams({ mailbox })}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || '첨부 파일을 받지 못했어요.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url; a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { setDetailError((e as Error).message); }
  };

  const frame = useMemo(() => (detail?.html ? mailFrameHtml(detail.html, images) : ''), [detail, images]);
  const pickOther = (e: FormEvent) => {
    e.preventDefault();
    const v = typed.trim().toLowerCase();
    if (v) setMailbox(v.includes('@') ? v : `${v}@${config?.domains[0]}`);
  };
  const showSetup = Boolean(config?.isOwner && config.setup && (!config.ready || error?.setup));

  return (
    <div className="ctrl-page">
      <header className="page-header"><h1>메일</h1><p>회사 Gmail을 읽기 전용으로 보여줘요. 메일은 서버에 저장하지 않고, 여기서 열어도 Gmail의 안 읽음 표시는 그대로예요.</p></header>

      {config && !config.isOwner && (
        <div className="hq-mail-note">
          대표는 업무상 필요할 때 회사 메일을 볼 수 있고, 볼 때마다 기록이 남아요.{' '}
          {config.own && (views === null
            ? <button type="button" className="co-more" onClick={() => apiFetch<{ views: { at: string; kind: string }[] }>('/mail/views').then(r => setViews(r.views)).catch((e: Error) => setError({ text: e.message, setup: false }))}>내 메일함 열람 기록 보기</button>
            : views.length === 0 ? '아직 열람 기록이 없어요.' : <ul>{views.map(v => <li key={`${v.at}${v.kind}`}>{kstFull(v.at)} · {v.kind}</li>)}</ul>)}
        </div>
      )}

      {config?.isOwner && config.ready && (
        <div className="hq-mail-tools">
          <label>메일함 <select value={mailbox} onChange={e => setMailbox(e.target.value)}>
            {!mailbox && <option value="">고르세요</option>}
            {mailbox && !config.mailboxes?.some(m => m.address === mailbox) && <option value={mailbox}>{mailbox}</option>}
            {config.mailboxes?.map(m => <option key={m.address} value={m.address}>{m.name} ({m.address})</option>)}
          </select></label>
          <form onSubmit={pickOther}><input value={typed} onChange={e => setTyped(e.target.value)} placeholder="다른 회사 주소" aria-label="다른 회사 메일 주소"/><button type="submit" className="btn secondary">열기</button></form>
          {mailbox && mailbox !== config.own && <span className="ctrl-status warning">열람 기록이 남아요</span>}
        </div>
      )}

      {showSetup && config?.setup && (
        <ControlPanel title="Google 설정이 필요해요" description="처음 한 번만 하면 돼요.">
          {config.setup.clientEmail ? (
            <ol className="hq-mail-setup">
              <li>서비스 계정 <b>{config.setup.clientEmail}</b>이 있는 Google Cloud 프로젝트에서 Gmail API를 사용 설정해요.</li>
              <li>Google 관리 콘솔 &gt; 보안 &gt; 액세스 및 데이터 관리 &gt; API 제어 &gt; 도메인 전체 위임 관리에서 새로 추가를 눌러요.</li>
              <li>클라이언트 ID: <code>{config.setup.clientId || 'Google Cloud의 서비스 계정 화면에 있는 숫자 ID'}</code></li>
              <li>OAuth 범위: <code>{config.setup.scope}</code></li>
            </ol>
          ) : <p className="ctrl-muted">서버에 구글 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 없어요.</p>}
        </ControlPanel>
      )}
      {config && !config.ready && !config.isOwner && <div className="ctrl-empty">회사 메일 보기는 아직 준비 중이에요.</div>}
      {config?.ready && !mailbox && <div className="ctrl-empty">{config.isOwner ? '메일함을 고르거나, 회사 Google 계정으로 로그인하면 내 메일함이 바로 열려요.' : '로그아웃한 뒤 로그인 화면에서 Google 로그인으로 들어오면 내 회사 메일이 여기에 보여요.'}</div>}
      {error && <div className="ctrl-form-error" role="alert">{error.text}</div>}

      {config?.ready && mailbox && !error?.setup && (
        <div className={`hq-mail${openId ? ' is-open' : ''}`}>
          <section className="hq-mail-list" aria-label="메일 목록">
            <div className="hq-mail-bar">
              {FOLDERS.map(([k, label]) => <button key={k} type="button" className={`ctrl-chip${folder === k ? ' active' : ''}`} aria-pressed={folder === k} onClick={() => setFolder(k)}>{label}</button>)}
              <form onSubmit={e => { e.preventDefault(); setSearch(query.trim()); }}><input value={query} onChange={e => setQuery(e.target.value)} placeholder="메일 검색" aria-label="메일 검색"/><button type="submit" className="btn secondary" aria-label="검색"><Search size={15}/></button></form>
            </div>
            {items.map(m => (
              <button key={m.id} type="button" className={`hq-mail-item${m.unread ? ' unread' : ''}${openId === m.id ? ' active' : ''}`} onClick={() => void open(m.id)}>
                <span><b>{personName(folder === 'sent' ? m.to : m.from) || '(주소 없음)'}</b><time>{kst(m.date)}</time></span>
                <strong>{m.subject || '(제목 없음)'}</strong>
                <small>{m.snippet}</small>
              </button>
            ))}
            {loading && <p className="hq-mail-state">메일을 불러오고 있어요.</p>}
            {!loading && !error && items.length === 0 && <p className="hq-mail-state">{search ? '검색 결과가 없어요.' : '메일이 없어요.'}</p>}
            {!loading && next && <button type="button" className="btn secondary hq-mail-more" onClick={() => void load(next)}>더 보기</button>}
          </section>
          <section className="hq-mail-view" aria-label="메일 내용">
            {!openId && <p className="hq-mail-state">왼쪽에서 메일을 고르세요.</p>}
            {openId && <button type="button" className="hq-mail-back" onClick={closeMail}><ArrowLeft size={16}/> 목록</button>}
            {detailError && <div className="ctrl-form-error" role="alert">{detailError}</div>}
            {openId && !detail && !detailError && <p className="hq-mail-state">메일을 불러오고 있어요.</p>}
            {detail && (
              <>
                <h2>{detail.subject || '(제목 없음)'}</h2>
                <dl><dt>보낸 사람</dt><dd>{detail.from}</dd><dt>받는 사람</dt><dd>{detail.to}</dd>{detail.cc && <><dt>참조</dt><dd>{detail.cc}</dd></>}<dt>날짜</dt><dd>{kstFull(detail.date)}</dd></dl>
                {detail.attachments.length > 0 && <div className="hq-mail-files">{detail.attachments.map(f => <button key={f.id} type="button" className="btn secondary" onClick={() => void download(f)}><Paperclip size={14}/> {f.name} ({fileSize(f.size)}) <Download size={14}/></button>)}</div>}
                {detail.html
                  ? <>
                      {!images && /<img|background/i.test(detail.html) && <p className="hq-mail-img">다른 직원의 메일이라 외부 이미지를 막았어요. 불러오면 보낸 쪽에 읽은 것으로 표시될 수 있어요. <button type="button" className="co-more" onClick={() => setImages(true)}>이미지 보기</button></p>}
                      <iframe title="메일 본문" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={frame}/>
                    </>
                  : <pre>{detail.text || '(내용 없음)'}</pre>}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
