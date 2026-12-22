// 업무 > 지출요청 · 근태관리(연차 요청, 출퇴근 기록).
// 처리(완료·반려)와 승인은 '인사 담당' 역할(hr.manage)과 최고관리자만 합니다.

export const HR_PERMISSION = 'hr.manage';
export const EXPENSE_COMPANIES = ['howtom', 'greenbasket', 'etc'];
export const EXPENSE_COMPANY_LABEL = { howtom: '하우투엠', greenbasket: '그린바스켓(안나앤컴퍼니)', etc: '기타' };
export const EXPENSE_STATUS_LABEL = { requested: '요청됨', done: '완료', rejected: '반려' };
export const LEAVE_KINDS = ['full', 'am', 'pm'];
export const LEAVE_KIND_LABEL = { full: '연차', am: '오전 반차', pm: '오후 반차' };
export const LEAVE_STATUS_LABEL = { requested: '요청됨', approved: '승인', rejected: '반려' };
export const HR_HISTORY_ACTIONS = ['expense_created', 'expense_done', 'expense_rejected', 'expense_deleted', 'leave_created', 'leave_approved', 'leave_rejected', 'leave_deleted', 'hr_office_ips_saved', 'attendance_check_out', 'hr_imported', 'leave_allotment_saved', 'leave_person_hidden', 'leave_person_shown'];
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_TOTAL = 10 * 1024 * 1024;

const clean = (v, max = 200) => String(v ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
const oneLine = (v, max = 200) => clean(v, max * 2).replace(/\s+/g, ' ').slice(0, max);

/** 처리할 수 있는 사람: 최고관리자, 또는 전체 광고주를 맡은 회사 직원 중 '인사 담당' 역할 */
export function canManageHr(user, hasPermission) {
  if (!user || user.isAdvertiserAccount) return false;
  if (user.isOwner) return true;
  if (user.advertiserIds !== null && user.advertiserIds !== undefined) return false;
  return Boolean(hasPermission(user, HR_PERMISSION));
}
/** 지출요청·연차를 올리고 내 출퇴근을 보는 사람: 회사 직원(광고주 계정·광고주 일부만 맡은 계정 제외) */
export function isCompanyStaff(user) {
  return Boolean(user && !user.isAdvertiserAccount && (user.isOwner || user.advertiserIds === null || user.advertiserIds === undefined));
}
/** 사람 구분 값: 최고관리자는 'owner', 그 외는 사용자 id */
export const userKeyOf = user => (user?.isOwner ? 'owner' : String(user?.id || ''));

/** 한국 시간 날짜 'YYYY-MM-DD' */
export function kstDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
const validDate = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? String(v) : '');

/** "1,234,000원", 숫자 → 정수(원). 비면 null, 이상하면 undefined */
function parseAmount(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).replace(/[,\s원₩]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n < 1e13 ? Math.round(n) : undefined;
}

export function normalizeExpenseInput(body) {
  const b = body || {};
  const company = EXPENSE_COMPANIES.includes(b.company) ? b.company : '';
  if (!company) return { error: '회사를 골라 주세요.' };
  const title = oneLine(b.title, 200);
  if (!title) return { error: '무엇에 쓰는 돈인지 제목을 적어 주세요.' };
  const amount = parseAmount(b.amount);
  if (amount === undefined) return { error: '금액은 숫자로 적어 주세요.' };
  const dueOn = b.dueOn ? validDate(b.dueOn) : '';
  if (b.dueOn && !dueOn) return { error: '지급일을 날짜로 골라 주세요.' };
  return { value: { company, title, amount, dueOn: dueOn || null, payee: clean(b.payee, 500), detail: clean(b.detail, 5000) } };
}

/** 월~금 날짜 수(시작·끝 포함). 공휴일은 따로 빼지 않습니다. */
export function weekdaysBetween(start, end) {
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (!(e >= s)) return 0;
  let n = 0;
  for (let t = s; t <= e; t += 86400000) { const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) n += 1; }
  return n;
}

