import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

/** 플러스 서비스 > 백링크 자동화 (서버 lib/backlinks.mjs · /api/backlinks/*) */
export type BacklinkChannelKind = 'wordpress' | 'manual';
export type BacklinkChannel = {
  id: string;
  name: string;
  kind: BacklinkChannelKind;
  platform: string | null;
  siteUrl: string | null;
  wpUsername: string | null;
  hasPassword: boolean;
  wpCategoryId: number | null;
  enabled: boolean;
  notes: string | null;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  createdAt: string;
};
export type BacklinkChannelInput = {
  name: string;
  kind?: BacklinkChannelKind;
  platform?: string;
  siteUrl?: string;
  wpUsername?: string;
  wpAppPassword?: string;
  wpCategoryId?: number | null;
  enabled?: boolean;
  notes?: string;
};

export type BacklinkPostStatus = 'queued' | 'generating' | 'review' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'canceled';
export type BacklinkPost = {
  id: string;
  jobId: string;
  channelId: string | null;
  channelName: string;
  channelKind: BacklinkChannelKind;
  channelPlatform: string | null;
  seq: number;
  keyword: string | null;
  anchor: string | null;
  angle: string | null;
  title: string | null;
  excerpt: string | null;
  tags: string[];
  status: BacklinkPostStatus;
  scheduledAt: string | null;
  publishedAt: string | null;
  publishedUrl: string | null;
  attempts: number;
  lastError: string | null;
  linkStatus: 'ok' | 'missing' | 'error' | null;
  linkCheckedAt: string | null;
  html?: string;
};
export type BacklinkJobStatus = 'active' | 'paused' | 'canceled';
export type BacklinkSummary = { total: number; published: number; scheduled: number; review: number; failed: number; pending: number; linkOk: number; linkMissing: number };
export type BacklinkJob = {
  id: string;
  advertiserId: string;
  advertiserName: string;
  targetUrl: string;
  brandName: string | null;
  keywords: string[];
  notes?: string | null;
  status: BacklinkJobStatus;
  postsPerChannel: number;
  intervalDays: number;
  requireReview: boolean;
  disclosure: boolean;
  imageCount?: number;
  createdAt: string;
  createdBy: string | null;
  summary?: BacklinkSummary;
};
export type BacklinkImage = { id: string; name: string | null; mime: string; position: number };
export type BacklinkJobInput = {
  advertiserId: string;
  targetUrl: string;
  brandName: string;
  keywords: string[];
  notes: string;
  channelIds: string[];
  postsPerChannel: number;
  intervalDays: number;
  requireReview: boolean;
  disclosure: boolean;
  images: { name: string; dataUrl: string }[];
};

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const backlinkApi = {
  channels: () => apiFetch<{ channels: BacklinkChannel[]; canManageChannels: boolean; encryptionReady: boolean; aiReady: boolean }>('/backlinks/channels'),
  createChannel: (input: BacklinkChannelInput) => apiFetch<{ channel: BacklinkChannel }>('/backlinks/channels', { method: 'POST', ...json(input) }),
  updateChannel: (id: string, input: BacklinkChannelInput) => apiFetch<{ channel: BacklinkChannel }>(`/backlinks/channels/${id}`, { method: 'PUT', ...json(input) }),
  deleteChannel: (id: string) => apiFetch<{ ok: true }>(`/backlinks/channels/${id}`, { method: 'DELETE' }),
  testChannel: (id: string) => apiFetch<{ ok: boolean; error: string | null }>(`/backlinks/channels/${id}/test`, { method: 'POST', ...json({}) }),
  jobs: () => apiFetch<{ jobs: BacklinkJob[] }>('/backlinks/jobs'),
  createJob: (input: BacklinkJobInput) => apiFetch<{ jobId: string; posts: number; images: number; skippedImages: number }>('/backlinks/jobs', { method: 'POST', ...json(input) }),
  job: (id: string) => apiFetch<{ job: BacklinkJob; images: BacklinkImage[]; posts: BacklinkPost[] }>(`/backlinks/jobs/${id}`),
  setJobStatus: (id: string, status: BacklinkJobStatus) => apiFetch<{ ok: true }>(`/backlinks/jobs/${id}/status`, { method: 'POST', ...json({ status }) }),
  updatePost: (id: string, title: string, html: string) => apiFetch<{ post: BacklinkPost }>(`/backlinks/posts/${id}`, { method: 'PUT', ...json({ title, html }) }),
  postAction: (id: string, action: 'approve' | 'regenerate' | 'publish-now' | 'check-link' | 'cancel') =>
    apiFetch<{ post: BacklinkPost }>(`/backlinks/posts/${id}/${action}`, { method: 'POST', ...json({}) }),
  manualPublished: (id: string, url: string) => apiFetch<{ post: BacklinkPost }>(`/backlinks/posts/${id}/manual-published`, { method: 'POST', ...json({ url }) }),
};

/** 이미지는 로그인 토큰이 있어야 열려서, blob 주소로 받아 화면에 씁니다. */
export async function fetchBacklinkImage(id: string): Promise<string> {
  let token: string | null = null;
  try { token = localStorage.getItem('acc_token'); } catch { /* noop */ }
  const res = await fetch(`${API_BASE}/backlinks/images/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error('이미지를 불러오지 못했어요.');
  return URL.createObjectURL(await res.blob());
}

/** 업로드 전에 긴 변 1280px JPEG로 줄입니다(서버 한도 장당 600KB). */
export async function compressImage(file: File, maxSide = 1280): Promise<{ name: string; dataUrl: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`${file.name}: 이미지를 읽지 못했어요.`));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이미지를 줄이지 못했어요.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let quality = 0.85;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length * 0.75 > 550_000 && quality > 0.4) { quality -= 0.1; dataUrl = canvas.toDataURL('image/jpeg', quality); }
    return { name: file.name.replace(/\.[^.]+$/, '') + '.jpg', dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const MANUAL_PLATFORM_LABEL: Record<string, string> = {
  naver_blog: '네이버 블로그',
  tistory: '티스토리',
  blogger: '구글 블로거',
  other: '기타',
};
