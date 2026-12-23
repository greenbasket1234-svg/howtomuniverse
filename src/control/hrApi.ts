import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

/** 업무 > 지출요청 · 근태관리 */
export type ExpenseCompany = 'howtom' | 'greenbasket' | 'etc';
export type ExpenseStatus = 'requested' | 'done' | 'rejected';
export const EXPENSE_COMPANY_LABEL: Record<ExpenseCompany, string> = { howtom: '하우투엠', greenbasket: '그린바스켓', etc: '기타' };
export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = { requested: '요청됨', done: '완료', rejected: '반려' };
export type Expense = {
  id: string; company: ExpenseCompany; title: string; amount: number | null; dueOn: string; payee: string; detail: string; status: ExpenseStatus;
  rejectReason: string; handlerMemo: string; requestedByKey: string; requestedBy: string; requestedOn: string; handledBy: string; handledAt: string | null;
  source: string; createdAt: string | null; attachments: Array<{ id: string; name: string; size: number }>;
};
export type ExpenseInput = { company: ExpenseCompany; title: string; amount: string; dueOn: string; payee: string; detail: string; attachments: Array<{ name: string; mime: string; data: string }> };

export type LeaveKind = 'full' | 'am' | 'pm';
export type LeaveStatus = 'requested' | 'approved' | 'rejected';
export const LEAVE_KIND_LABEL: Record<LeaveKind, string> = { full: '연차', am: '오전 반차', pm: '오후 반차' };
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = { requested: '요청됨', approved: '승인', rejected: '반려' };
export type Leave = {
  id: string; userKey: string; userName: string; kind: LeaveKind; startOn: string; endOn: string; days: number; reason: string; status: LeaveStatus;
  rejectReason: string; handledBy: string; handledAt: string | null; source: string; createdAt: string | null;
};
export type LeaveTotal = { personKey: string; userKey: string; userName: string; title?: string; days: number; count: number; pending: number; allotted: number | null; remaining: number | null; canHide?: boolean };
export type HiddenLeavePerson = { personKey: string; userName: string };
export type LeaveInput = { kind: LeaveKind; startOn: string; endOn: string; reason: string };

export type AttendanceStatus = 'in' | 'done' | 'no_out' | 'outside' | 'out_only';
export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = { in: '근무 중', done: '퇴근', no_out: '퇴근 미기록', outside: '사무실 밖 접속', out_only: '출근 기록 없음' };
export type Attendance = {
  userKey: string; userName: string; workDate: string; firstSeenAt: string | null; firstSeenIp: string; checkInAt: string | null; checkInIp: string;
  checkOutAt: string | null; checkOutIp: string; lastSeenAt: string | null; lastSeenIp: string; status: AttendanceStatus;
};
export type HrMe = { canManage: boolean; name: string; today: Attendance | null; myIp: string; inOffice: boolean; officeConfigured: boolean };
export type HrHistory = { id: string; createdAt: string | null; action: string; title: string; detail: string; actor: string };

const json = (body: unknown) => ({ body: JSON.stringify(body) });
export type HrImportPreview = {
  total: number; already: number; expenses: number; leaves: number; byCompany: Record<ExpenseCompany, number>; pending: number; noAmount: number; unmatched: string[];
  expenseSamples: Array<{ company: ExpenseCompany; title: string; amount: number | null; requestedOn: string; requestedBy: string; status: ExpenseStatus }>;
  leaveSamples: Array<{ userName: string; kind: LeaveKind; startOn: string; endOn: string; days: number; status: LeaveStatus }>;
};
export const HR_CHANGED = 'howtom:hr-changed';
export const notifyHrChanged = () => window.dispatchEvent(new Event(HR_CHANGED));