export function normalizeLeaveInput(body) {
  const b = body || {};
  const kind = LEAVE_KINDS.includes(b.kind) ? b.kind : 'full';
  const startOn = validDate(b.startOn);
  if (!startOn) return { error: '연차 날짜를 골라 주세요.' };
  let endOn = kind === 'full' ? validDate(b.endOn) || startOn : startOn;
  if (endOn < startOn) return { error: '끝나는 날이 시작하는 날보다 앞이에요.' };
  if ((Date.parse(endOn) - Date.parse(startOn)) / 86400000 > 60) return { error: '한 번에 60일까지만 올릴 수 있어요.' };
  let days = kind === 'full' ? weekdaysBetween(startOn, endOn) : 0.5;
  if (b.days !== undefined && b.days !== '' && b.days !== null) {
    const d = Number(b.days);
    if (!Number.isFinite(d) || d <= 0 || d > 60 || Math.round(d * 2) !== d * 2) return { error: '사용 일수는 0.5일 단위로 적어 주세요.' };
    days = d;
  }
  if (!days) return { error: '고른 날짜가 모두 주말이에요.' };
  return { value: { kind, startOn, endOn, days, reason: clean(b.reason, 1000) } };
}

// ---- 사무실 IP ----
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
function ipv4ToInt(ip) {
  const m = String(ip).match(IPV4);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some(p => p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}
/** "::ffff:1.2.3.4" → "1.2.3.4" */
export function plainIp(ip) {
  const s = String(ip || '').trim();
  const m = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return (m ? m[1] : s).toLowerCase();
}
/** 사무실 IP 목록 입력 확인: 한 줄에 하나, "1.2.3.4" 또는 "1.2.3.0/24", IPv6는 그대로 */
export function normalizeOfficeIps(list) {
  const raw = Array.isArray(list) ? list : String(list || '').split(/[\n,]+/);
  const out = [];
  for (const item of raw) {
    const s = plainIp(oneLine(item, 60));
    if (!s) continue;
    const [addr, bits] = s.split('/');
    if (ipv4ToInt(addr) !== null) {
      if (bits !== undefined && !(/^\d+$/.test(bits) && Number(bits) >= 8 && Number(bits) <= 32)) return { error: `${s}: /8~/32만 쓸 수 있어요.` };
    } else if (!/^[0-9a-f:]+$/i.test(addr) || !addr.includes(':') || bits !== undefined) {
      return { error: `${s}: IP 주소 모양이 아니에요.` };
    }
    if (!out.includes(s)) out.push(s);
  }
  if (out.length > 20) return { error: '사무실 IP는 20개까지 넣을 수 있어요.' };
  return { value: out };
}
export function ipInOffice(ip, officeIps = []) {
  const p = plainIp(ip);
  if (!p) return false;
  const n = ipv4ToInt(p);
  return officeIps.some(entry => {
    const [addr, bits] = String(entry).split('/');
    if (bits === undefined) return plainIp(addr) === p;
    const base = ipv4ToInt(addr);
    if (base === null || n === null) return false;
    const mask = Number(bits) === 0 ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0;
    return ((base & mask) >>> 0) === ((n & mask) >>> 0);
  });
}

/**
 * 하루 출퇴근 줄 → 보여줄 상태.
 * - in: 사무실에서 출근, 아직 퇴근 버튼 안 누름(오늘)
 * - done: 출근·퇴근 모두 있음
 * - no_out: 지난 날인데 퇴근 버튼을 안 누름 → "퇴근 미기록", 마지막 사용 시각을 함께 보여줌
 * - outside: 그날 사무실 IP로는 안 들어옴(밖에서만 씀) → 출근 아님, 처음 쓴 시각·IP만
 * - out_only: 사무실 출근 기록 없이 퇴근 버튼만 누름
 */
export function attendanceStatus(row, today = kstDate()) {
  if (row.checkInAt && row.checkOutAt) return 'done';
  if (row.checkInAt) return row.workDate < today ? 'no_out' : 'in';
  if (row.checkOutAt) return 'out_only';
  return 'outside';
}
export const ATTENDANCE_STATUS_LABEL = { in: '근무 중', done: '퇴근', no_out: '퇴근 미기록', outside: '사무실 밖 접속', out_only: '출근 기록 없음' };

export function attendanceFromRow(r, today = kstDate()) {
  const iso = v => (v ? new Date(v).toISOString() : null);
  const row = {
    userKey: r.user_key, userName: r.user_name, workDate: typeof r.work_date === 'string' ? r.work_date.slice(0, 10) : kstDate(new Date(r.work_date)),
    firstSeenAt: iso(r.first_seen_at), firstSeenIp: r.first_seen_ip || '', checkInAt: iso(r.check_in_at), checkInIp: r.check_in_ip || '',
    checkOutAt: iso(r.check_out_at), checkOutIp: r.check_out_ip || '', lastSeenAt: iso(r.last_seen_at), lastSeenIp: r.last_seen_ip || '',
  };
  return { ...row, status: attendanceStatus(row, today) };
}

/** 근무 시간(분): 출근~퇴근. 퇴근이 없으면 null */
export function workedMinutes(row) {
  if (!row.checkInAt || !row.checkOutAt) return null;
  const m = Math.round((Date.parse(row.checkOutAt) - Date.parse(row.checkInAt)) / 60000);
  return m >= 0 ? m : null;
}

export function expenseFromRow(r) {
  return {
    id: String(r.id), company: r.company, title: r.title, amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
    dueOn: r.due_on ? (typeof r.due_on === 'string' ? r.due_on.slice(0, 10) : kstDate(new Date(r.due_on))) : '',
    payee: r.payee || '', detail: r.detail || '', status: r.status, rejectReason: r.reject_reason || '', handlerMemo: r.handler_memo || '',
    requestedByKey: r.requested_by_key || '', requestedBy: r.requested_by || '',
    requestedOn: r.requested_on ? (typeof r.requested_on === 'string' ? r.requested_on.slice(0, 10) : kstDate(new Date(r.requested_on))) : '',
    handledBy: r.handled_by || '', handledAt: r.handled_at ? new Date(r.handled_at).toISOString() : null, source: r.source || 'manual',
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
    attachments: Array.isArray(r.attachments) ? r.attachments.filter(a => a && a.id).map(a => ({ id: String(a.id), name: a.name, size: Number(a.size) || 0 })) : [],
  };
}
export function leaveFromRow(r) {
  const d = v => (v ? (typeof v === 'string' ? v.slice(0, 10) : kstDate(new Date(v))) : '');
  return {
    id: String(r.id), userKey: r.user_key || '', userName: r.user_name, kind: r.kind, startOn: d(r.start_on), endOn: d(r.end_on), days: Number(r.days) || 0,
    reason: r.reason || '', status: r.status, rejectReason: r.reject_reason || '', handledBy: r.handled_by || '',
    handledAt: r.handled_at ? new Date(r.handled_at).toISOString() : null, source: r.source || 'manual', createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
  };
}

/** 사람 구분 키: 팀원 계정이 있으면 그 키, 없으면 이름(가져온 옛 글) */
export const leavePersonKey = (userKey, userName) => (userKey ? String(userKey) : `name:${String(userName || '').replace(/\s+/g, '')}`);
const nameKey = n => String(n || '').replace(/\s+/g, '');

/**
 * 사람마다 그 해 연차: 받은 연차(allotted), 쓴 연차(승인된 일수), 승인 대기, 남은 연차.
 * people: [{ key, name, title }] 팀원(쓴 게 없어도 줄이 보이게, 이름만 있는 옛 글을 계정에 잇기),
 * allotments: [{ personKey, userName, days }]
 */
export function leaveTotals(leaves, year = kstDate().slice(0, 4), { people = [], allotments = [] } = {}) {
  const byName = new Map();
  for (const p of people) {
    const n = nameKey(p.name);
    if (!n || !p.key) continue;
    byName.set(n, byName.has(n) && byName.get(n) !== p.key ? null : p.key);
  }
  const out = new Map();
  const row = (personKey, userKey, userName) => {
    let t = out.get(personKey);
    if (!t) { t = { personKey, userKey: userKey || '', userName, days: 0, count: 0, pending: 0, allotted: null, remaining: null }; out.set(personKey, t); }
    return t;
  };
  for (const p of people) {
    if (!p.key || !p.name) continue;
    const t = row(String(p.key), String(p.key), p.name);
    if (p.title) t.title = p.title;
  }
  for (const l of leaves) {
    if (!String(l.startOn || '').startsWith(year)) continue;
    if (l.status !== 'approved' && l.status !== 'requested') continue;
    const key = l.userKey || byName.get(nameKey(l.userName)) || '';
    const t = row(leavePersonKey(key, l.userName), key, l.userName);
    if (l.status === 'approved') { t.days += Number(l.days) || 0; t.count += 1; } else t.pending += Number(l.days) || 0;
  }
  for (const a of allotments) {
    const t = row(a.personKey, a.personKey.startsWith('name:') ? '' : a.personKey, a.userName);
    t.allotted = Number(a.days);
  }
  for (const t of out.values()) if (t.allotted !== null) t.remaining = Math.round((t.allotted - t.days) * 10) / 10;
  return [...out.values()].filter(t => t.count || t.pending || t.allotted !== null || people.some(p => String(p.key) === t.personKey))
    .sort((a, b) => b.days - a.days || a.userName.localeCompare(b.userName, 'ko'));
}

/**
 * 연차 화면에서 숨긴 퇴사자의 요청 빼기. 기록은 그대로 두고 보여주지만 않아요.
 * hiddenKeys: 숨긴 사람 키 Set, people: 지금 쓰는 팀원 [{ key, name }].
 * 지금 팀원인 사람(이름만 있는 옛 글이 계정에 이어지는 경우 포함)은 숨기지 않아요.
 */
export function visibleLeaves(leaves, hiddenKeys, people = []) {
  if (!hiddenKeys.size) return leaves;
  const activeKeys = new Set(people.map(p => String(p.key)));
  const activeNames = new Set(people.map(p => nameKey(p.name)).filter(Boolean));
  return leaves.filter(l => {
    if (l.userKey ? activeKeys.has(l.userKey) : activeNames.has(nameKey(l.userName))) return true;
    return !hiddenKeys.has(leavePersonKey(l.userKey, l.userName));
  });
}

/** 연차 화면 숨기기·다시 보이기 입력 확인 */
export function normalizeLeaveHideInput(body) {
  const b = body || {};
  const personKey = String(b.personKey || '').slice(0, 120);
  const userName = oneLine(b.userName, 50);
  if (!personKey || !userName) return { error: '누구인지 알 수 없어요.' };
  if (typeof b.hidden !== 'boolean') return { error: '숨길지 보일지 알 수 없어요.' };
  return { value: { personKey, userName, hidden: b.hidden } };
}

/**
 * 활동 기록에서 인사 기록(연차·지출요청·퇴근) 가리기.
 * 인사 담당은 모두, 그 외 직원은 자기가 한 것만 봐요.
 */
export function visibleHrLogs(logs, { canManage, userId }) {
  if (canManage) return logs;
  return logs.filter(l => !HR_HISTORY_ACTIONS.includes(l.action) || (Boolean(userId) && l.actorId === userId));
}

/** 받은 연차 입력 확인: 비우면 지우기(null), 0~60일 0.5일 단위 */
export function normalizeAllotmentInput(body, currentYear = kstDate().slice(0, 4)) {
  const b = body || {};
  const year = /^\d{4}$/.test(String(b.year || '')) ? Number(b.year) : Number(currentYear);
  const personKey = String(b.personKey || '').slice(0, 120);
  const userName = oneLine(b.userName, 50);
  if (!personKey || !userName) return { error: '누구의 연차인지 알 수 없어요.' };
  if (b.days === '' || b.days === null || b.days === undefined) return { value: { year, personKey, userName, days: null } };
  const d = Number(b.days);
  if (!Number.isFinite(d) || d < 0 || d > 60 || Math.round(d * 2) !== d * 2) return { error: '받은 연차는 0~60일, 0.5일 단위로 적어 주세요.' };
  return { value: { year, personKey, userName, days: d } };
}

/** 첨부 파일 확인: [{ name, mime, data(base64) }] → [{ name, mime, buffer }] */
export function normalizeAttachments(list) {
  const files = Array.isArray(list) ? list : [];
  if (files.length > MAX_ATTACHMENTS) return { error: `첨부는 ${MAX_ATTACHMENTS}개까지예요.` };
  const out = [];
  for (const f of files) {
    const name = oneLine(f?.name, 150).replace(/[\\/]/g, '_') || '첨부';
    const data = String(f?.data || '').replace(/^data:[^,]*,/, '');
    if (!/^[A-Za-z0-9+/=\s]*$/.test(data)) return { error: `${name}: 파일을 읽지 못했어요.` };
    const buffer = Buffer.from(data, 'base64');
    if (!buffer.length) return { error: `${name}: 빈 파일이에요.` };
    if (buffer.length > MAX_ATTACHMENT_BYTES) return { error: `${name}: 파일 하나는 5MB까지예요.` };
    out.push({ name, mime: oneLine(f?.mime, 100) || 'application/octet-stream', buffer });
  }
  if (out.reduce((t, f) => t + f.buffer.length, 0) > MAX_ATTACHMENT_TOTAL) return { error: '첨부는 모두 합쳐 10MB까지예요.' };
  return { value: out };
}

export function describeHrHistory(row) {
  const d = row.data || {};
  let title = row.action;
  let detail = '';
  switch (row.action) {
    case 'expense_created': title = `지출요청: ${d.title || ''}`; detail = [EXPENSE_COMPANY_LABEL[d.company], d.amount ? `${Number(d.amount).toLocaleString('ko-KR')}원` : ''].filter(Boolean).join(' · '); break;
    case 'expense_done': title = `지출요청 완료: ${d.title || ''}`; detail = d.memo || ''; break;
    case 'expense_rejected': title = `지출요청 반려: ${d.title || ''}`; detail = d.reason || ''; break;
    case 'expense_deleted': title = `지출요청 삭제: ${d.title || ''}`; break;
    case 'leave_created': title = `${d.userName || ''} ${LEAVE_KIND_LABEL[d.kind] || '연차'} 요청`; detail = `${d.startOn || ''}${d.endOn && d.endOn !== d.startOn ? ` ~ ${d.endOn}` : ''} · ${d.days || ''}일`; break;
    case 'leave_approved': title = `${d.userName || ''} 연차 승인`; detail = `${d.startOn || ''} · ${d.days || ''}일`; break;
    case 'leave_rejected': title = `${d.userName || ''} 연차 반려`; detail = d.reason || ''; break;
    case 'leave_deleted': title = `${d.userName || ''} 연차 요청 삭제`; break;
    case 'hr_office_ips_saved': title = '사무실 IP 저장'; detail = `${d.count || 0}개`; break;
    case 'leave_allotment_saved': title = `${d.userName || ''} ${d.year || ''}년 받은 연차`; detail = d.days === null || d.days === undefined ? '지움' : `${d.days}일`; break;
    case 'leave_person_hidden': title = `${d.userName || ''} 연차 화면에서 숨김`; break;
    case 'leave_person_shown': title = `${d.userName || ''} 연차 화면에 다시 표시`; break;
    case 'hr_imported': title = '네이버웍스 게시판에서 가져오기'; detail = `지출요청 ${d.expenses || 0}건 · 연차 ${d.leaves || 0}건${d.pending ? ` (요청됨 ${d.pending}건)` : ''}`; break;
    default: break;
  }
  return { id: String(row.id), createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null, action: row.action, title, detail, actor: d.actorName || '' };
}
