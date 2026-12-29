/** 사내 직원 채팅 API (서버: lib/hub/chatRoutes.mjs) */
import { apiFetch } from '../../hooks/useApi';
import { API_BASE } from '../../config/runtime';

export type ReactionKind = 'check' | 'ok' | 'best' | 'heart';
export type ChatMe = { enabled: boolean; allowed?: boolean; reason?: string; userKey?: string; name?: string; isOwner?: boolean; noticeAcked?: boolean; live?: boolean };
export type ChatMember = { key: string; name: string; title: string; role: 'admin' | 'member'; lastReadId: string };
export type ChatRoom = {
  id: string; kind: 'dm' | 'group' | 'dept'; systemKey: 'all' | 'mgmt' | 'alerts' | null; title: string; name: string; departmentId: string | null; myRole: 'admin' | 'member';
  muted: boolean; mutedUntil: string | null; unread: number; mentioned?: boolean; lastReadId: string; lastMessageId: string | null; lastMessageAt: string | null;
  lastPreview: string; lastSender: string; readOnly: boolean; members: ChatMember[];
};
export type ChatFile = { id: string; name: string; mime: string; size: number; image: boolean };
/** 할 일 카드(kind 'task')에 붙는 그 할 일의 지금 상태(서버: lib/hub/tasks.mjs taskCardFromRow) */
export type ChatTaskCard = {
  id: string; title: string; assigneeKey: string; assigneeName: string; createdBy: string; createdByName: string;
  dueOn: string | null; dueTime: string | null; status: 'open' | 'done'; state: 'done' | 'overdue' | 'today' | 'upcoming' | 'nodue' | 'deleted'; doneByName: string; deleted: boolean;
};
export type ChatMessage = {
  id: string; roomId: string; senderKey: string; senderName: string; kind: 'text' | 'file' | 'system' | 'alert' | 'task'; body: string;
  /** 할 일 카드면 그 할 일(지운 할 일이면 deleted) */
  task?: ChatTaskCard | null;
  /** 알림(kind 'alert')의 '자세히 보기' 사이트 안 주소 */
  link?: string | null;
  /** 이 메시지가 부른 사람(user_key, @전체는 'all') */
  mentions?: string[];
  /** 체크·OK 표시를 누른 사람 */
  reactions?: Partial<Record<ReactionKind, string[]>>;
  /** 답장한 원래 메시지 */
  replyTo?: { id: string; senderName: string; preview: string; deleted: boolean } | null;
  createdAt: string | null; editedAt: string | null; deleted: boolean; files: ChatFile[];
  /** 이 메시지로 이미 할 일을 만들었나 */
  hasTask?: boolean;
  /** 화면에서만: 보내는 중·실패 */
  pending?: boolean; failed?: boolean; clientId?: string;
};
export type ChatPerson = { key: string; name: string; title: string; department: string };
export type AdminGroup = { id: string; kind: 'group' | 'dept'; name: string; systemKey: 'all' | 'mgmt' | 'alerts' | null; memberCount: number; joined: boolean; lastMessageAt: string | null };
export type AuditRoom = { id: string; kind: string; name: string; archived: boolean; lastMessageAt: string | null; messageCount: number; members: Array<{ key: string; name: string; left: boolean }> };
export type AuditMessage = {
  id: string; senderKey: string; senderName: string; kind: string; body: string; createdAt: string; editedAt: string | null; deletedAt: string | null;
  files: Array<{ id: string; name: string; mime: string; size: number }>; revisions: Array<{ action: 'edit' | 'delete'; oldBody: string; changedBy: string; changedAt: string }>;
};

const j = (body: unknown) => JSON.stringify(body);
const q = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) s.set(k, v);
  const t = s.toString();
  return t ? `?${t}` : '';
};

/** 첨부 보관 위치(대표 관리 화면에 표시) */
export type ChatStorageStatus = { mode: 'drive' | 'db'; driveName?: string; problem?: string };

