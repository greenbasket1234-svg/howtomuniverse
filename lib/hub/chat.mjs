/**
 * lib/hub/chat.mjs – 사내 직원 채팅의 규칙(순수 함수, DB 없음 → 테스트하기 쉽게)
 *
 * 설계: "유니버스 사내 채팅 설계안"(2026-12-26 대표님 승인, 9가지 기본안)
 *  - 쓰는 사람: 지출요청·근태와 같은 기준의 회사 직원(대표 + 전체 광고주 담당 직원).
 *    광고주 일부만 맡은 직원 계정은 대표가 켜 줄 때만. 광고주 포털 계정·하우투카 업체 계정·사용 중지·퇴사는 불가.
 *  - 사람 구분 값(user_key): 대표 비상 계정 'owner', 그 밖은 app_users.id.
 */

export const CHAT_MAX_BODY = 4000;
export const CHAT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const CHAT_MAX_FILES_PER_MESSAGE = 5;
export const CHAT_EDIT_WINDOW_MS = 5 * 60 * 1000;
export const CHAT_ROOM_NAME_MAX = 60;
export const CHAT_GROUP_MAX_MEMBERS = 100;
export const CHAT_PAGE_SIZE = 50;
export const CHAT_PUSH_PREVIEW = 40;
export const CHAT_PUSH_WINDOW_MS = 60 * 1000;
/** 실행 파일처럼 열면 위험한 형식은 받지 않습니다. */
export const BLOCKED_EXTENSIONS = ['exe', 'bat', 'cmd', 'com', 'msi', 'scr', 'ps1', 'vbs', 'js', 'jse', 'wsf', 'jar', 'sh', 'app', 'dmg', 'apk', 'reg', 'lnk', 'hta', 'cpl', 'msp', 'pif'];
/** 대화 안에서 바로 보여 줄 수 있는 사진 형식(SVG는 스크립트가 들어갈 수 있어 내려받기만) */
export const INLINE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const clean = (v, max) => String(v ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
const oneLine = (v, max) => clean(v, max * 2).replace(/\s+/g, ' ').trim().slice(0, max);

export const userKeyOf = user => (user?.isOwner ? 'owner' : String(user?.id || ''));

/** 켜기 스위치: Railway 변수 CHAT_ENABLED 가 1·true·on 일 때만 화면과 API가 열립니다. */
export function chatEnabled(env = process.env) {
  return /^(1|true|on|yes)$/i.test(String(env.CHAT_ENABLED || '').trim());
}

/**
 * 이 사람이 채팅을 쓸 수 있는지.
 * user: 요청한 사람(resolveUserFromClaims 결과), settings: { ownerEnabled, employmentStatus }
 * 반환: { allowed, isOwner, reason }
 */
export function chatAccess(user, settings = {}) {
  if (!user) return { allowed: false, reason: 'login' };
  if (user.rentcarPartnerId) return { allowed: false, reason: 'partner' };
  if (user.isAdvertiserAccount) return { allowed: false, reason: 'advertiser' };
  if (user.status && user.status !== 'active') return { allowed: false, reason: 'inactive' };
  if (user.isOwner) return { allowed: true, isOwner: true };
  if (settings.employmentStatus === 'left') return { allowed: false, reason: 'left' };
  const fullScope = user.advertiserIds === null || user.advertiserIds === undefined;
  if (fullScope) return { allowed: true, isOwner: false };
  if (settings.ownerEnabled) return { allowed: true, isOwner: false };
  return { allowed: false, reason: 'scope' };
}

export const ACCESS_MESSAGE = {
  login: '로그인이 필요합니다.',
  partner: '상담 업체 계정에서는 쓸 수 없는 기능이에요.',
  advertiser: '사내 채팅은 회사 직원만 쓸 수 있어요.',
  inactive: '사용 중인 계정만 쓸 수 있어요.',
  left: '퇴사 처리된 계정은 사내 채팅을 쓸 수 없어요.',
  scope: '사내 채팅은 대표님이 켜 준 계정만 쓸 수 있어요.',
};

/** 1:1 방 중복 방지 키: 두 사람 키를 정렬해 잇습니다. */
export function dmKeyOf(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y || x === y) return null;
  return [x, y].sort().join('|');
}

/** 메시지 본문 확인: 앞뒤 빈 줄만 정리하고 줄바꿈은 그대로 둡니다. */
export function normalizeBody(v, { allowEmpty = false } = {}) {
  const body = clean(v, CHAT_MAX_BODY + 1).replace(/\r\n?/g, '\n').replace(/^\s*\n|\n\s*$/g, '').replace(/[ \t]+$/gm, '');
  if (body.length > CHAT_MAX_BODY) return { error: `메시지는 ${CHAT_MAX_BODY.toLocaleString('ko-KR')}자까지 보낼 수 있어요.` };
  if (!body.trim() && !allowEmpty) return { error: '보낼 내용을 적어 주세요.' };
  return { value: body.trim() ? body : '' };
}

