/**
 * 회사 업무 > 사내 채팅 (/work/chat). 직원끼리만 쓰는 대화방(1:1·그룹·부서).
 * 설계: "유니버스 사내 채팅 설계안"(2026-12-26 승인). 서버: lib/hub/chatRoutes.mjs
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Bell, BellOff, Check, Download, EyeOff, FileText, ListTodo, Loader2, LogOut, MessageCircle, MoreHorizontal, Paperclip, Pencil, Plus, RotateCcw, Search, Send, Settings2,
  Reply, ShieldCheck, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import { ModalPortal } from '../components/ModalPortal';
import { fileToAttachment } from '../control/hrApi';
import { pushState, turnOnPush, type PushState } from '../utils/webPush';
import { useChat } from '../features/chat/ChatProvider';
import {
  CHAT_REASON_TEXT, chatApi, fetchChatFile, newClientId,
  type AdminGroup, type AuditMessage, type AuditRoom, type ChatFile, type ChatMessage, type ChatPerson, type ChatRoom, type ChatStorageStatus, type ReactionKind,
} from '../features/chat/chatApi';
import { calendarApi, dueLabel, parseSlashTask, STATE_LABEL, type CalPerson } from '../features/calendar/calendarApi';
import { TaskCreateModal, TaskDetailModal } from '../features/calendar/TaskModals';
import { dismissSuggestion, dismissedSuggestions, mentionTaskFrom, SUGGEST_WINDOW_MS, type MentionTask } from '../features/chat/mentionTask';
import '../features/chat/chat.css';

const errorText = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);
const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const EDIT_WINDOW_MS = 5 * 60 * 1000;

const kstDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }) : '');
const kstClock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' }) : '');
function listTime(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
  if (d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }) === today) return kstClock(iso);
  return d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
}
const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const byId = (a: ChatMessage, b: ChatMessage) => (BigInt(a.id || '0') < BigInt(b.id || '0') ? -1 : 1);
const idGt = (a: string, b: string) => { try { return BigInt(a || '0') > BigInt(b || '0'); } catch { return false; } };
const isCoarse = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
const MENTION_ALL = 'all';
const mentionsMe = (m: ChatMessage, meKey: string) => Boolean(m.mentions?.includes(meKey) || m.mentions?.includes(MENTION_ALL));
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 글 속 '@이름'(부른 사람만)을 색으로 보여 줘요 */
function MessageText({ body, mentions, members, meKey }: { body: string; mentions?: string[]; members: Array<{ key: string; name: string }>; meKey: string }) {
  const names = new Map<string, string>();
  for (const k of mentions || []) {
    if (k === MENTION_ALL) names.set('전체', MENTION_ALL);
    else { const n = members.find(mm => mm.key === k)?.name; if (n) names.set(n, k); }
  }
  if (!names.size) return <div className="hchat-text">{body}</div>;
  const re = new RegExp(`@(${[...names.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})`, 'g');
  const parts: Array<string | { name: string; key: string }> = [];
  let last = 0;
  for (const hit of body.matchAll(re)) {
    if (hit.index! > last) parts.push(body.slice(last, hit.index));
    parts.push({ name: hit[1], key: names.get(hit[1]) || '' });
    last = hit.index! + hit[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return <div className="hchat-text">{parts.map((p, i) => (typeof p === 'string' ? p : <span key={i} className={`hchat-mention${p.key === meKey || p.key === MENTION_ALL ? ' is-me' : ''}`}>@{p.name}</span>))}</div>;
}
/** 커서 앞에 '@글자'를 치는 중이면 그 글자(없으면 null) */
export function mentionQueryAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const hit = /(^|[\s(\[{"'“‘,.:;!?·])@([^\s@]{0,20})$/.exec(before);
  if (!hit) return null;
  return { start: caret - hit[2].length - 1, query: hit[2] };
}
/** 붙여넣은 캡처는 이름이 'image.png'라서 알아보기 쉬운 이름으로 바꿔요 */
/** 답장할 메시지 앞부분 */
function replyPreview(m: ChatMessage) {
  return (m.body || '').replace(/\s+/g, ' ').slice(0, 60) || (m.files.length ? '파일' : m.kind === 'task' ? '할 일' : '');
}
function pastedFileName(f: File) {
  if (f.name && f.name !== 'image.png' && f.name !== 'image.jpg') return f.name;
  const d = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  return `캡처-${d}.${ext}`;
}

/** 메시지 목록에 새 것을 합치기(같은 id·같은 clientId는 한 번만) */
function mergeMessages(list: ChatMessage[], incoming: ChatMessage[]) {
  const map = new Map(list.filter(m => !m.pending || !incoming.some(i => i.clientId && i.clientId === m.clientId)).map(m => [m.id, m]));
  for (const m of incoming) map.set(m.id, { ...map.get(m.id), ...m, pending: false, failed: false });
  const real = [...map.values()].filter(m => !m.pending && !m.failed).sort(byId);
  const local = [...map.values()].filter(m => m.pending || m.failed);
  return [...real, ...local];
}

// ───────────────────────── 반응 ─────────────────────────
const REACTIONS: Array<{ kind: ReactionKind; label: string }> = [
  { kind: 'check', label: '체크' }, { kind: 'ok', label: 'OK' }, { kind: 'best', label: '최고' }, { kind: 'heart', label: '하트' },
];
/** 맨 아래 메시지에서 연 메뉴가 입력창에 가리지 않게 목록을 그만큼 올려요. */
const showWhole = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });
function ReactionMark({ kind, size }: { kind: ReactionKind; size: number }) {
  if (kind === 'check') return <Check size={size} aria-hidden="true" />;
  if (kind === 'ok') return <span className="hchat-ok-mark" aria-hidden="true">OK</span>;
  return <span className="hchat-emoji" style={{ fontSize: size }} aria-hidden="true">{kind === 'best' ? '👍' : '❤️'}</span>;
}

// ───────────────────────── 사진·파일 ─────────────────────────
function ChatImage({ file, onOpen }: { file: ChatFile; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true; let made = '';
    fetchChatFile(file.id, { inline: true }).then(b => { if (!alive) return; made = URL.createObjectURL(b); setUrl(made); }).catch(() => alive && setFailed(true));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [file.id]);
  if (failed) return <FileChip file={file} />;
  if (!url) return <div className="hchat-img-wait"><Loader2 size={16} className="hchat-spin" /></div>;
  return <button type="button" className="hchat-img" onClick={() => onOpen(url)} aria-label={`${file.name} 크게 보기`}><img src={url} alt={file.name} /></button>;
}
function FileChip({ file, reason }: { file: { id: string; name: string; size: number }; reason?: string }) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const blob = await fetchChatFile(file.id, { reason });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { window.alert(errorText(e, '파일을 받지 못했어요.')); } finally { setBusy(false); }
  };
  return (
    <button type="button" className="hchat-file" onClick={download} disabled={busy}>
      <FileText size={16} aria-hidden="true" />
      <span className="hchat-file-name">{file.name}</span>
      <span className="hchat-file-size">{sizeText(file.size)}</span>
      {busy ? <Loader2 size={14} className="hchat-spin" /> : <Download size={14} aria-hidden="true" />}
    </button>
  );
}

// ───────────────────────── 사람 고르기 ─────────────────────────
function PeoplePicker({ title, people, multiple, exclude = [], confirmLabel, withName, onClose, onDone }: {
  title: string; people: ChatPerson[]; multiple: boolean; exclude?: string[]; confirmLabel: string; withName?: boolean;
  onClose: () => void; onDone: (keys: string[], name: string) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shown = people.filter(p => !exclude.includes(p.key)).filter(p => !query.trim() || `${p.name}${p.title}${p.department}`.toLowerCase().includes(query.trim().toLowerCase()));
  const toggle = (key: string) => setPicked(list => (multiple ? (list.includes(key) ? list.filter(k => k !== key) : [...list, key]) : [key]));
  const submit = async () => {
    if (!picked.length) { setError(multiple ? '한 명 이상 골라 주세요.' : '대화할 사람을 골라 주세요.'); return; }
    if (withName && !name.trim()) { setError('방 이름을 적어 주세요.'); return; }
    setBusy(true); setError('');
    try { await onDone(picked, name.trim()); } catch (e) { setError(errorText(e, '처리하지 못했어요.')); setBusy(false); }
  };
  return (
    <ModalPortal onClose={onClose}>
      <div className="hchat-modal">
        <div className="hchat-modal-head"><h3>{title}</h3><button type="button" className="hchat-icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button></div>
        {withName && <label className="hchat-field"><span>방 이름</span><input value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="예: 3월 프로모션" autoFocus /></label>}
        <label className="hchat-field"><span>직원 찾기</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="이름·부서" autoFocus={!withName} /></label>
        <ul className="hchat-people">
          {shown.length === 0 && <li className="hchat-muted">고를 수 있는 직원이 없어요.</li>}
          {shown.map(p => (
            <li key={p.key}>
              <label className={picked.includes(p.key) ? 'is-picked' : ''}>
                <input type={multiple ? 'checkbox' : 'radio'} name="chat-person" checked={picked.includes(p.key)} onChange={() => toggle(p.key)} />
                <span className="hchat-avatar" aria-hidden="true">{p.name.slice(0, 1)}</span>
                <span className="hchat-person-name">{p.name}</span>
                <span className="hchat-muted">{[p.title, p.department].filter(Boolean).join(' · ')}</span>
              </label>
            </li>
          ))}
        </ul>
        {error && <p className="hchat-error">{error}</p>}
        <div className="hchat-modal-actions">
          <button type="button" className="hchat-btn" onClick={onClose}>취소</button>
          <button type="button" className="hchat-btn primary" onClick={submit} disabled={busy}>{busy ? '처리 중…' : confirmLabel}{multiple && picked.length ? ` (${picked.length})` : ''}</button>
        </div>
      </div>
    </ModalPortal>
  );
}

// ───────────────────────── 방 설정 ─────────────────────────
function RoomSettings({ room, me, isOwner, people, onClose, onChanged, onLeft }: {
  room: ChatRoom; me: string; isOwner: boolean; people: ChatPerson[]; onClose: () => void; onChanged: (r: ChatRoom) => void; onLeft: () => void;
}) {
  const [name, setName] = useState(room.name);
  const [error, setError] = useState('');
  const [inviting, setInviting] = useState(false);
  // 고정 방(전체방·경영지원방)은 대표님만 관리해요. 전체방 사람은 자동으로 맞춰져요.
  const fixed = room.systemKey;
  const canManage = fixed ? isOwner : room.kind === 'group' && (room.myRole === 'admin' || isOwner);
  const canInvite = canManage && fixed !== 'all' && fixed !== 'alerts' && !(fixed === 'mgmt' && room.members.length >= 2);
  const canRemove = canManage && fixed !== 'all' && fixed !== 'alerts';
  const act = async (fn: () => Promise<void>) => { setError(''); try { await fn(); } catch (e) { setError(errorText(e, '처리하지 못했어요.')); } };
  return (
    <ModalPortal onClose={onClose}>
      <div className="hchat-modal">
        <div className="hchat-modal-head"><h3>{room.kind === 'dm' ? '1:1 대화' : room.kind === 'dept' ? '부서방' : fixed ? '고정 방' : '그룹방'} 설정</h3><button type="button" className="hchat-icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button></div>
        {canManage && (
          <div className="hchat-row">
            <label className="hchat-field grow"><span>방 이름</span><input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
            <button type="button" className="hchat-btn" disabled={!name.trim() || name.trim() === room.name} onClick={() => act(async () => { const r = await chatApi.rename(room.id, name.trim()); onChanged(r.room); })}>이름 바꾸기</button>
          </div>
        )}
        {room.kind === 'dept' && <p className="hchat-muted">부서방은 조직·사업 권한의 부서 정보로 사람이 자동으로 맞춰져요.</p>}
        {fixed === 'all' && <p className="hchat-muted">전체방은 사내 채팅을 쓰는 직원이 모두 자동으로 들어와요. 새 직원은 자동으로 들어오고, 퇴사하면 빠져요.</p>}
        {fixed === 'mgmt' && <p className="hchat-muted">경영지원방은 대표님 포함 두 명만 들어가는 고정 방이에요. 사람은 대표님만 바꿀 수 있어요.</p>}
        {fixed === 'alerts' && <p className="hchat-muted">업무 알림방에는 새 업무요청·세금계산서·지출요청·하우투카 상담 알림이 와요. 대표님과 인사 담당 역할이 있는 직원이 자동으로 들어오고, 역할이 빠지면 자동으로 빠져요.</p>}
        <h4 className="hchat-sub">들어 있는 사람 {room.members.length}명</h4>
        <ul className="hchat-members">
          {room.members.map(mm => (
            <li key={mm.key}>
              <span className="hchat-avatar" aria-hidden="true">{mm.name.slice(0, 1)}</span>
              <span className="hchat-person-name">{mm.name}{mm.key === me ? ' (나)' : ''}</span>
              {mm.role === 'admin' && room.kind === 'group' && <span className="hchat-tag">관리</span>}
              {canRemove && mm.key !== me && mm.key !== 'owner' && (
                <button type="button" className="hchat-link danger" onClick={() => { if (window.confirm(`${mm.name}님을 이 방에서 내보낼까요?`)) void act(async () => { await chatApi.removeMember(room.id, mm.key); const r = await chatApi.room(room.id); onChanged(r.room); }); }}>내보내기</button>
              )}
            </li>
          ))}
        </ul>
        {error && <p className="hchat-error">{error}</p>}
        <div className="hchat-modal-actions spread">
          <div className="hchat-row">
            {canInvite && <button type="button" className="hchat-btn" onClick={() => setInviting(true)}><UserPlus size={15} /> 초대하기</button>}
            {canManage && !fixed && <button type="button" className="hchat-btn danger" onClick={() => { if (window.confirm('방을 닫을까요? 모든 사람의 목록에서 사라지고, 대화는 보관돼요.')) void act(async () => { await chatApi.archive(room.id); onLeft(); }); }}>방 닫기</button>}
          </div>
          <div className="hchat-row">
            {(room.kind === 'dm' || (room.kind === 'group' && !fixed)) && (
              <button type="button" className="hchat-btn" onClick={() => { if (window.confirm('내 목록에서만 숨길까요? 상대에게는 그대로 보이고, 대화도 남아요. 새 메시지가 오면 다시 보여요.')) void act(async () => { await chatApi.hide(room.id); onLeft(); }); }}><EyeOff size={15} /> 내 목록에서 숨기기</button>
            )}
            {room.kind === 'group' && !fixed && <button type="button" className="hchat-btn" onClick={() => { if (window.confirm('이 방에서 나갈까요?')) void act(async () => { await chatApi.removeMember(room.id, me); onLeft(); }); }}><LogOut size={15} /> 나가기</button>}
          </div>
        </div>
      </div>
      {inviting && (
        <PeoplePicker title="초대하기" people={people} multiple exclude={room.members.map(mm => mm.key)} confirmLabel="초대" onClose={() => setInviting(false)}
          onDone={async keys => { const r = await chatApi.invite(room.id, keys); onChanged(r.room); setInviting(false); }} />
      )}
    </ModalPortal>
  );
}

// ───────────────────────── 대표 관리(감사 열람 등) ─────────────────────────
function OwnerAdmin({ onClose, onJoined, onClosed }: { onClose: () => void; onJoined: (r: ChatRoom) => void; onClosed: (roomId: string) => void }) {
  const [tab, setTab] = useState<'access' | 'groups' | 'audit'>('access');
  const [access, setAccess] = useState<Array<{ key: string; name: string; title: string; enabled: boolean }> | null>(null);
  const [storage, setStorage] = useState<ChatStorageStatus | null>(null);
  const [groups, setGroups] = useState<AdminGroup[] | null>(null);
  const [reason, setReason] = useState('');
  const [auditRooms, setAuditRooms] = useState<AuditRoom[] | null>(null);
  const [auditRoom, setAuditRoom] = useState<AuditRoom | null>(null);
  const [auditMsgs, setAuditMsgs] = useState<AuditMessage[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    if (tab === 'access' && !access) chatApi.accessList().then(r => { setAccess(r.items); setStorage(r.storage || null); }).catch(e => setError(errorText(e, '불러오지 못했어요.')));
    if (tab === 'groups' && !groups) chatApi.groups().then(r => setGroups(r.items)).catch(e => setError(errorText(e, '불러오지 못했어요.')));
  }, [tab, access, groups]);
  const openAudit = async () => {
    setError('');
    try { const r = await chatApi.auditRooms(reason.trim()); setAuditRooms(r.items); setAuditRoom(null); setAuditMsgs(null); } catch (e) { setError(errorText(e, '열지 못했어요.')); }
  };
  const openAuditRoom = async (r: AuditRoom) => {
    setError('');
    try { const res = await chatApi.auditMessages(r.id, reason.trim()); setAuditRoom(r); setAuditMsgs(res.items); } catch (e) { setError(errorText(e, '열지 못했어요.')); }
  };
  return (
    <ModalPortal onClose={onClose} wide>
      <div className="hchat-modal wide">
        <div className="hchat-modal-head"><h3>사내 채팅 관리</h3><button type="button" className="hchat-icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button></div>
        <div className="hchat-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'access'} className={tab === 'access' ? 'is-on' : ''} onClick={() => setTab('access')}>쓸 수 있는 직원</button>
          <button type="button" role="tab" aria-selected={tab === 'groups'} className={tab === 'groups' ? 'is-on' : ''} onClick={() => setTab('groups')}>그룹·부서방</button>
          <button type="button" role="tab" aria-selected={tab === 'audit'} className={tab === 'audit' ? 'is-on' : ''} onClick={() => setTab('audit')}>감사 열람</button>
        </div>
        {error && <p className="hchat-error">{error}</p>}
        {tab === 'access' && (
          <div>
            <p className="hchat-muted">전체 광고주를 맡은 직원은 자동으로 쓸 수 있어요. 아래는 광고주 일부만 맡은 직원 계정이에요. 켜 준 사람만 사내 채팅을 써요.</p>
            {storage && (
              <p className={storage.problem ? 'hchat-error' : 'hchat-muted'}>
                {storage.mode === 'db' ? '첨부 보관: 유니버스 DB(구글 공유 드라이브 연결 전)'
                  : storage.problem ? `첨부 보관: 구글 공유 드라이브 연결 안 됨, 지금은 DB에 저장 중. ${storage.problem}`
                  : `첨부 보관: 구글 공유 드라이브${storage.driveName ? ` '${storage.driveName}'` : ''}`}
              </p>
            )}
            {!access ? <p className="hchat-muted">불러오는 중…</p> : access.length === 0 ? <p className="hchat-muted">해당하는 직원이 없어요.</p> : (
              <ul className="hchat-members">
                {access.map(a => (
                  <li key={a.key}>
                    <span className="hchat-avatar" aria-hidden="true">{a.name.slice(0, 1)}</span>
                    <span className="hchat-person-name">{a.name}</span><span className="hchat-muted">{a.title}</span>
                    <label className="hchat-switch"><input type="checkbox" checked={a.enabled} onChange={async e => {
                      const on = e.target.checked;
                      try { await chatApi.setAccess(a.key, on); setAccess(list => (list || []).map(x => (x.key === a.key ? { ...x, enabled: on } : x))); } catch (err) { setError(errorText(err, '바꾸지 못했어요.')); }
                    }} /> 사용</label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {tab === 'groups' && (
          <div>
            <p className="hchat-muted">들어가면 그 방 사람들에게 "대표님이 들어왔어요" 안내가 남아요. 그룹방은 들어가지 않고 바로 닫을 수 있어요. 닫으면 모두의 목록에서 사라지고, 대화는 보관돼 감사 열람에서 볼 수 있어요.</p>
            {!groups ? <p className="hchat-muted">불러오는 중…</p> : groups.length === 0 ? <p className="hchat-muted">아직 그룹·부서방이 없어요.</p> : (
              <ul className="hchat-members">
                {groups.map(g => (
                  <li key={g.id}>
                    <span className="hchat-tag">{g.systemKey ? '고정' : g.kind === 'dept' ? '부서' : '그룹'}</span>
                    <span className="hchat-person-name">{g.name}</span><span className="hchat-muted">{g.memberCount}명</span>
                    {g.joined ? <span className="hchat-muted">들어가 있음</span> : (
                      <button type="button" className="hchat-link" onClick={async () => { try { const r = await chatApi.join(g.id); setGroups(list => (list || []).map(x => (x.id === g.id ? { ...x, joined: true } : x))); onJoined(r.room); } catch (e) { setError(errorText(e, '들어가지 못했어요.')); } }}>들어가기</button>
                    )}
                    {g.kind === 'group' && !g.systemKey && (
                      <button type="button" className="hchat-link danger" onClick={async () => {
                        if (!window.confirm(`'${g.name}' 방을 닫을까요? 모든 사람의 목록에서 사라지고, 대화는 보관돼요.`)) return;
                        try { await chatApi.closeGroup(g.id); setGroups(list => (list || []).filter(x => x.id !== g.id)); onClosed(g.id); }
                        catch (e) { setError(errorText(e, '닫지 못했어요.')); }
                      }}>닫기</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {tab === 'audit' && (
          <div>
            <p className="hchat-muted">1:1 대화를 포함한 모든 대화와 지우기·고치기 전 원문을 볼 수 있어요. 여는 때마다 사유와 함께 감사 기록에 남아요.</p>
            <div className="hchat-row">
              <label className="hchat-field grow"><span>열람 사유(5자 이상)</span><input value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder="예: 거래처 분쟁 확인" /></label>
              <button type="button" className="hchat-btn primary" disabled={reason.trim().length < 5} onClick={openAudit}><ShieldCheck size={15} /> 목록 열기</button>
            </div>
            {auditRooms && !auditRoom && (
              <ul className="hchat-members">
                {auditRooms.map(r => (
                  <li key={r.id}>
                    <span className="hchat-tag">{r.kind === 'dm' ? '1:1' : r.kind === 'dept' ? '부서' : '그룹'}</span>
                    <span className="hchat-person-name">{r.kind === 'dm' ? r.members.map(mm => mm.name).join(' · ') : r.name}</span>
                    <span className="hchat-muted">메시지 {r.messageCount}개{r.archived ? ' · 닫힘' : ''}</span>
                    <button type="button" className="hchat-link" onClick={() => openAuditRoom(r)}>열기</button>
                  </li>
                ))}
              </ul>
            )}
            {auditRoom && auditMsgs && (
              <div className="hchat-audit">
                <button type="button" className="hchat-link" onClick={() => { setAuditRoom(null); setAuditMsgs(null); }}><ArrowLeft size={14} /> 목록으로</button>
                <ol>
                  {auditMsgs.map(mm => (
                    <li key={mm.id} className={mm.deletedAt ? 'is-deleted' : ''}>
                      <div className="hchat-audit-meta">{mm.kind === 'system' ? '안내' : mm.senderName} · {kstDay(mm.createdAt)} {kstClock(mm.createdAt)}{mm.deletedAt ? ' · 지움' : ''}{mm.editedAt ? ' · 고침' : ''}</div>
                      <div className="hchat-audit-body">{mm.body}</div>
                      {mm.files.map(f => <FileChip key={f.id} file={f} reason={reason.trim()} />)}
                      {mm.revisions.map((v, i) => <div key={i} className="hchat-audit-rev">{v.action === 'edit' ? '고치기 전' : '지우기 전'}: {v.oldBody || '(빈 내용)'}</div>)}
                    </li>
                  ))}
                  {auditMsgs.length === 0 && <li className="hchat-muted">메시지가 없어요.</li>}
                </ol>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalPortal>
  );
}

// ───────────────────────── 대화창 ─────────────────────────
/** 사이트 알림 카드: 첫 줄은 제목, '자세히 보기'는 그 항목을 열어요(사이트 안 주소만). */
function AlertCard({ message }: { message: ChatMessage }) {
  const navigate = useNavigate();
  const [title, ...rest] = message.body.split('\n');
  const link = message.link && message.link.startsWith('/') && !message.link.startsWith('//') ? message.link : '';
  return (
    <div className="hchat-alert">
      <span className="hchat-alert-label"><Bell size={12} aria-hidden="true" /> 유니버스 알림</span>
      <strong className="hchat-alert-title">{title}</strong>
      {rest.map((line, i) => <span key={i} className="hchat-alert-line">{line}</span>)}
      {link && <button type="button" className="hchat-btn small" onClick={() => navigate(link)}>자세히 보기</button>}
    </div>
  );
}

/** 할 일 카드: 제목·담당·마감, 담당자·맡긴 사람·대표는 바로 완료(다시 열기). 누르면 자세히 보기. */
export function TaskCard({ message, meKey, isOwner, onOpen, onError }: { message: ChatMessage; meKey: string; isOwner: boolean; onOpen: (taskId: string) => void; onError: (text: string) => void }) {
  const t = message.task;
  const [busy, setBusy] = useState(false);
  if (!t || t.deleted) {
    return <div className="hchat-taskcard is-gone"><span className="hchat-taskcard-label"><ListTodo size={12} aria-hidden="true" /> 할 일</span><span className="hchat-muted">지운 할 일이에요.</span></div>;
  }
  const can = isOwner || t.assigneeKey === meKey || t.createdBy === meKey;
  const toggle = async () => {
    setBusy(true);
    try { await calendarApi.updateTask(t.id, { done: t.status !== 'done' }); } catch (e) { onError(errorText(e, '바꾸지 못했어요.')); } finally { setBusy(false); }
  };
  return (
    <div className={`hchat-taskcard ${t.state}`}>
      <span className="hchat-taskcard-label"><ListTodo size={12} aria-hidden="true" /> 할 일 <span className={`hcal-state ${t.state}`}>{STATE_LABEL[t.state]}</span></span>
      <button type="button" className={`hchat-taskcard-title${t.status === 'done' ? ' is-done' : ''}`} onClick={() => onOpen(t.id)}>{t.title}</button>
      <span className="hchat-taskcard-line">담당 {t.assigneeName}{t.assigneeKey === meKey ? ' (나)' : ''} · {dueLabel(t.dueOn, t.dueTime)}</span>
      {t.status === 'done' && t.doneByName && <span className="hchat-taskcard-line">{t.doneByName}님이 완료했어요</span>}
      <div className="hchat-row">
        {can && (t.status === 'done'
          ? <button type="button" className="hchat-btn small" disabled={busy} onClick={toggle}><RotateCcw size={13} /> 다시 열기</button>
          : <button type="button" className="hchat-btn small primary" disabled={busy} onClick={toggle}><Check size={13} /> 완료</button>)}
        <button type="button" className="hchat-btn small" onClick={() => onOpen(t.id)}>자세히</button>
      </div>
    </div>
  );
}

/** 내가 누군가를 부르며 부탁한 메시지 아래: '할 일로 등록할까요?' (나한테만 보여요) */
function TaskSuggest({ message, task, members, onEdit, onDismiss, onCreated, onError }: {
  message: ChatMessage; task: MentionTask; members: Array<{ key: string; name: string }>; onEdit: () => void; onDismiss: () => void; onCreated: () => void; onError: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const names = task.assignees.map(k => members.find(mm => mm.key === k)?.name || '직원').join(', ');
  const create = async () => {
    setBusy(true);
    try {
      await calendarApi.createTasks({ ...task, roomId: message.roomId, sourceMessageId: message.id });
      onCreated();
    } catch (e) { onError(errorText(e, '할 일을 등록하지 못했어요.')); setBusy(false); }
  };
  return (
    <div className="hchat-suggest" role="group" aria-label="할 일로 등록할까요?">
      <span className="hchat-taskcard-label"><ListTodo size={12} aria-hidden="true" /> 할 일로 등록할까요?</span>
      <strong>{task.title}</strong>
      <span className="hchat-taskcard-line">담당 {names}{task.assignees.length > 1 ? ' (각각 등록)' : ''} · {dueLabel(task.dueOn, task.dueTime)}</span>
      <div className="hchat-row">
        <button type="button" className="hchat-btn small primary" disabled={busy} onClick={create}><Check size={13} /> {busy ? '등록 중…' : '등록'}</button>
        <button type="button" className="hchat-btn small" disabled={busy} onClick={onEdit}>고쳐서 등록</button>
        <button type="button" className="hchat-link" disabled={busy} onClick={onDismiss}>안 할래요</button>
      </div>
    </div>
  );
}

function Conversation({ room, meKey, isOwner, people, onBack, onRoomChanged, onLeft }: {
  room: ChatRoom; meKey: string; isOwner: boolean; people: ChatPerson[]; onBack: () => void; onRoomChanged: (r: ChatRoom) => void; onLeft: () => void;
}) {
  const { subscribe, setFocus, refreshTotal } = useChat();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [readMap, setReadMap] = useState<Record<string, string>>(() => Object.fromEntries(room.members.map(mm => [mm.key, mm.lastReadId])));
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Array<{ key: string; name: string; size: number; status: 'uploading' | 'done' | 'error'; id?: string; error?: string; preview?: string }>>([]);
  const [mention, setMention] = useState<{ start: number; query: string; index: number } | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [dragging, setDragging] = useState(false);
  // 끌기 표시는 파일을 방 위에서 끌고 있는 동안만 보여요. 끌기 중에는 dragover가 계속 오니,
  // 0.3초 동안 안 오면(방 밖으로 나감·다른 곳에 놓음·끌기 취소) 저절로 꺼져요. 놓기·Esc·창 밖으로 나가도 바로 꺼져요.
  const dragTimer = useRef<number | null>(null);
  const stopDragging = useCallback(() => {
    if (dragTimer.current) { window.clearTimeout(dragTimer.current); dragTimer.current = null; }
    setDragging(false);
  }, []);
  const keepDragging = useCallback(() => {
    setDragging(true);
    if (dragTimer.current) window.clearTimeout(dragTimer.current);
    dragTimer.current = window.setTimeout(() => { dragTimer.current = null; setDragging(false); }, 300);
  }, []);
  useEffect(() => {
    if (!dragging) return;
    const end = () => stopDragging();
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') stopDragging(); };
    window.addEventListener('drop', end); window.addEventListener('dragend', end); window.addEventListener('blur', end);
    window.addEventListener('mouseup', end); window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('drop', end); window.removeEventListener('dragend', end); window.removeEventListener('blur', end);
      window.removeEventListener('mouseup', end); window.removeEventListener('keydown', onKey);
    };
  }, [dragging, stopDragging]);
  useEffect(() => () => { if (dragTimer.current) window.clearTimeout(dragTimer.current); }, []);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [menuFor, setMenuFor] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [showMute, setShowMute] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<ChatMessage[] | null>(null);
  const [highlight, setHighlight] = useState('');
  const [viewer, setViewer] = useState('');
  // 할 일: 올리기 창(제목·출처 메시지 미리 채움), 자세히 보기
  const [taskDraft, setTaskDraft] = useState<{ title: string; sourceMessageId?: string; suggested?: MentionTask } | null>(null);
  const [suggestOff, setSuggestOff] = useState<string[]>(dismissedSuggestions);
  const [taskOpen, setTaskOpen] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const keepScroll = useRef<{ height: number; top: number } | null>(null);
  const lastRead = useRef(room.lastReadId);
  const fileInput = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // 할 일 담당자 후보: 이 방에 지금 들어 있는 사람(나 포함)
  const roomPeople: CalPerson[] = useMemo(() => room.members.map(mm => ({ key: mm.key, name: mm.name, title: mm.title, department: '' })), [room.members]);
  const messagesRef = useRef<ChatMessage[] | null>(null);
  messagesRef.current = messages;
  const latestId = useMemo(() => [...(messages || [])].reverse().find(m => !m.pending && !m.failed)?.id || '0', [messages]);

  const load = useCallback(async () => {
    try {
      const r = await chatApi.messages(room.id);
      setMessages(r.items); setHasMore(r.hasMore); atBottom.current = true;
    } catch (e) { setError(errorText(e, '대화를 불러오지 못했어요.')); }
  }, [room.id]);
  useEffect(() => { setMessages(null); setHighlight(''); setSearchOpen(false); setSearchResults(null); setReplyTarget(null); void load(); }, [load]);
  useEffect(() => { setReadMap(Object.fromEntries(room.members.map(mm => [mm.key, mm.lastReadId]))); }, [room.members]);
  useEffect(() => { setFocus(room.id); return () => setFocus(null); }, [room.id, setFocus]);

  // 새 메시지 받기(실시간) + 연결이 없을 때 20초 확인
  useEffect(() => subscribe(ev => {
    if (ev.type === 'message' || ev.type === 'update') {
      if (ev.roomId !== room.id) return;
      setMessages(list => (list ? mergeMessages(list, [ev.message]) : list));
    } else if (ev.type === 'read') {
      if (ev.roomId === room.id) setReadMap(m => ({ ...m, [ev.userKey]: idGt(ev.lastReadId, m[ev.userKey] || '0') ? ev.lastReadId : m[ev.userKey] }));
    } else if (ev.type === 'poll' || ev.type === 'reconnected') {
      const last = [...(messagesRef.current || [])].reverse().find(m => !m.pending && !m.failed)?.id;
      if (!last) return;
      chatApi.messages(room.id, { after: last }).then(r => { if (r.items.length) setMessages(l => (l ? mergeMessages(l, r.items) : l)); }).catch(() => {});
    }
  }), [subscribe, room.id]);

  // 맨 아래에 있으면 새 메시지가 올 때 따라 내려가고, 위 메시지를 불러오면 보던 자리를 지킵니다.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !messages) return;
    if (keepScroll.current) { el.scrollTop = el.scrollHeight - keepScroll.current.height + keepScroll.current.top; keepScroll.current = null; return; }
    if (highlight) { document.getElementById(`hchat-msg-${highlight}`)?.scrollIntoView({ block: 'center' }); return; }
    if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, highlight]);

  // 읽음 표시: 화면이 보이고 맨 아래쯤이면 마지막 메시지까지 읽음으로
  const markRead = useCallback(() => {
    if (document.visibilityState !== 'visible' || !atBottom.current) return;
    if (!idGt(latestId, lastRead.current)) return;
    lastRead.current = latestId;
    chatApi.read(room.id, latestId).then(() => refreshTotal()).catch(() => {});
  }, [latestId, room.id, refreshTotal]);
  useEffect(() => { markRead(); }, [markRead]);
  useEffect(() => { const f = () => markRead(); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [markRead]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) markRead();
    if (el.scrollTop < 60 && hasMore && !loadingOlder && messages?.length) void loadOlder();
  };
  const loadOlder = async () => {
    const first = messages?.find(m => !m.pending);
    if (!first) return;
    setLoadingOlder(true);
    try {
      const el = listRef.current;
      const r = await chatApi.messages(room.id, { before: first.id });
      if (el) keepScroll.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages(list => mergeMessages(list || [], r.items)); setHasMore(r.hasMore);
    } catch { /* 다음에 다시 */ } finally { setLoadingOlder(false); }
  };

  const uploading = files.some(f => f.status === 'uploading');
  const addFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    await uploadFiles(list);
  };
  // 파일 고르기·캡처 붙여넣기·끌어다 놓기가 모두 같은 길로 올라가요(10MB·5개 제한 같음)
  const uploadFiles = async (input: File[]) => {
    const list = input;
    if (!list.length || room.readOnly) return;
    if (files.length + list.length > MAX_FILES) { setError(`파일은 한 번에 ${MAX_FILES}개까지 보낼 수 있어요.`); return; }
    setError('');
    for (const f of list) {
      const key = newClientId();
      const name = pastedFileName(f);
      if (f.size > MAX_FILE_BYTES) { setFiles(x => [...x, { key, name, size: f.size, status: 'error', error: '10MB 넘음' }]); continue; }
      const preview = /^image\/(png|jpe?g|gif|webp)$/i.test(f.type) ? URL.createObjectURL(f) : undefined;
      setFiles(x => [...x, { key, name, size: f.size, status: 'uploading', preview }]);
      try {
        const att = await fileToAttachment(f.name === name ? f : new File([f], name, { type: f.type }));
        const r = await chatApi.upload(room.id, att);
        setFiles(x => x.map(it => (it.key === key ? { ...it, status: 'done', id: r.file.id } : it)));
      } catch (err) {
        setFiles(x => x.map(it => (it.key === key ? { ...it, status: 'error', error: errorText(err, '올리지 못함') } : it)));
      }
    }
  };

  const send = async (retry?: ChatMessage) => {
    if (room.readOnly) return;
    // '/할일 제목' 은 보내지 않고 할 일 올리기 창을 열어요.
    const slash = retry ? null : parseSlashTask(text);
    if (slash !== null && !files.length) { setTaskDraft({ title: slash }); setText(''); return; }
    const body = retry ? retry.body : text;
    const fileIds = retry ? [] : files.filter(f => f.status === 'done' && f.id).map(f => f.id as string);
    if (!body.trim() && !fileIds.length) return;
    if (!retry && uploading) { setError('파일을 다 올린 뒤 보내 주세요.'); return; }
    const clientId = retry?.clientId || newClientId();
    const reply = retry ? (retry.replyTo || null) : (replyTarget ? { id: replyTarget.id, senderName: replyTarget.senderName, preview: replyPreview(replyTarget), deleted: false } : null);
    const temp: ChatMessage = { id: `local-${clientId}`, roomId: room.id, senderKey: meKey, senderName: '', kind: fileIds.length ? 'file' : 'text', body, createdAt: new Date().toISOString(), editedAt: null, deleted: false, files: [], pending: true, clientId, replyTo: reply };
    setMessages(list => [...(list || []).filter(m => m.clientId !== clientId), temp]);
    if (!retry) { setText(''); setFiles([]); setReplyTarget(null); }
    atBottom.current = true;
    setError('');
    try {
      const r = await chatApi.send(room.id, body, clientId, fileIds, reply?.id);
      setMessages(list => mergeMessages((list || []).filter(m => m.clientId !== clientId), [{ ...r.message, clientId }]));
      lastRead.current = r.message.id;
    } catch (e) {
      setMessages(list => (list || []).map(m => (m.clientId === clientId ? { ...m, pending: false, failed: true } : m)));
      setError(errorText(e, '보내지 못했어요.'));
    }
    textRef.current?.focus();
  };
  // @멘션: '@'를 치면 이 방 사람(나 빼고)과 @전체(1:1 제외)를 골라 넣어요
  const mentionOptions = useMemo(() => {
    if (!mention) return [] as Array<{ key: string; name: string }>;
    const q = mention.query.trim();
    const people = room.members.filter(mm => mm.key !== meKey).map(mm => ({ key: mm.key, name: mm.name }));
    const all = room.kind !== 'dm' ? [{ key: MENTION_ALL, name: '전체' }] : [];
    return [...all, ...people].filter(p => !q || p.name.includes(q)).slice(0, 8);
  }, [mention, room.members, room.kind, meKey]);
  const onTextChange = (value: string, caret: number) => {
    setText(value);
    const hit = mentionQueryAt(value, caret);
    setMention(hit ? { ...hit, index: 0 } : null);
  };
  const pickMention = (p: { key: string; name: string }) => {
    if (!mention) return;
    const el = textRef.current;
    const caret = el ? el.selectionStart : text.length;
    const insert = `@${p.name} `;
    const next = text.slice(0, mention.start) + insert + text.slice(caret);
    setText(next); setMention(null);
    const pos = mention.start + insert.length;
    window.setTimeout(() => { el?.focus(); el?.setSelectionRange(pos, pos); }, 0);
  };
  // 캡처 붙여넣기(Ctrl+V): 클립보드에 사진이 있으면 파일로 올려요. 글만 있으면 원래대로 붙여넣어요.
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (editing) return;
    const imgs = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/'));
    if (!imgs.length) return;
    e.preventDefault();
    void uploadFiles(imgs);
  };
  const onDrop = (e: React.DragEvent) => {
    stopDragging();
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    if (!editing) void uploadFiles(Array.from(e.dataTransfer.files));
  };
  const saveEdit = async () => {
    if (!editing) return;
    try {
      const r = await chatApi.edit(editing.id, text);
      setMessages(list => (list ? mergeMessages(list, [r.message]) : list));
      setEditing(null); setText('');
    } catch (e) { setError(errorText(e, '고치지 못했어요.')); }
  };
  const remove = async (m: ChatMessage) => {
    setMenuFor('');
    if (!window.confirm('이 메시지를 지울까요? 대화에는 "삭제된 메시지"로 보여요.')) return;
    try { const r = await chatApi.remove(m.id); setMessages(list => (list ? mergeMessages(list, [r.message]) : list)); } catch (e) { setError(errorText(e, '지우지 못했어요.')); }
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && mentionOptions.length && !e.nativeEvent.isComposing) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMention(m => (m ? { ...m, index: (m.index + 1) % mentionOptions.length } : m)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMention(m => (m ? { ...m, index: (m.index - 1 + mentionOptions.length) % mentionOptions.length } : m)); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(mentionOptions[Math.min(mention.index, mentionOptions.length - 1)]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setMention(null); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isCoarse()) {
      e.preventDefault();
      if (editing) void saveEdit(); else void send();
    }
    if (e.key === 'Escape' && editing) { setEditing(null); setText(''); }
    else if (e.key === 'Escape' && replyTarget) setReplyTarget(null);
  };
  const runSearch = async () => {
    if (searchText.trim().length < 2) { setSearchResults([]); return; }
    try { const r = await chatApi.search(room.id, searchText.trim()); setSearchResults(r.items); } catch (e) { setError(errorText(e, '찾지 못했어요.')); }
  };
  // 체크·OK 표시: 누르면 붙고 다시 누르면 빠져요
  const react = async (m: ChatMessage, kind: ReactionKind) => {
    setMenuFor('');
    try { const r = await chatApi.react(m.id, kind); setMessages(list => (list ? mergeMessages(list, [r.message]) : list)); } catch (e) { setError(errorText(e, '표시하지 못했어요.')); }
  };
  const startReply = (m: ChatMessage) => { setMenuFor(''); setEditing(null); setReplyTarget(m); window.setTimeout(() => textRef.current?.focus(), 0); };
  const nameOf = (key: string) => room.members.find(mm => mm.key === key)?.name || (key === meKey ? '나' : '퇴사한 직원');
  const jumpTo = async (id: string) => {
    try {
      const r = await chatApi.messages(room.id, { around: id });
      atBottom.current = false;
      setMessages(r.items); setHasMore(true); setHighlight(id);
      window.setTimeout(() => setHighlight(h => (h === id ? '' : h)), 4000);
    } catch (e) { setError(errorText(e, '그 메시지로 가지 못했어요.')); }
  };
  const mute = async (until: '1h' | 'today' | 'forever' | 'off') => {
    setShowMute(false);
    try { const r = await chatApi.mute(room.id, until); onRoomChanged(r.room); refreshTotal(); } catch (e) { setError(errorText(e, '바꾸지 못했어요.')); }
  };

  /** 내 메시지마다: 1:1은 '읽음', 그룹·부서방은 안 읽은 사람 수 */
  const unreadFor = (m: ChatMessage) => {
    if (m.senderKey !== meKey || m.pending || m.failed || m.kind === 'system') return null;
    const others = room.members.filter(mm => mm.key !== meKey);
    const notRead = others.filter(mm => !idGt(readMap[mm.key] || '0', String(BigInt(m.id) - 1n))).length;
    if (room.kind === 'dm') return notRead === 0 ? '읽음' : null;
    return notRead > 0 ? String(notRead) : null;
  };

  /** 할 일 제안: 내가 하루 안에 보낸 멘션 메시지만, 이미 만들었거나 '안 할래요'를 눌렀으면 빼요 */
  const suggestionFor = (m: ChatMessage) => {
    if (m.senderKey !== meKey || m.deleted || m.pending || m.failed || m.hasTask || room.readOnly || (m.kind !== 'text' && m.kind !== 'file') || !m.mentions?.length) return null;
    if (!m.createdAt || Date.now() - new Date(m.createdAt).getTime() > SUGGEST_WINDOW_MS || suggestOff.includes(m.id)) return null;
    return mentionTaskFrom({ body: m.body, mentions: m.mentions, members: room.members, createdAt: m.createdAt });
  };
  /** 할 일을 만든 뒤: 그 메시지의 제안 카드를 지우고 방에 올라간 할 일 카드를 바로 불러와요 */
  const afterTaskCreated = (sourceMessageId?: string) => {
    atBottom.current = true;
    if (sourceMessageId) setMessages(l => (l ? l.map(x => (x.id === sourceMessageId ? { ...x, hasTask: true } : x)) : l));
    chatApi.messages(room.id, { after: latestId }).then(r => setMessages(l => (l ? mergeMessages(l, r.items) : l))).catch(() => {});
  };

  let lastDay = '';
  return (
    <section className={`hchat-conv${dragging ? ' is-dragging' : ''}`} aria-label={`${room.title} 대화`}
      onDragOver={e => { if (Array.from(e.dataTransfer?.types || []).includes('Files') && !room.readOnly) { e.preventDefault(); keepDragging(); } }}
      onDragLeave={e => { const next = e.relatedTarget as Node | null; if (!next || !e.currentTarget.contains(next)) stopDragging(); }} onDrop={onDrop}>
      {dragging && <div className="hchat-drop" aria-hidden="true">여기에 놓으면 파일을 올려요</div>}
      <header className="hchat-conv-head">
        <button type="button" className="hchat-icon-btn hchat-back" onClick={onBack} aria-label="대화 목록으로"><ArrowLeft size={18} /></button>
        <div className="hchat-conv-title">
          <strong>{room.title}</strong>
          <span className="hchat-muted">{room.kind === 'dm' ? '1:1' : `${room.kind === 'dept' ? '부서방' : room.systemKey ? '고정 방' : '그룹방'} · ${room.members.length}명`}{room.muted ? ' · 알림 꺼짐' : ''}</span>
        </div>
        <button type="button" className="hchat-icon-btn" onClick={() => setSearchOpen(v => !v)} aria-label="대화 검색"><Search size={18} /></button>
        <div className="hchat-pop-wrap">
          <button type="button" className="hchat-icon-btn" onClick={() => setShowMute(v => !v)} aria-label="알림 설정">{room.muted ? <BellOff size={18} /> : <Bell size={18} />}</button>
          {showMute && (
            <div className="hchat-pop" role="menu">
              {room.muted && <button type="button" role="menuitem" onClick={() => mute('off')}>알림 켜기</button>}
              <button type="button" role="menuitem" onClick={() => mute('1h')}>1시간 끄기</button>
              <button type="button" role="menuitem" onClick={() => mute('today')}>오늘 끄기</button>
              <button type="button" role="menuitem" onClick={() => mute('forever')}>계속 끄기</button>
            </div>
          )}
        </div>
        <button type="button" className="hchat-icon-btn" onClick={() => setShowSettings(true)} aria-label="방 설정"><Settings2 size={18} /></button>
      </header>
      {searchOpen && (
        <div className="hchat-search">
          <div className="hchat-row">
            <input value={searchText} onChange={e => setSearchText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void runSearch(); }} placeholder="이 방에서 찾기(두 글자 이상)" autoFocus />
            <button type="button" className="hchat-btn" onClick={runSearch}>찾기</button>
          </div>
          {searchResults && (
            <ul className="hchat-search-results">
              {searchResults.length === 0 && <li className="hchat-muted">찾는 내용이 없어요.</li>}
              {searchResults.map(r => (
                <li key={r.id}><button type="button" onClick={() => jumpTo(r.id)}><span className="hchat-muted">{r.senderName} · {listTime(r.createdAt)}</span><span>{r.body || r.files.map(f => f.name).join(', ')}</span></button></li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="hchat-list" ref={listRef} onScroll={onScroll} onClick={() => setMenuFor('')}>
        {messages === null && <p className="hchat-center hchat-muted"><Loader2 size={16} className="hchat-spin" /> 불러오는 중…</p>}
        {hasMore && messages && <button type="button" className="hchat-older" onClick={loadOlder} disabled={loadingOlder}>{loadingOlder ? '불러오는 중…' : '이전 대화 더 보기'}</button>}
        {messages && messages.length === 0 && <p className="hchat-center hchat-muted">첫 메시지를 보내 보세요.</p>}
        {messages?.map(m => {
          const day = kstDay(m.createdAt);
          const showDay = day !== lastDay; lastDay = day;
          const mine = m.senderKey === meKey;
          const badge = unreadFor(m);
          const suggested = suggestionFor(m);
          const canEdit = mine && !m.deleted && !m.pending && !m.failed && m.kind !== 'system' && m.createdAt && Date.now() - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS;
          return (
            <div key={m.clientId || m.id}>
              {showDay && <div className="hchat-day"><span>{day}</span></div>}
              {m.kind === 'system' ? <div className="hchat-system">{m.body}</div> : (
                <div id={`hchat-msg-${m.id}`} className={`hchat-msg${mine ? ' mine' : ''}${highlight === m.id ? ' is-hit' : ''}`}>
                  {!mine && <span className="hchat-avatar" aria-hidden="true">{(m.senderName || '?').slice(0, 1)}</span>}
                  <div className="hchat-msg-main">
                    {!mine && room.kind !== 'dm' && <div className="hchat-sender">{m.senderName}</div>}
                    <div className="hchat-bubble-row">
                      {mine && (
                        <div className="hchat-meta">
                          {m.failed ? <button type="button" className="hchat-link danger" onClick={() => send(m)}>다시 보내기</button> : m.pending ? <span>보내는 중</span> : <>{badge && <span className={badge === '읽음' ? 'hchat-read' : 'hchat-unread'}>{badge}</span>}<span>{kstClock(m.createdAt)}</span></>}
                        </div>
                      )}
                      <div className={`hchat-bubble${m.deleted ? ' is-deleted' : ''}${m.kind === 'alert' ? ' is-alert' : ''}${m.kind === 'task' ? ' is-task' : ''}${!mine && !m.deleted && mentionsMe(m, meKey) ? ' is-mention' : ''}`}>
                        {m.deleted ? '삭제된 메시지' : (
                          <>
                            {m.replyTo && (
                              <button type="button" className="hchat-quote" onClick={() => { if (!m.replyTo!.deleted) void jumpTo(m.replyTo!.id); }} disabled={m.replyTo.deleted} title={m.replyTo.deleted ? undefined : '원래 메시지로 가기'}>
                                <strong>{m.replyTo.deleted ? '원래 메시지' : (m.replyTo.senderName || '직원')}</strong>
                                <span>{m.replyTo.deleted ? '삭제된 메시지예요' : m.replyTo.preview}</span>
                              </button>
                            )}
                            {m.kind === 'alert' ? <AlertCard message={m} /> : m.kind === 'task' ? <TaskCard message={m} meKey={meKey} isOwner={isOwner} onOpen={setTaskOpen} onError={setError} /> : m.body && <MessageText body={m.body} mentions={m.mentions} members={room.members} meKey={meKey} />}
                            {m.files.length > 0 && <div className="hchat-files">{m.files.map(f => (f.image ? <ChatImage key={f.id} file={f} onOpen={setViewer} /> : <FileChip key={f.id} file={f} />))}</div>}
                            {m.editedAt && <span className="hchat-edited">(고침)</span>}
                          </>
                        )}
                      </div>
                      {!mine && <div className="hchat-meta"><span>{kstClock(m.createdAt)}</span></div>}
                      {!m.deleted && !m.pending && !m.failed && !room.readOnly && (
                        <div className={`hchat-pop-wrap hchat-msg-more${mine ? '' : ' other'}`}>
                          <button type="button" className="hchat-icon-btn small" aria-label="메시지 메뉴" onClick={e => { e.stopPropagation(); setMenuFor(v => (v === m.id ? '' : m.id)); }}><MoreHorizontal size={15} /></button>
                          {menuFor === m.id && (
                            <div className="hchat-pop" role="menu" ref={showWhole} onClick={e => e.stopPropagation()}>
                              <div className="hchat-react-pick" role="group" aria-label="반응 남기기">
                                {REACTIONS.map(({ kind, label }) => {
                                  const on = Boolean(m.reactions?.[kind]?.includes(meKey));
                                  return <button key={kind} type="button" role="menuitemcheckbox" aria-checked={on} className={on ? 'is-on' : ''} title={on ? `${label} 빼기` : label} aria-label={label} onClick={() => void react(m, kind)}><ReactionMark kind={kind} size={16} /></button>;
                                })}
                              </div>
                              <button type="button" role="menuitem" onClick={() => startReply(m)}><Reply size={14} /> 답장</button>
                              {m.kind !== 'task' && !(mine && m.kind === 'alert') && <button type="button" role="menuitem" onClick={() => { setMenuFor(''); setTaskDraft({ title: (m.body.split('\n')[0] || m.files[0]?.name || '').slice(0, 200), sourceMessageId: m.id }); }}><ListTodo size={14} /> 할 일로 만들기</button>}
                              {mine && canEdit && m.body && m.kind !== 'alert' && m.kind !== 'task' && <button type="button" role="menuitem" onClick={() => { setEditing(m); setText(m.body); setMenuFor(''); textRef.current?.focus(); }}><Pencil size={14} /> 고치기</button>}
                              {mine && m.kind !== 'alert' && m.kind !== 'task' && <button type="button" role="menuitem" className="danger" onClick={() => remove(m)}><Trash2 size={14} /> 지우기</button>}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {!m.deleted && REACTIONS.some(({ kind }) => m.reactions?.[kind]?.length) && (
                      <div className="hchat-reacts">
                        {REACTIONS.map(({ kind, label }) => {
                          const keys = m.reactions?.[kind] || [];
                          if (!keys.length) return null;
                          const minePressed = keys.includes(meKey);
                          const names = keys.map(nameOf).join(', ');
                          return (
                            <button key={kind} type="button" className={`hchat-react${minePressed ? ' is-mine' : ''}`} onClick={() => { if (!room.readOnly) void react(m, kind); }}
                              title={`${label}: ${names}`} aria-label={`${label} ${keys.length}명: ${names}${minePressed ? ', 나도 누름' : ''}`}>
                              <ReactionMark kind={kind} size={12} /> {keys.length}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {suggested && (
                      <TaskSuggest message={m} task={suggested} members={room.members} onError={setError}
                        onEdit={() => setTaskDraft({ title: suggested.title, sourceMessageId: m.id, suggested })}
                        onDismiss={() => setSuggestOff(dismissSuggestion(m.id))}
                        onCreated={() => afterTaskCreated(m.id)} />
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {error && <p className="hchat-error hchat-pad">{error}</p>}
      {room.readOnly ? <div className="hchat-readonly">상대가 퇴사했거나 채팅을 쓸 수 없어서 읽기만 할 수 있어요.</div> : (
        <div className="hchat-composer">
          {editing && <div className="hchat-editing">메시지 고치는 중 <button type="button" className="hchat-link" onClick={() => { setEditing(null); setText(''); }}>취소</button></div>}
          {!editing && replyTarget && (
            <div className="hchat-replying">
              <span><strong>{replyTarget.senderKey === meKey ? '나' : replyTarget.senderName}</strong>님에게 답장 · {replyPreview(replyTarget)}</span>
              <button type="button" className="hchat-icon-btn small" aria-label="답장 취소" onClick={() => setReplyTarget(null)}><X size={14} /></button>
            </div>
          )}
          {files.length > 0 && (
            <div className="hchat-pending-files">
              {files.map(f => (
                <span key={f.key} className={`hchat-pending-file ${f.status}`}>
                  {f.preview ? <img src={f.preview} alt="" className="hchat-pending-thumb" /> : f.status === 'uploading' ? <Loader2 size={13} className="hchat-spin" /> : <Paperclip size={13} />}
                  {f.preview && f.status === 'uploading' && <Loader2 size={13} className="hchat-spin" />}
                  {f.name} {f.status === 'error' ? `· ${f.error}` : `· ${sizeText(f.size)}`}
                  <button type="button" aria-label={`${f.name} 빼기`} onClick={() => setFiles(x => x.filter(it => it.key !== f.key))}><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
          <div className="hchat-compose-row">
            {!editing && <button type="button" className="hchat-icon-btn" onClick={() => fileInput.current?.click()} aria-label="파일 첨부"><Paperclip size={18} /></button>}
            {!editing && <button type="button" className="hchat-icon-btn" onClick={() => { const slash = parseSlashTask(text); setTaskDraft({ title: slash ?? '' }); if (slash !== null) setText(''); }} aria-label="할 일 올리기" title="할 일 올리기 (/할일)"><ListTodo size={18} /></button>}
            <input ref={fileInput} type="file" multiple hidden onChange={addFiles} />
            {mention && mentionOptions.length > 0 && (
              <ul className="hchat-mention-pop" role="listbox" aria-label="부를 사람">
                {mentionOptions.map((p, i) => (
                  <li key={p.key} role="option" aria-selected={i === mention.index}>
                    <button type="button" className={i === mention.index ? 'is-on' : ''} onMouseDown={e => { e.preventDefault(); pickMention(p); }}>
                      <span className="hchat-avatar small" aria-hidden="true">{p.key === MENTION_ALL ? '@' : p.name.slice(0, 1)}</span>
                      {p.key === MENTION_ALL ? '전체 (이 방 모두)' : p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <textarea ref={textRef} value={text} onChange={e => onTextChange(e.target.value, e.target.selectionStart)} onKeyDown={onKeyDown} onPaste={onPaste} onBlur={() => window.setTimeout(() => setMention(null), 150)} rows={1} maxLength={4000}
              placeholder={isCoarse() ? '메시지 입력 · @이름 · /할일' : '메시지 입력 (Enter 보내기 · Shift+Enter 줄바꿈 · @이름으로 부르기 · 캡처 붙여넣기 · /할일)'} aria-label="메시지 입력" />
            <button type="button" className="hchat-send" onClick={() => (editing ? saveEdit() : send())} disabled={uploading || (!text.trim() && !files.some(f => f.status === 'done'))} aria-label={editing ? '고친 내용 저장' : '보내기'}>
              {editing ? <Pencil size={17} /> : <Send size={17} />}
            </button>
          </div>
        </div>
      )}
      {showSettings && <RoomSettings room={room} me={meKey} isOwner={isOwner} people={people} onClose={() => setShowSettings(false)} onChanged={r => { onRoomChanged(r); }} onLeft={() => { setShowSettings(false); onLeft(); }} />}
      {viewer && <ModalPortal onClose={() => setViewer('')} wide><div className="hchat-viewer"><img src={viewer} alt="첨부 사진" /><button type="button" className="hchat-btn" onClick={() => setViewer('')}>닫기</button></div></ModalPortal>}
      {taskDraft && (
        <TaskCreateModal people={roomPeople} me={meKey} roomId={room.id} roomTitle={room.title} sourceMessageId={taskDraft.sourceMessageId} defaultTitle={taskDraft.title}
          defaultNote={taskDraft.suggested?.note} defaultDue={taskDraft.suggested?.dueOn || ''} defaultDueTime={taskDraft.suggested?.dueTime || ''}
          defaultAssignees={taskDraft.suggested ? taskDraft.suggested.assignees : room.kind === 'dm' ? roomPeople.filter(p => p.key !== meKey).map(p => p.key) : []}
          onClose={() => setTaskDraft(null)}
          onCreated={() => { const source = taskDraft.sourceMessageId; setTaskDraft(null); afterTaskCreated(source); }} />
      )}
      {taskOpen && <TaskDetailModal taskId={taskOpen} me={meKey} people={roomPeople} onClose={() => setTaskOpen('')} onChanged={() => {}} />}
    </section>
  );
}

// ───────────────────────── 화면 전체 ─────────────────────────
export function StaffChatPage() {
  const { me, subscribe, refreshTotal, refreshMe } = useChat();
  const [rooms, setRooms] = useState<ChatRoom[] | null>(null);
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [params, setParams] = useSearchParams();
  const roomId = params.get('room') || '';
  const [filter, setFilter] = useState('');
  const [picker, setPicker] = useState<'' | 'dm' | 'group'>('');
  const [showAdmin, setShowAdmin] = useState(false);
  const [error, setError] = useState('');
  const [push, setPush] = useState<PushState | null>(null);
  const [acking, setAcking] = useState(false);

  const allowed = Boolean(me?.enabled && me.allowed);
  const loadRooms = useCallback(async () => {
    try { const r = await chatApi.rooms(); setRooms(r.items); } catch (e) { setError(errorText(e, '대화 목록을 불러오지 못했어요.')); }
  }, []);
  useEffect(() => { if (allowed) { void loadRooms(); chatApi.people().then(r => setPeople(r.items)).catch(() => {}); pushState().then(setPush).catch(() => setPush('unsupported')); } }, [allowed, loadRooms]);

  // 목록 맞추기: 새 메시지는 그 방을 위로 올리고 숫자를 더해요. 방이 바뀌면 다시 불러요.
  useEffect(() => subscribe(ev => {
    if (ev.type === 'message') {
      setRooms(list => {
        if (!list) return list;
        const found = list.find(r => r.id === ev.roomId);
        if (!found) { void loadRooms(); return list; }
        const m = ev.message;
        const mine = m.senderKey === me?.userKey;
        const viewing = ev.roomId === roomId && document.visibilityState === 'visible';
        const next = { ...found, lastMessageId: m.id, lastMessageAt: m.createdAt, lastPreview: m.deleted ? '삭제된 메시지' : (m.body || (m.files.length ? '파일' : '')).replace(/\s+/g, ' ').slice(0, 80), lastSender: m.kind === 'system' ? '' : m.senderName,
          unread: mine || viewing || m.kind === 'system' ? found.unread : found.unread + 1,
          mentioned: found.mentioned || (!mine && !viewing && !m.deleted && mentionsMe(m, me?.userKey || '')) };
        return [next, ...list.filter(r => r.id !== ev.roomId)];
      });
    } else if (ev.type === 'room' || ev.type === 'reconnected' || ev.type === 'poll') {
      void loadRooms();
    } else if (ev.type === 'read' && ev.userKey === me?.userKey) {
      setRooms(list => (list ? list.map(r => (r.id === ev.roomId ? { ...r, unread: 0, mentioned: false, lastReadId: ev.lastReadId } : r)) : list));
    }
  }), [subscribe, loadRooms, roomId, me?.userKey]);

  // 방을 열면 목록 숫자를 0으로
  useEffect(() => { if (roomId) setRooms(list => (list ? list.map(r => (r.id === roomId ? { ...r, unread: 0, mentioned: false } : r)) : list)); }, [roomId]);

  const selectRoom = (id: string) => setParams(prev => { const n = new URLSearchParams(prev); if (id) n.set('room', id); else n.delete('room'); return n; });
  const current = rooms?.find(r => r.id === roomId) || null;
  // 주소의 방이 목록에 없으면(나간 방·알림 링크) 한 번 따로 불러와요
  useEffect(() => {
    if (!roomId || !rooms || current) return;
    chatApi.room(roomId).then(r => setRooms(list => (list && !list.some(x => x.id === r.room.id) ? [r.room, ...list] : list))).catch(() => { setError('그 대화방을 열 수 없어요. 나갔거나 닫힌 방이에요.'); selectRoom(''); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, rooms, current]);

  const shown = useMemo(() => (rooms || []).filter(r => !filter.trim() || `${r.title}${r.members.map(m => m.name).join('')}`.toLowerCase().includes(filter.trim().toLowerCase())), [rooms, filter]);
  const upsertRoom = (r: ChatRoom) => setRooms(list => (list ? [r, ...list.filter(x => x.id !== r.id)] : [r]));

  if (!me) return <div className="hchat-page"><p className="hchat-center hchat-muted"><Loader2 size={16} className="hchat-spin" /> 불러오는 중…</p></div>;
  if (!me.enabled) return <div className="hchat-page"><div className="hchat-empty"><MessageCircle size={28} /><p>사내 채팅이 아직 켜져 있지 않아요.</p></div></div>;
  if (!me.allowed) return <div className="hchat-page"><div className="hchat-empty"><MessageCircle size={28} /><p>{CHAT_REASON_TEXT[me.reason || ''] || '사내 채팅을 쓸 수 없는 계정이에요.'}</p></div></div>;

  return (
    <div className={`hchat-page${roomId ? ' has-room' : ''}`}>
      {!me.noticeAcked && (
        <ModalPortal onClose={() => {}}>
          <div className="hchat-modal">
            <div className="hchat-modal-head"><h3>사내 채팅 안내</h3></div>
            <p>사내 채팅은 회사 업무용 대화예요. 대화와 파일은 보관되고, 필요하면 대표님이 확인할 수 있어요. 확인하는 때는 사유와 함께 기록이 남아요.</p>
            <p className="hchat-muted">광고주·외부 사람과의 대화, 회사 메일·공지는 지금처럼 네이버웍스를 써 주세요.</p>
            <div className="hchat-modal-actions">
              <button type="button" className="hchat-btn primary" disabled={acking} onClick={async () => { setAcking(true); try { await chatApi.ackNotice(); refreshMe(); } catch (e) { setError(errorText(e, '저장하지 못했어요.')); } finally { setAcking(false); } }}>확인했어요</button>
            </div>
          </div>
        </ModalPortal>
      )}
      <aside className="hchat-side" aria-label="대화 목록">
        <div className="hchat-side-head">
          <h2>사내 채팅</h2>
          <div className="hchat-row">
            {me.isOwner && <button type="button" className="hchat-icon-btn" onClick={() => setShowAdmin(true)} aria-label="사내 채팅 관리"><ShieldCheck size={18} /></button>}
            <button type="button" className="hchat-icon-btn" onClick={() => setPicker('group')} aria-label="그룹방 만들기"><Users size={18} /></button>
            <button type="button" className="hchat-icon-btn primary" onClick={() => setPicker('dm')} aria-label="1:1 대화 시작"><Plus size={18} /></button>
          </div>
        </div>
        <input className="hchat-filter" value={filter} onChange={e => setFilter(e.target.value)} placeholder="대화방·이름 찾기" aria-label="대화방 찾기" />
        {push === 'off' && (
          <button type="button" className="hchat-push" onClick={async () => { try { await turnOnPush(); setPush('on'); } catch (e) { setError(errorText(e, '알림을 켜지 못했어요.')); } }}>
            <Bell size={15} /> 새 메시지 알림 받기
          </button>
        )}
        {push === 'ios-home' && <p className="hchat-muted hchat-pad">아이폰은 홈 화면에 추가한 앱에서만 알림을 받을 수 있어요.</p>}
        {error && <p className="hchat-error hchat-pad">{error}</p>}
        <ul className="hchat-rooms">
          {rooms === null && <li className="hchat-muted hchat-pad">불러오는 중…</li>}
          {rooms && shown.length === 0 && <li className="hchat-muted hchat-pad">{rooms.length ? '찾는 대화방이 없어요.' : '아직 대화가 없어요. 오른쪽 위 + 로 시작해 보세요.'}</li>}
          {shown.map(r => (
            <li key={r.id}>
              <button type="button" className={`hchat-room${r.id === roomId ? ' is-on' : ''}`} onClick={() => selectRoom(r.id)}>
                <span className={`hchat-avatar${r.kind !== 'dm' ? ' group' : ''}`} aria-hidden="true">{r.kind === 'dm' ? r.title.slice(0, 1) : <Users size={15} />}</span>
                <span className="hchat-room-main">
                  <span className="hchat-room-top"><strong>{r.title}</strong>{r.systemKey && <span className="hchat-tag">고정</span>}{r.kind !== 'dm' && <span className="hchat-muted">{r.members.length}</span>}{r.muted && <BellOff size={12} aria-label="알림 꺼짐" />}<span className="hchat-room-time">{listTime(r.lastMessageAt)}</span></span>
                  <span className="hchat-room-bottom"><span className="hchat-room-preview">{r.lastSender && r.kind !== 'dm' ? `${r.lastSender}: ` : ''}{r.lastPreview}</span>{r.mentioned && r.id !== roomId && <span className="hchat-at" title="나를 부른 메시지가 있어요" aria-label="나를 부른 메시지">@</span>}{r.unread > 0 && r.id !== roomId && <span className={`hchat-count${r.muted ? ' muted' : ''}`}>{r.unread > 99 ? '99+' : r.unread}</span>}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <main className="hchat-main">
        {current ? (
          <Conversation key={current.id} room={current} meKey={me.userKey || ''} isOwner={Boolean(me.isOwner)} people={people}
            onBack={() => selectRoom('')} onRoomChanged={upsertRoom} onLeft={() => { selectRoom(''); void loadRooms(); refreshTotal(); }} />
        ) : <div className="hchat-empty"><MessageCircle size={28} /><p>왼쪽에서 대화방을 고르거나 새 대화를 시작해 보세요.</p></div>}
      </main>
      {picker === 'dm' && <PeoplePicker title="1:1 대화 시작" people={people} multiple={false} confirmLabel="대화 시작" onClose={() => setPicker('')} onDone={async keys => { const r = await chatApi.openDm(keys[0]); upsertRoom(r.room); selectRoom(r.room.id); setPicker(''); }} />}
      {picker === 'group' && <PeoplePicker title="그룹방 만들기" people={people} multiple withName confirmLabel="만들기" onClose={() => setPicker('')} onDone={async (keys, name) => { const r = await chatApi.createGroup(name, keys); upsertRoom(r.room); selectRoom(r.room.id); setPicker(''); }} />}
      {showAdmin && <OwnerAdmin onClose={() => setShowAdmin(false)} onJoined={r => { upsertRoom(r); }} onClosed={id => { setRooms(list => (list ? list.filter(x => x.id !== id) : list)); if (roomId === id) selectRoom(''); refreshTotal(); }} />}
    </div>
  );
}

export default StaffChatPage;
