// ============================================================
// 콘텐츠·인사이트 > 경쟁사 광고 보드 - 화면 쪽 규칙과 서버 호출 (2026-12-31)
// ------------------------------------------------------------
// 한국에서만 나가는 일반 광고는 메타·구글·틱톡 모두 공식 API로 받을 수 없어서,
// 공식 광고 라이브러리를 "바로 열기"로 열어 보고 광고주가 직접 저장합니다.
// 서버 규칙은 lib/competitorBoard.mjs에 있습니다.
// ============================================================
import { apiFetch } from '../../hooks/useApi';
import { API_BASE } from '../../config/runtime';

export const BOARD_PLATFORMS = ['메타', '구글', '유튜브', '틱톡', '네이버', '카카오', '당근', '기타'] as const;
export const BOARD_FORMATS = ['이미지', '영상', '카드뉴스', '텍스트'] as const;
export const HOOK_SUGGESTIONS = ['가격·할인', '후기·사례', '문제 제기', '비교', '숫자·통계', '한정·마감', '무료·체험', '전문가·권위', '감성·공감', '질문형'];

export type BoardCompetitor = {
  id: string; name: string; industry: string; websiteUrl: string; searchKeyword: string;
  metaPageId: string; googleAdvertiserId: string; priority: 'high' | 'normal' | 'low'; itemCount: number; createdAt: string;
};
export type BoardItem = {
  id: string; competitorId: string | null; competitorName: string; platform: string; contentType: string;
  url: string; headline: string; body: string; cta: string; hookTypes: string[]; note: string;
  shotId: string | null; thumbnailUrl: string; adStartedAt: string; adStatus: 'active' | 'inactive';
  lastSeenAt: string | null; stoppedAt: string | null; runningDays: number | null; longRunning: boolean;
  needsRecheck: boolean; usedInProduction: boolean; createdAt: string;
};
export type BoardSummary = {
  summary: string; patterns: { title: string; detail: string; count: number }[]; ideas: string[]; cautions: string[];
  adCount: number; skipped?: number; createdBy: string; createdAt: string;
};
export type BoardPlan = {
  gated: boolean; pro: boolean; limits: { competitors: number; items: number } | null;
  usage: { competitors: number; items: number }; longRunningDays: number; recheckAfterDays: number;
};
export type BoardData = { advertiser: { id: string; name: string }; plan: BoardPlan; competitors: BoardCompetitor[]; items: BoardItem[]; summary: BoardSummary | null };

export type CompetitorInput = { name: string; searchKeyword?: string; websiteUrl?: string; metaPage?: string; googleAdvertiser?: string; industry?: string; priority?: string };
export type ItemInput = {
  competitorId?: string; platform?: string; contentType?: string; url?: string; headline?: string; body?: string; cta?: string;
  hookTypes?: string[]; note?: string; adStartedAt?: string; stillRunning?: boolean; shot?: string; removeShot?: boolean;
};

export const competitorBoardApi = {
  load: (advertiserId: string) => apiFetch<BoardData>(`/competitor-board?advertiserId=${encodeURIComponent(advertiserId)}`),
  addCompetitor: (advertiserId: string, input: CompetitorInput) => apiFetch<BoardCompetitor>('/competitor-board/competitors', { method: 'POST', body: JSON.stringify({ advertiserId, ...input }) }),
  updateCompetitor: (id: string, input: Partial<CompetitorInput>) => apiFetch<BoardCompetitor>(`/competitor-board/competitors/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteCompetitor: (id: string) => apiFetch<{ ok: boolean }>(`/competitor-board/competitors/${id}`, { method: 'DELETE' }),
  addItem: (input: ItemInput) => apiFetch<BoardItem>('/competitor-board/items', { method: 'POST', body: JSON.stringify(input) }),
  updateItem: (id: string, input: ItemInput) => apiFetch<BoardItem>(`/competitor-board/items/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  checkItem: (id: string, running: boolean) => apiFetch<BoardItem>(`/competitor-board/items/${id}/check`, { method: 'POST', body: JSON.stringify({ running }) }),
  studio: (id: string) => apiFetch<{ next: string }>(`/competitor-board/items/${id}/studio`, { method: 'POST', body: '{}' }),
  deleteItem: (id: string) => apiFetch<{ ok: boolean }>(`/competitor-board/items/${id}`, { method: 'DELETE' }),
  summarize: (advertiserId: string) => apiFetch<BoardSummary>('/competitor-board/summary', { method: 'POST', body: JSON.stringify({ advertiserId }) }),
};

export function isBoardPlanError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { status?: number }).status === 402);
}