export const hrApi = {
  me: () => apiFetch<HrMe>('/hr/me'),
  checkOut: () => apiFetch<{ today: Attendance }>('/hr/check-out', { method: 'POST', ...json({}) }),
  attendance: (from: string, to: string, user = '') => apiFetch<{ items: Attendance[]; from: string; to: string; canManage: boolean }>(`/hr/attendance?from=${from}&to=${to}${user ? `&user=${encodeURIComponent(user)}` : ''}`),
  settings: () => apiFetch<{ officeIps: string[]; myIp: string }>('/hr/settings'),
  saveSettings: (officeIps: string[]) => apiFetch<{ officeIps: string[]; myIp: string }>('/hr/settings', { method: 'PUT', ...json({ officeIps }) }),
  pendingCount: () => apiFetch<{ expenses: number; leaves: number }>('/hr/pending-count'),
  history: () => apiFetch<{ items: HrHistory[] }>('/hr/history'),
  expenses: (company = '') => apiFetch<{ items: Expense[]; canManage: boolean; me: string }>(`/hr/expenses${company ? `?company=${company}` : ''}`),
  createExpense: (input: ExpenseInput) => apiFetch<{ item: Expense }>('/hr/expenses', { method: 'POST', ...json(input) }),
  handleExpense: (id: string, action: 'done' | 'rejected' | 'reopen', extra: { reason?: string; memo?: string } = {}) => apiFetch<{ item: Expense }>(`/hr/expenses/${id}`, { method: 'PATCH', ...json({ action, ...extra }) }),
  naverWorks: () => apiFetch<{ ready: boolean; missing: string[] }>('/hr/expenses/naverworks'),
  naverWorksTest: () => apiFetch<{ ok: boolean; missing?: string[] }>('/hr/expenses/naverworks', { method: 'POST', ...json({}) }),
  deleteExpense: (id: string) => apiFetch<{ ok: boolean }>(`/hr/expenses/${id}`, { method: 'DELETE' }),
  leaves: (year = '') => apiFetch<{ items: Leave[]; totals: LeaveTotal[]; year: string; years: string[]; canManage: boolean; me: string; hiddenPeople: HiddenLeavePerson[] }>(`/hr/leaves${year ? `?year=${year}` : ''}`),
  saveAllotment: (input: { year: string; personKey: string; userName: string; days: string }) => apiFetch<{ ok: boolean }>('/hr/leave-allotments', { method: 'PUT', ...json(input) }),
  setLeaveHidden: (input: { personKey: string; userName: string; hidden: boolean }) => apiFetch<{ ok: boolean }>('/hr/leave-hidden', { method: 'PUT', ...json(input) }),
  createLeave: (input: LeaveInput) => apiFetch<{ item: Leave }>('/hr/leaves', { method: 'POST', ...json(input) }),
  handleLeave: (id: string, action: 'approved' | 'rejected' | 'reopen', reason = '') => apiFetch<{ item: Leave }>(`/hr/leaves/${id}`, { method: 'PATCH', ...json({ action, reason }) }),
  deleteLeave: (id: string) => apiFetch<{ ok: boolean }>(`/hr/leaves/${id}`, { method: 'DELETE' }),
  importPreview: (posts: unknown[], recentDays: number) => apiFetch<HrImportPreview>('/hr/import/preview', { method: 'POST', ...json({ posts, recentDays }) }),
  importPosts: (posts: unknown[], recentDays: number) => apiFetch<{ expenses: number; leaves: number; already: number; pending: number }>('/hr/import', { method: 'POST', ...json({ posts, recentDays }) }),
  async download(path: string, fallbackName: string) {
    let token: string | null = null;
    try { token = localStorage.getItem('acc_token'); } catch { token = null; }
    const res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      throw new Error(data.error || '내려받지 못했어요.');
    }
    const blob = await res.blob();
    const match = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = match ? decodeURIComponent(match[1]) : fallbackName; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

/** 파일 → { name, mime, data(base64) } */
export async function fileToAttachment(file: File) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name: file.name, mime: file.type || 'application/octet-stream', data: btoa(bin) };
}

/** 한국 시간 HH:mm */
export function kstTime(iso: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
}
export function kstToday() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
export function minutesText(min: number | null) {
  if (min === null || min < 0) return '';
  return `${Math.floor(min / 60)}시간 ${min % 60}분`;
}
export function workedMin(a: Attendance) {
  if (!a.checkInAt || !a.checkOutAt) return null;
  return Math.round((Date.parse(a.checkOutAt) - Date.parse(a.checkInAt)) / 60000);
}
export const wonText = (n: number | null) => (n === null || n === undefined ? '' : `${Math.round(n).toLocaleString('ko-KR')}원`);
