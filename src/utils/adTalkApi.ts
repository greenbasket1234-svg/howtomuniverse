import { useEffect, useState } from 'react';
import { API_BASE } from '../config/runtime';
import { apiFetch } from '../hooks/useApi';
import { blobToBase64 } from './blobToBase64';
import type { SlotStatus, SlotType } from '../types/operations';

export type TalkKind = 'creative' | 'confirm' | 'proposal' | 'budget' | 'etc';
export type TalkStatus = 'requested' | 'in_progress' | 'review' | 'done' | 'on_hold' | 'cancelled';
export type TalkItem = {
  id: string; advertiserId: string; advertiserName: string; kind: TalkKind; title: string; platform: string; dueOn: string;
  budgetType: '' | 'daily' | 'monthly'; budgetAmount: number | null; status: TalkStatus; fromAdvertiser: boolean; createdByName: string;
  lastMessageAt: string | null; createdAt: string | null; unread: boolean;
  canEdit: boolean; canTrash: boolean; deletedAt: string | null; deletedByName: string;
};
export type TalkFile = { id: string; name: string; mime: string; size: number };
export type TalkMessage = { id: string; fromAdvertiser: boolean; mine: boolean; authorName: string; body: string; edited: boolean; statusTo: '' | TalkStatus | 'edited' | 'trashed' | 'restored'; createdAt: string | null; files: TalkFile[] };
export type TalkUpload = { name: string; mime: string; data: string };
export type TalkEditInput = Omit<TalkCreateInput, 'advertiserId' | 'attachments'>;
export type TalkCreateInput = { advertiserId: string; kind: TalkKind; title: string; body: string; platform: string; dueOn: string; budgetType: 'daily' | 'monthly'; budgetAmount: string; attachments: TalkUpload[] };

export const AD_TALK_PATH = '/operations-calendar/talk';
// lib/adTalk.mjs의 같은 표와 맞춰 둡니다(ad-talk.test.ts가 확인).
export const TALK_KIND_LABEL: Record<TalkKind, string> = { creative: '소재 제작', confirm: '컨펌', proposal: '제안', budget: '예산 조정', etc: '기타 문의' };
export const TALK_STATUS_LABEL: Record<TalkStatus, string> = { requested: '요청됨', in_progress: '진행 중', review: '광고주 확인', done: '완료', on_hold: '보류', cancelled: '취소' };
export const isOpenTalk = (item: TalkItem) => item.status !== 'done' && item.status !== 'cancelled';

const CHANGED = 'howtom:ad-talk-changed';
const notify = () => window.dispatchEvent(new Event(CHANGED));
const one = (id: string) => `/ad-talk/${encodeURIComponent(id)}`;

export const adTalkApi = {
  list: (trash = false) => apiFetch<{ items: TalkItem[] }>(`/ad-talk${trash ? '?trash=1' : ''}`).then(r => r.items),
  get: (id: string) => apiFetch<{ item: TalkItem; messages: TalkMessage[] }>(one(id)).then(r => { notify(); return r; }),
  create: (input: TalkCreateInput) => apiFetch<{ item: TalkItem }>('/ad-talk', { method: 'POST', body: JSON.stringify(input) }).then(r => r.item),
  edit: (id: string, input: TalkEditInput) => apiFetch<{ item: TalkItem }>(one(id), { method: 'PUT', body: JSON.stringify(input) }).then(r => r.item),
  editMessage: (id: string, messageId: string, body: string) => apiFetch<{ ok: true }>(`${one(id)}/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify({ body }) }),
  trash: (id: string) => apiFetch<{ ok: true }>(`${one(id)}/trash`, { method: 'POST' }).then(notify),
  restore: (id: string) => apiFetch<{ item: TalkItem }>(`${one(id)}/restore`, { method: 'POST' }).then(notify),
  /** 휴지통에서 완전히 지우기(직원만). 되돌릴 수 없어요. */
  remove: (id: string) => apiFetch<{ ok: true }>(one(id), { method: 'DELETE' }).then(() => undefined),
  reply: (id: string, body: string, attachments: TalkUpload[]) => apiFetch<{ ok: true }>(`${one(id)}/messages`, { method: 'POST', body: JSON.stringify({ body, attachments }) }),
  setStatus: (id: string, status: TalkStatus, note = '') => apiFetch<{ item: TalkItem }>(one(id), { method: 'PATCH', body: JSON.stringify({ status, note }) }).then(r => r.item),
  /** 로그인한 사람만 받을 수 있는 파일이라 주소를 바로 쓰지 않고 내용을 받아옵니다. */
  file: async (requestId: string, fileId: string): Promise<Blob> => {
    const res = await fetch(`${API_BASE}${one(requestId)}/files/${fileId}`, { headers: { Authorization: `Bearer ${localStorage.getItem('acc_token') || ''}` } });
    if (!res.ok) throw new Error('파일을 받지 못했어요.');
    return res.blob();
  },
};

const MAX_FILES = 5;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_TOTAL = 10 * 1024 * 1024;
/** 고른 파일이 보낼 수 있는 크기인지. 문제가 없으면 '' */
export function checkTalkFiles(files: { name: string; size: number }[]): string {
  if (files.length > MAX_FILES) return `파일은 한 번에 ${MAX_FILES}개까지 보낼 수 있어요.`;
  const big = files.find(f => f.size > MAX_FILE);
  if (big) return `${big.name}: 파일 하나는 5MB까지예요. 큰 파일은 링크로 보내 주세요.`;
  return files.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL ? '파일은 모두 합쳐 10MB까지예요.' : '';
}
export const toUploads = (files: File[]): Promise<TalkUpload[]> => Promise.all(files.map(async f => ({ name: f.name, mime: f.type, data: await blobToBase64(f) })));

/** 메뉴 옆 숫자: 상대가 글을 남겼는데 아직 열어 보지 않은 요청 수 */
export function useAdTalkUnread(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) { setCount(0); return; }
    let alive = true;
    const load = () => apiFetch<{ unread: number }>('/ad-talk/unread').then(r => { if (alive) setCount(r.unread || 0); }).catch(() => {});
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000);
    window.addEventListener('focus', load);
    window.addEventListener(CHANGED, load);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('focus', load); window.removeEventListener(CHANGED, load); };
  }, [enabled]);
  return count;
}

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
/** 캘린더에 놓을 날짜: 희망 날짜, 없으면 요청한 날 */
export const talkDay = (item: TalkItem): string => item.dueOn || (item.createdAt ? DAY.format(new Date(item.createdAt)) : '');
export const TALK_SLOT_TYPE: Record<TalkKind, SlotType> = { creative: 'creative', confirm: 'creative', proposal: 'campaign', budget: 'campaign', etc: 'event' };
export const TALK_SLOT_STATUS: Record<TalkStatus, SlotStatus> = { requested: 'planned', in_progress: 'in_progress', review: 'approval', done: 'completed', on_hold: 'delayed', cancelled: 'cancelled' };