/** 캡처 이미지는 로그인 토큰이 있어야 열려서, 토큰을 붙여 받아 화면용 주소(blob:)로 바꿉니다. */
export async function fetchShotUrl(shotId: string): Promise<string> {
  let token: string | null = null;
  try { token = localStorage.getItem('acc_token'); } catch { token = null; }
  const res = await fetch(`${API_BASE}/competitor-board/shots/${shotId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error('캡처를 불러오지 못했어요.');
  return URL.createObjectURL(await res.blob());
}

// ── 공식 광고 라이브러리 바로 열기 ───────────────────────────
export type LibraryLink = { key: string; label: string; url: string; hint: string };

/**
 * 경쟁사 하나에 대해 공식 광고 라이브러리·검색 결과 링크를 만듭니다.
 * - 메타: 광고 라이브러리 웹사이트는 한국 일반 광고도 보여요(API로는 안 나옴). 페이지 ID가 있으면 그 페이지 광고만.
 * - 구글: 광고 투명성 센터. 광고주 ID(AR…)를 넣었으면 그 광고주 페이지, 아니면 한국 지역 첫 화면(검색창에 도메인 입력).
 * - 틱톡: 크리에이티브 센터 인기 광고(지역·업종은 화면에서 고름).
 * - 네이버·다음(카카오): 공개 광고 라이브러리가 없어서 검색 결과로 바로 갑니다(파워링크·검색광고가 같이 보여요).
 */
export function libraryLinks(c: Pick<BoardCompetitor, 'name' | 'searchKeyword' | 'websiteUrl' | 'metaPageId' | 'googleAdvertiserId'>): LibraryLink[] {
  const keyword = (c.searchKeyword || c.name || '').trim();
  const q = encodeURIComponent(keyword);
  const meta = c.metaPageId
    ? `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=KR&view_all_page_id=${encodeURIComponent(c.metaPageId)}&search_type=page&media_type=all`
    : `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=KR&q=${q}&search_type=keyword_unordered&media_type=all`;
  const google = c.googleAdvertiserId
    ? `https://adstransparency.google.com/advertiser/${encodeURIComponent(c.googleAdvertiserId)}?region=KR`
    : 'https://adstransparency.google.com/?region=KR';
  return [
    { key: 'meta', label: '메타 광고 라이브러리', url: meta, hint: c.metaPageId ? '이 페이지가 낸 광고를 바로 보여 줘요. 광고마다 게재 시작일이 나와요.' : `"${keyword}"로 검색해요. 경쟁사 페이지를 찾으면 페이지 ID를 등록해 두세요.` },
    { key: 'google', label: '구글 광고 투명성 센터', url: google, hint: c.googleAdvertiserId ? '이 광고주의 검색·유튜브·디스플레이 광고를 보여 줘요.' : `검색창에 ${c.websiteUrl || keyword}를 넣어 찾아 주세요.` },
    { key: 'tiktok', label: '틱톡 크리에이티브 센터', url: 'https://ads.tiktok.com/business/ko/creativecenter', hint: "'인기 광고'에서 지역을 한국으로, 업종을 고르면 인기 광고가 나와요. 경쟁사 광고가 없을 수도 있어요." },
    { key: 'naver', label: '네이버 검색', url: `https://search.naver.com/search.naver?query=${q}`, hint: '네이버는 광고 라이브러리가 없어요. 검색 결과의 파워링크를 확인해요.' },
    { key: 'daum', label: '다음 검색(카카오)', url: `https://search.daum.net/search?q=${q}`, hint: '카카오도 광고 라이브러리가 없어요. 검색 결과의 광고를 확인해요.' },
  ];
}

/** 메타 페이지 ID: 숫자만, 또는 주소의 view_all_page_id·id. 서버 규칙과 같아요. */
export function parseMetaPageId(value: string): string {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^\d{5,25}$/.test(text)) return text;
  const m = text.match(/[?&](?:view_all_page_id|id)=(\d{5,25})\b/);
  return m ? m[1] : '';
}

/** 캡처를 긴 변 1280px JPEG로 줄여 data URL로. 너무 크면 품질을 낮춰 한 번 더. */
export async function shrinkImage(file: File, maxSide = 1280): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('캡처는 JPG·PNG·WEBP 이미지만 올릴 수 있어요.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지를 읽지 못했어요.'));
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
    let out = canvas.toDataURL('image/jpeg', 0.82);
    if (out.length > 1_900_000) out = canvas.toDataURL('image/jpeg', 0.6);
    if (out.length > 1_900_000) throw new Error('캡처가 너무 커요. 화면을 나눠서 찍어 주세요.');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** '게재 N일째' 같은 짧은 설명. 시작일을 모르면 ''. */
export function runningLabel(item: Pick<BoardItem, 'runningDays' | 'adStatus'>): string {
  if (item.runningDays == null) return '';
  return item.adStatus === 'inactive' ? `${item.runningDays}일 게재 후 끝남` : `게재 ${item.runningDays}일째`;
}