export const chatApi = {
  me: () => apiFetch<ChatMe>('/chat/me'),
  ackNotice: () => apiFetch<{ ok: true }>('/chat/notice-ack', { method: 'POST', body: '{}' }),
  people: () => apiFetch<{ items: ChatPerson[] }>('/chat/people'),
  unread: () => apiFetch<{ total: number }>('/chat/unread'),
  rooms: () => apiFetch<{ items: ChatRoom[]; total: number; live: boolean }>('/chat/rooms'),
  room: (id: string) => apiFetch<{ room: ChatRoom }>(`/chat/rooms/${id}`),
  openDm: (userKey: string) => apiFetch<{ room: ChatRoom }>('/chat/rooms', { method: 'POST', body: j({ kind: 'dm', userKey }) }),
  createGroup: (name: string, members: string[]) => apiFetch<{ room: ChatRoom }>('/chat/rooms', { method: 'POST', body: j({ kind: 'group', name, members }) }),
  rename: (id: string, name: string) => apiFetch<{ room: ChatRoom }>(`/chat/rooms/${id}`, { method: 'PATCH', body: j({ name }) }),
  messages: (id: string, opts: { before?: string; after?: string; around?: string } = {}) => apiFetch<{ items: ChatMessage[]; hasMore: boolean }>(`/chat/rooms/${id}/messages${q(opts)}`),
  send: (id: string, body: string, clientId: string, fileIds: string[] = [], replyTo?: string) => apiFetch<{ message: ChatMessage }>(`/chat/rooms/${id}/messages`, { method: 'POST', body: j({ body, clientId, fileIds, ...(replyTo ? { replyTo } : {}) }) }),
  react: (messageId: string, kind: ReactionKind) => apiFetch<{ message: ChatMessage }>(`/chat/messages/${messageId}/reactions`, { method: 'POST', body: j({ kind }) }),
  upload: (id: string, file: { name: string; mime: string; data: string }) => apiFetch<{ file: ChatFile }>(`/chat/rooms/${id}/files`, { method: 'POST', body: j(file) }),
  read: (id: string, lastId: string) => apiFetch<{ lastReadId: string; total: number }>(`/chat/rooms/${id}/read`, { method: 'POST', body: j({ lastId }) }),
  mute: (id: string, until: '1h' | 'today' | 'forever' | 'off') => apiFetch<{ room: ChatRoom; total: number }>(`/chat/rooms/${id}/mute`, { method: 'POST', body: j({ until }) }),
  invite: (id: string, userKeys: string[]) => apiFetch<{ room: ChatRoom; added: number }>(`/chat/rooms/${id}/members`, { method: 'POST', body: j({ userKeys }) }),
  removeMember: (id: string, key: string) => apiFetch<{ ok: true }>(`/chat/rooms/${id}/members/${encodeURIComponent(key)}`, { method: 'DELETE' }),
  archive: (id: string) => apiFetch<{ ok: true }>(`/chat/rooms/${id}/archive`, { method: 'POST', body: '{}' }),
  hide: (id: string) => apiFetch<{ ok: true; total: number }>(`/chat/rooms/${id}/hide`, { method: 'POST', body: '{}' }),
  join: (id: string) => apiFetch<{ room: ChatRoom }>(`/chat/rooms/${id}/join`, { method: 'POST', body: '{}' }),
  search: (id: string, text: string) => apiFetch<{ items: ChatMessage[] }>(`/chat/rooms/${id}/search${q({ q: text })}`),
  edit: (messageId: string, body: string) => apiFetch<{ message: ChatMessage }>(`/chat/messages/${messageId}`, { method: 'PATCH', body: j({ body }) }),
  remove: (messageId: string) => apiFetch<{ message: ChatMessage }>(`/chat/messages/${messageId}`, { method: 'DELETE' }),
  presence: (connId: string, roomId: string | null, visible: boolean) => apiFetch<{ ok: boolean }>('/chat/presence', { method: 'POST', body: j({ connId, roomId, visible }) }),
  // 대표 전용
  accessList: () => apiFetch<{ items: Array<{ key: string; name: string; title: string; enabled: boolean }>; storage?: ChatStorageStatus }>('/chat/admin/access'),
  setAccess: (userKey: string, enabled: boolean) => apiFetch<{ ok: true }>('/chat/admin/access', { method: 'POST', body: j({ userKey, enabled }) }),
  groups: () => apiFetch<{ items: AdminGroup[] }>('/chat/admin/groups'),
  closeGroup: (id: string) => apiFetch<{ ok: true }>(`/chat/admin/groups/${id}/close`, { method: 'POST', body: '{}' }),
  auditRooms: (reason: string) => apiFetch<{ items: AuditRoom[] }>(`/chat/admin/audit/rooms${q({ reason })}`),
  auditMessages: (id: string, reason: string, before?: string) => apiFetch<{ items: AuditMessage[]; hasMore: boolean }>(`/chat/admin/audit/rooms/${id}/messages${q({ reason, before })}`),
};

/** 파일 주소: 브라우저 <img>·링크는 로그인 헤더를 못 보내서, 내려받기는 fetch로 받아 임시 주소를 만듭니다. */
export async function fetchChatFile(id: string, { inline = false, reason }: { inline?: boolean; reason?: string } = {}): Promise<Blob> {
  const token = localStorage.getItem('acc_token');
  const res = await fetch(`${API_BASE}/chat/files/${id}${q({ inline: inline ? '1' : undefined, reason })}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error('파일을 받지 못했어요.');
  return res.blob();
}

export function newClientId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return `c${Array.from(a, b => b.toString(16).padStart(2, '0')).join('')}`;
}

export const CHAT_REASON_TEXT: Record<string, string> = {
  advertiser: '사내 채팅은 회사 직원만 쓸 수 있어요.',
  partner: '상담 업체 계정에서는 쓸 수 없어요.',
  inactive: '사용 중인 계정만 쓸 수 있어요.',
  left: '퇴사 처리된 계정은 쓸 수 없어요.',
  scope: '사내 채팅은 대표님이 켜 준 계정만 쓸 수 있어요. 대표님께 말씀해 주세요.',
};