export function normalizeRoomName(v) {
  const name = oneLine(v, CHAT_ROOM_NAME_MAX + 1);
  if (!name) return { error: '방 이름을 적어 주세요.' };
  if (name.length > CHAT_ROOM_NAME_MAX) return { error: `방 이름은 ${CHAT_ROOM_NAME_MAX}자까지예요.` };
  return { value: name };
}

export function normalizeClientId(v) {
  const s = String(v ?? '').trim();
  return /^[A-Za-z0-9_-]{6,64}$/.test(s) ? s : null;
}

const KEY_RE = /^(owner|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
export const isUserKey = v => KEY_RE.test(String(v || ''));
export function normalizeUserKeys(list, max = CHAT_GROUP_MAX_MEMBERS) {
  const arr = Array.isArray(list) ? list : [];
  const out = [...new Set(arr.map(v => String(v || '').trim().toLowerCase()).filter(isUserKey))];
  if (out.length > max) return { error: `한 번에 ${max}명까지 넣을 수 있어요.` };
  return { value: out };
}

/** 첨부 파일 하나 확인: { name, mime, data(base64) } → { name, mime, buffer } */
export function normalizeChatFile(f) {
  const name = oneLine(f?.name, 150).replace(/[\\/:*?"<>|]/g, '_') || '첨부';
  const ext = (name.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || '').toLowerCase();
  if (ext && BLOCKED_EXTENSIONS.includes(ext)) return { error: `${name}: 실행 파일(.${ext})은 보낼 수 없어요.` };
  const data = String(f?.data || '').replace(/^data:[^,]*,/, '');
  if (!/^[A-Za-z0-9+/=\s]*$/.test(data)) return { error: `${name}: 파일을 읽지 못했어요.` };
  const buffer = Buffer.from(data, 'base64');
  if (!buffer.length) return { error: `${name}: 빈 파일이에요.` };
  if (buffer.length > CHAT_MAX_FILE_BYTES) return { error: `${name}: 파일 하나는 10MB까지예요.` };
  let mime = oneLine(f?.mime, 100).toLowerCase();
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime)) mime = 'application/octet-stream';
  return { value: { name, mime, buffer } };
}

/** 내려받을 때 헤더: 사진(안전한 형식)만 화면에 바로, 나머지는 내려받기 */
export function fileDownloadHeaders(file, { inline = false } = {}) {
  const showInline = inline && INLINE_IMAGE_TYPES.includes(String(file.mime || '').toLowerCase());
  const safe = String(file.name || '첨부').replace(/["\r\n]/g, '_');
  return {
    'Content-Type': showInline ? file.mime : (INLINE_IMAGE_TYPES.includes(file.mime) ? file.mime : 'application/octet-stream'),
    'Content-Disposition': `${showInline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(safe)}"; filename*=UTF-8''${encodeURIComponent(safe)}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    'Cache-Control': 'private, max-age=3600',
  };
}

/** 알림 끄기 기간 → 끝나는 시각(null = 켬). 'today'는 한국 시간 자정까지. */
export function muteUntilFrom(choice, now = new Date()) {
  if (choice === null || choice === undefined || choice === '' || choice === 'off') return { value: null };
  if (choice === '1h') return { value: new Date(now.getTime() + 3600 * 1000) };
  if (choice === 'today') {
    const kst = new Date(now.getTime() + 9 * 3600 * 1000);
    const midnightKst = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + 1) - 9 * 3600 * 1000;
    return { value: new Date(midnightKst) };
  }
  if (choice === 'forever') return { value: new Date('9999-12-31T00:00:00Z') };
  return { error: '알림 끄기 기간을 다시 골라 주세요.' };
}
export const isMuted = (mutedUntil, now = new Date()) => Boolean(mutedUntil) && new Date(mutedUntil).getTime() > now.getTime();

/** 보낸 지 5분 안이고, 보낸 사람이고, 지워지지 않았을 때만 고칠 수 있어요. */
export function canEditMessage(msg, userKey, now = Date.now()) {
  if (!msg || msg.deleted_at || msg.kind === 'system' || msg.kind === 'alert' || msg.kind === 'task') return false;
  if (String(msg.sender_key) !== String(userKey)) return false;
  return now - new Date(msg.created_at).getTime() <= CHAT_EDIT_WINDOW_MS;
}
export function canDeleteMessage(msg, userKey) {
  // 할 일 카드는 메시지로 지우지 않고 할 일을 지워요(카드는 '지운 할 일'로 바뀌어요).
  if (!msg || msg.deleted_at || msg.kind === 'system' || msg.kind === 'alert' || msg.kind === 'task') return false;
  return String(msg.sender_key) === String(userKey);
}

/** 알림 내용: 1:1은 보낸 사람이 제목, 그 밖은 방 이름이 제목이고 본문은 "보낸 사람: 앞 40자" */
export function pushMessageFor({ room, senderName, body, fileCount = 0, extra = 0 }) {
  const name = senderName || '직원';
  const roomTitle = room?.kind === 'dm' ? name : (room?.name || '사내 채팅');
  let preview = String(body || '').replace(/\s+/g, ' ').trim();
  if (!preview && fileCount) preview = fileCount > 1 ? `파일 ${fileCount}개를 보냈어요` : '파일을 보냈어요';
  if (preview.length > CHAT_PUSH_PREVIEW) preview = `${preview.slice(0, CHAT_PUSH_PREVIEW)}…`;
  const head = room?.kind === 'dm' ? preview : `${name}: ${preview}`;
  return {
    title: roomTitle,
    body: extra > 0 ? `${head} 외 ${extra}개` : head,
    url: `/work/chat?room=${encodeURIComponent(room?.id || '')}`,
  };
}

/** 방 안 검색어: 2자 이상, 100자까지. LIKE 특수문자는 그대로 찾게 바꿉니다. */
export function searchPattern(q) {
  const s = oneLine(q, 100);
  if (s.length < 2) return { error: '두 글자 이상 적어 주세요.' };
  return { value: `%${s.replace(/[\\%_]/g, ch => `\\${ch}`)}%`, text: s };
}

/** 감사 열람 사유: 5자 이상 */
export function normalizeAuditReason(v) {
  const s = oneLine(v, 300);
  if (s.length < 5) return { error: '열람 사유를 5자 이상 적어 주세요.' };
  return { value: s };
}

/** 메시지 한 줄을 화면용으로(삭제된 메시지는 내용을 비웁니다). task: 할 일 카드면 그 할 일(lib/hub/tasks.mjs taskCardFromRow) */
export function messageFromRow(row, files = [], task = null) {
  const deleted = Boolean(row.deleted_at);
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    senderKey: row.sender_key,
    senderName: row.sender_name || '',
    kind: row.kind,
    body: deleted ? '' : row.body,
    link: deleted ? null : (row.link || null),
    mentions: deleted ? [] : (Array.isArray(row.mentions) ? row.mentions : []),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
    deleted,
    files: deleted ? [] : files.map(f => ({ id: String(f.id), name: f.name, mime: f.mime, size: Number(f.size), image: INLINE_IMAGE_TYPES.includes(String(f.mime).toLowerCase()) })),
    ...(row.kind === 'task' ? { task: deleted ? null : task } : {}),
  };
}

/** 방 이름 정하기: 그룹·부서는 이름, 1:1은 상대 이름(+퇴사 표시) */
export function roomTitle(room, members, meKey) {
  if (room.kind !== 'dm') return room.name || (room.kind === 'dept' ? '부서방' : '그룹방');
  const other = members.find(m => m.key !== meKey);
  if (!other) return '나';
  return other.left ? `${other.name} (퇴사)` : other.name;
}

/** 알림의 '자세히 보기' 주소: 사이트 안 주소('/'로 시작)만 받아요. 다른 사이트로 가는 주소는 버려요. */
export function normalizeAlertLink(link) {
  const v = String(link || '').trim();
  if (!v || v.length > 300 || !v.startsWith('/') || v.startsWith('//') || /[\s\\]/.test(v)) return null;
  return v;
}
/** 알림 글: 첫 줄은 제목, 나머지는 한 줄씩 */
export function alertBody(title, lines = []) {
  return [String(title || '').trim(), ...lines.map(x => String(x || '').trim())].filter(Boolean).join('\n').slice(0, 4000);
}

export const MENTION_ALL_KEY = 'all';
export const MENTION_ALL_NAME = '전체';
/**
 * 글 속 '@이름'으로 부른 사람 찾기. members: [{ key, name }] (보낸 사람은 빼고 넘겨요).
 * '@' 앞은 글 처음이거나 띄어쓰기·문장부호여야 하고, 이름이 겹치면 긴 이름을 먼저 봐요(@김직원 > @김).
 * '@조한나님'처럼 이름 뒤에 바로 글자가 붙어도 불린 걸로 봐요. @전체는 allowAll일 때만.
 */
export function extractMentions(body, members = [], { allowAll = true } = {}) {
  const text = String(body || '');
  const cands = members.map(m => ({ key: String(m.key), name: String(m.name || '').trim() })).filter(c => c.key && c.name);
  if (allowAll) cands.push({ key: MENTION_ALL_KEY, name: MENTION_ALL_NAME });
  cands.sort((a, b) => b.name.length - a.name.length);
  const out = new Set();
  for (let i = text.indexOf('@'); i !== -1; i = text.indexOf('@', i + 1)) {
    const prev = i === 0 ? '' : text[i - 1];
    if (prev && !/[\s(\[{"'“‘,.:;!?·]/.test(prev)) continue;
    const rest = text.slice(i + 1);
    const hit = cands.find(c => rest.startsWith(c.name));
    if (hit) out.add(hit.key);
  }
  return [...out];
}
export function mentionsUser(mentions, userKey) {
  const list = Array.isArray(mentions) ? mentions : [];
  return list.includes(String(userKey)) || list.includes(MENTION_ALL_KEY);
}
