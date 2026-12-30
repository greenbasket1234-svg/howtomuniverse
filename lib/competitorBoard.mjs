// ============================================================
// 콘텐츠·인사이트 > 경쟁사 광고 보드 (2026-12-31)
// ------------------------------------------------------------
// 한국에서만 나가는 일반 광고는 메타·구글·틱톡 모두 공식 API로 받을 수 없습니다
// (메타 광고 라이브러리 API는 EU에 노출되지 않은 광고 중 정치·사회 광고만 돌려줍니다).
// 그래서 보드는 "공식 광고 라이브러리를 바로 열고 → 광고주가 직접 저장"하는 흐름입니다.
// 이 파일은 서버(server.mjs)가 쓰는 규칙만 모았습니다. 화면 쪽 같은 규칙은
// src/intelligence/external/competitorBoard.ts에 있습니다.
// - 경쟁사 실제 성과(광고비·클릭·매출)는 알 수 없습니다. '오래 켜진 광고'는 성과가 아니라 신호일 뿐입니다.
// - 스크래핑(자동 수집 프로그램)은 각 사이트 약관에 어긋나서 쓰지 않습니다.
// ============================================================

/** 유료(PRO) 플랜이 없는 광고주 계정의 한도. 회사 직원은 한도가 없습니다. */
export const BOARD_FREE_LIMITS = Object.freeze({ competitors: 3, items: 20 });
/** 보드 하나(광고주 하나)에 둘 수 있는 최대치. 유료여도 서버를 지키려고 둡니다. */
export const BOARD_MAX = Object.freeze({ competitors: 50, items: 1000 });
/** 오래 켜진 광고로 보는 기준(일). */
export const LONG_RUNNING_DAYS = 30;
/** 이만큼 지나도록 켜져 있는지 확인하지 않았으면 '확인할 때'로 봅니다(일). */
export const RECHECK_AFTER_DAYS = 7;
/** 캡처 한 장 최대 크기(바이트). 화면에서 줄여서 보내므로 보통 300KB 안팎입니다. */
export const SHOT_MAX_BYTES = 1_500_000;
export const SHOT_MIMES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);

export const BOARD_PLATFORMS = Object.freeze(['메타', '구글', '유튜브', '틱톡', '네이버', '카카오', '당근', '기타']);
export const BOARD_FORMATS = Object.freeze(['이미지', '영상', '카드뉴스', '텍스트']);

export const BOARD_PLAN_REQUIRED = '이 기능은 유료 플랜(PRO)에서 쓸 수 있어요. 담당 매니저에게 문의해 주세요.';

/** 메타 페이지 ID: 숫자만 넣었거나, 광고 라이브러리/페이지 주소에 view_all_page_id·id가 있으면 그 숫자. */
export function parseMetaPageId(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^\d{5,25}$/.test(text)) return text;
  const m = text.match(/[?&](?:view_all_page_id|id)=(\d{5,25})\b/);
  return m ? m[1] : '';
}

/** 구글 광고 투명성 센터 광고주 ID(AR로 시작). 주소를 붙여 넣어도 ID만 뽑습니다. */
export function parseGoogleAdvertiserId(value) {
  const m = String(value || '').trim().match(/\b(AR\d{10,30})\b/);
  return m ? m[1] : '';
}

/** http(s) 주소만 받습니다. 아니면 ''. */
export function normalizeHttpUrl(value, max = 2000) {
  const text = String(value || '').trim().slice(0, max);
  if (!text) return '';
  try {
    const u = new URL(text);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

/** 웹사이트 주소나 도메인에서 도메인만(www. 뺌). */
export function domainOf(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

/** 'YYYY-MM-DD'만 받습니다(게재 시작일). 미래 날짜는 받지 않아요. */
export function parseStartDate(value, now = new Date()) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const d = new Date(`${text}T00:00:00+09:00`);
  if (Number.isNaN(d.getTime())) return null;
  if (d.getTime() > now.getTime() + 86_400_000) return null;
  if (d.getUTCFullYear() < 2004) return null;
  return text;
}

/** data:image/...;base64,... 를 { mime, bytes }로. 형식·크기가 안 맞으면 error. */
export function decodeShot(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return { error: '캡처는 JPG·PNG·WEBP 이미지만 올릴 수 있어요.' };
  const bytes = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!bytes.length) return { error: '캡처 파일이 비어 있어요.' };
  if (bytes.length > SHOT_MAX_BYTES) return { error: '캡처가 너무 커요. 1.5MB 이하로 올려 주세요.' };
  return { mime: m[1], bytes };
}

/** 플랜·사용량으로 지금 더 넣을 수 있는지. kind: 'competitors' | 'items' */
export function boardLimitError(kind, { pro, used }) {
  const max = BOARD_MAX[kind];
  if (used >= max) return kind === 'competitors' ? `경쟁사는 광고주 한 곳에 ${max}곳까지 등록할 수 있어요.` : `보드에는 광고주 한 곳에 ${max}개까지 저장할 수 있어요.`;
  if (pro) return '';
  const free = BOARD_FREE_LIMITS[kind];
  if (used < free) return '';
  return kind === 'competitors'
    ? `무료로는 경쟁사를 ${free}곳까지 등록할 수 있어요. 더 등록하려면 유료 플랜(PRO)이 필요해요.`
    : `무료로는 보드에 광고를 ${free}개까지 저장할 수 있어요. 더 저장하려면 유료 플랜(PRO)이 필요해요.`;
}

const DAY = 86_400_000;
const toTime = (v) => (v ? new Date(v).getTime() : NaN);

/**
 * 게재 시작일부터 '마지막으로 켜져 있는 걸 확인한 날'(끝났으면 끝난 날)까지 며칠인지.
 * 시작일을 모르면 null. 확인하지 않은 날까지 켜져 있었다고 치지 않습니다.
 */
export function runningDays(item) {
  const start = toTime(item?.ad_started_at);
  if (!Number.isFinite(start)) return null;
  const endRaw = item?.ad_status === 'inactive'
    ? (item.ad_stopped_at || item.last_seen_at || item.updated_at)
    : (item?.last_seen_at || item?.created_at);
  const end = toTime(endRaw);
  if (!Number.isFinite(end) || end < start) return 1;
  return Math.floor((end - start) / DAY) + 1;
}

/** 켜져 있는 광고인데 RECHECK_AFTER_DAYS일 넘게 확인하지 않았는지. */
export function needsRecheck(item, now = Date.now()) {
  if (item?.ad_status === 'inactive') return false;
  const last = toTime(item?.last_seen_at || item?.created_at);
  if (!Number.isFinite(last)) return false;
  return now - last >= RECHECK_AFTER_DAYS * DAY;
}

// ── AI 패턴 정리 ──────────────────────────────────────────
export const BOARD_SUMMARY_SYSTEM = [
  '당신은 한국 퍼포먼스 마케팅 대행사 "하우투엠"의 광고 기획 도우미입니다.',
  '광고주가 직접 모은 경쟁사 광고(문구·제목·CTA·후킹 태그·게재 기간)를 보고 공통 패턴을 정리합니다.',
  '규칙:',
  '1) 경쟁사의 광고비·클릭·매출은 아무도 모릅니다. "성과가 좋다", "잘된다"고 단정하지 말고, 오래 켜져 있는 광고는 "오래 켜져 있다"고만 씁니다.',
  '2) 받은 자료에 없는 사실이나 숫자를 만들지 않습니다.',
  '3) ideas는 경쟁사 문구를 그대로 베끼지 않고, 구성·후킹 방식만 참고해 우리 브랜드에 맞게 새로 쓰는 방향으로 제안합니다. 경쟁사 브랜드명·고유 문구는 넣지 않습니다.',
  '4) 모든 문장은 쉬운 존댓말로 짧게 씁니다.',
  '반드시 아래 JSON 형식으로만 답하세요. 코드블록이나 설명 없이 JSON만 씁니다.',
  '{"summary":"전체 요약 2~3문장","patterns":[{"title":"패턴 이름","detail":"어떤 광고에서 어떻게 쓰였는지 한두 문장","count":0}],"ideas":["우리 광고에 써 볼 방향 한 문장"],"cautions":["주의할 점 한 문장"]}',
].join('\n');

/** AI에 보낼 광고 목록 글. 문구가 하나도 없는 광고는 뺍니다(캡처만 있는 광고는 AI가 읽지 못함). */
export function buildSummaryPrompt({ advertiserName, items }) {
  const rows = [];
  let skipped = 0;
  for (const it of items) {
    const text = [it.headline, it.body, it.cta].map(x => String(x || '').trim()).filter(Boolean);
    if (!text.length && !(it.hook_types || []).length && !String(it.note || '').trim()) { skipped += 1; continue; }
    const days = runningDays(it);
    rows.push([
      `- 경쟁사: ${it.competitor_name || '-'}`,
      `매체: ${it.platform || '-'}`,
      `형식: ${it.content_type || '-'}`,
      days ? `게재 ${days}일째${days >= LONG_RUNNING_DAYS ? '(오래 켜진 광고)' : ''}${it.ad_status === 'inactive' ? ', 지금은 끝남' : ''}` : '게재 기간 모름',
      it.headline ? `제목: ${String(it.headline).slice(0, 200)}` : '',
      it.body ? `문구: ${String(it.body).slice(0, 600)}` : '',
      it.cta ? `CTA: ${String(it.cta).slice(0, 80)}` : '',
      (it.hook_types || []).length ? `후킹: ${it.hook_types.join(', ')}` : '',
      it.note ? `메모: ${String(it.note).slice(0, 300)}` : '',
    ].filter(Boolean).join(' | '));
    if (rows.length >= 60) break;
  }
  const prompt = `우리 광고주: ${advertiserName || '-'}\n저장된 경쟁사 광고 ${rows.length}개:\n${rows.join('\n')}`;
  return { prompt, used: rows.length, skipped };
}

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** AI 답을 정해진 모양으로만 받습니다. */
export function parseSummary(raw) {
  const cleaned = String(raw || '').trim().replace(/^```(?:json)?\s*|```$/g, '');
  let data;
  try { data = JSON.parse(cleaned); } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  const list = (v) => (Array.isArray(v) ? v : []);
  const out = {
    summary: clip(data.summary, 800),
    patterns: list(data.patterns).slice(0, 8).map(p => ({ title: clip(p?.title, 80), detail: clip(p?.detail, 300), count: Math.max(0, Math.round(Number(p?.count) || 0)) })).filter(p => p.title),
    ideas: list(data.ideas).slice(0, 6).map(x => clip(x, 200)).filter(Boolean),
    cautions: list(data.cautions).slice(0, 4).map(x => clip(x, 200)).filter(Boolean),
  };
  if (!out.summary && !out.patterns.length) return null;
  return out;
}

// ── 콘텐츠제작소로 보내기 ─────────────────────────────────
const STUDIO_CHANNEL = { 메타: '메타', 구글: '구글 검색', 유튜브: '유튜브', 틱톡: '틱톡', 네이버: '네이버 검색', 카카오: '카카오', 당근: '당근' };

/** 제작소 광고 제작 화면(/production/ad)으로 넘길 값. 참고 광고를 그대로 베끼지 않도록 요청 문장에 못 박습니다. */
export function buildStudioParams({ advertiserName, competitorName, item }) {
  const qs = new URLSearchParams();
  if (advertiserName) qs.set('patternAdvertiser', advertiserName);
  qs.set('patternTitle', clip(`${advertiserName || '우리 브랜드'} · ${competitorName || '경쟁사'} 광고 참고 새 소재`, 120));
  const hook = (item.hook_types || [])[0];
  if (hook) qs.set('patternHook', clip(hook, 40));
  const channel = STUDIO_CHANNEL[item.platform];
  if (channel) qs.set('patternChannel', channel);
  const ref = [
    item.headline ? `제목 "${clip(item.headline, 80)}"` : '',
    item.body ? `문구 "${clip(item.body, 180)}"` : '',
    item.cta ? `CTA "${clip(item.cta, 30)}"` : '',
    item.content_type ? `형식 ${item.content_type}` : '',
  ].filter(Boolean).join(', ');
  const request = `경쟁사 광고를 그대로 따라 하지 말고 구성과 후킹 방식만 참고해서 우리 브랜드 내용으로 새로 써 줘. 경쟁사 이름과 고유 문구는 쓰지 마.${ref ? ` 참고 광고: ${ref}` : ''}`;
  // 제작소 서버가 요청 문장을 500자까지 받아서 480자 안으로 맞춥니다.
  qs.set('patternRequest', clip(request, 480));
  return qs;
}

// ── DB ────────────────────────────────────────────────────
// db/schema.sql에도 같은 내용이 있습니다(서버 시작 때 적용). 처음 쓸 때 한 번 더 확인해요.
export const COMPETITOR_BOARD_SCHEMA_SQL = `
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS search_keyword TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS meta_page_id TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS google_advertiser_id TEXT;
ALTER TABLE references_store ADD COLUMN IF NOT EXISTS ad_stopped_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS competitor_ad_shots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  reference_id UUID NOT NULL REFERENCES references_store(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_competitor_ad_shots_ref ON competitor_ad_shots(reference_id);
CREATE TABLE IF NOT EXISTS competitor_board_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  summary JSONB NOT NULL,
  ad_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_competitor_board_summaries_adv ON competitor_board_summaries(advertiser_id, created_at DESC);
CREATE TABLE IF NOT EXISTS competitor_board_runs (
  run_key TEXT PRIMARY KEY,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

// ── 접근 범위 ─────────────────────────────────────────────
/**
 * 경쟁사(그리고 경쟁사에 연결된 광고)를 이 사람이 볼 수 있는지.
 * advertiser_id가 없는 행은 회사 공통 자료라서 광고주 계정에는 보이지 않습니다(2026-12-31).
 * canAccess는 lib/authHelpers.mjs의 canAccessAdvertiser를 넘겨받습니다.
 */
export function canSeeCompetitorRow(user, advertiserId, canAccess) {
  if (!user) return false;
  if (!advertiserId) return !user.isAdvertiserAccount;
  return canAccess(user, String(advertiserId));
}

/** 저장된 광고 행을 화면에 보낼 모양으로. */
export function boardItemToJson(row, now = Date.now()) {
  const days = runningDays(row);
  return {
    id: String(row.id),
    competitorId: row.competitor_id ? String(row.competitor_id) : null,
    competitorName: row.competitor_name || '',
    platform: row.platform || '',
    contentType: row.content_type || '',
    url: row.url || '',
    headline: row.headline || '',
    body: row.body || '',
    cta: row.cta || '',
    hookTypes: row.hook_types || [],
    note: row.note || '',
    shotId: row.shot_id ? String(row.shot_id) : null,
    thumbnailUrl: row.shot_id ? '' : (row.thumbnail_url || ''),
    adStartedAt: row.ad_started_at ? new Date(row.ad_started_at).toISOString().slice(0, 10) : '',
    adStatus: row.ad_status === 'inactive' ? 'inactive' : 'active',
    lastSeenAt: row.last_seen_at || row.created_at || null,
    stoppedAt: row.ad_stopped_at || null,
    runningDays: days,
    longRunning: days !== null && days >= LONG_RUNNING_DAYS,
    needsRecheck: needsRecheck(row, now),
    usedInProduction: row.status === 'used_in_production',
    createdAt: row.created_at,
  };
}

export function competitorToJson(row) {
  return {
    id: String(row.id),
    name: row.name,
    industry: row.industry || '',
    websiteUrl: row.website_url || '',
    searchKeyword: row.search_keyword || '',
    metaPageId: row.meta_page_id || '',
    googleAdvertiserId: row.google_advertiser_id || '',
    priority: row.priority || 'normal',
    itemCount: Number(row.item_count || 0),
    createdAt: row.created_at,
  };
}

/** 경쟁사 등록·수정 입력. 잘못된 값은 error. */
export function parseCompetitorInput(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name || '').trim().slice(0, 200);
    if (!name) return { error: '경쟁사 이름을 넣어 주세요.' };
    out.name = name;
  }
  if (!partial || body.searchKeyword !== undefined) out.search_keyword = String(body.searchKeyword || '').trim().slice(0, 100) || null;
  if (!partial || body.industry !== undefined) out.industry = String(body.industry || '').trim().slice(0, 100) || null;
  if (!partial || body.websiteUrl !== undefined) {
    const raw = String(body.websiteUrl || '').trim();
    const domain = domainOf(raw);
    if (raw && !domain) return { error: '웹사이트 주소를 확인해 주세요.' };
    out.website_url = domain || null;
  }
  if (!partial || body.metaPage !== undefined) {
    const raw = String(body.metaPage || '').trim();
    const id = parseMetaPageId(raw);
    if (raw && !id) return { error: '메타 페이지 ID는 숫자이거나, 광고 라이브러리 주소에 view_all_page_id가 있어야 해요.' };
    out.meta_page_id = id || null;
  }
  if (!partial || body.googleAdvertiser !== undefined) {
    const raw = String(body.googleAdvertiser || '').trim();
    const id = parseGoogleAdvertiserId(raw);
    if (raw && !id) return { error: '구글 광고주 ID는 AR로 시작해요. 광고 투명성 센터의 광고주 주소를 붙여 넣어 주세요.' };
    out.google_advertiser_id = id || null;
  }
  if (!partial || body.priority !== undefined) out.priority = ['high', 'normal', 'low'].includes(body.priority) ? body.priority : 'normal';
  return { value: out };
}

/** 보드 광고 저장·수정 입력. */
export function parseBoardItemInput(body, { partial = false, now = new Date() } = {}) {
  const out = {};
  const text = (v, n) => String(v ?? '').trim().slice(0, n);
  if (!partial || body.platform !== undefined) out.platform = BOARD_PLATFORMS.includes(body.platform) ? body.platform : '기타';
  if (!partial || body.contentType !== undefined) out.content_type = BOARD_FORMATS.includes(body.contentType) ? body.contentType : null;
  if (!partial || body.url !== undefined) {
    const raw = text(body.url, 2000);
    const url = normalizeHttpUrl(raw);
    if (raw && !url) return { error: '광고 링크는 http:// 또는 https:// 로 시작해야 해요.' };
    out.url = url || null;
  }
  if (!partial || body.headline !== undefined) out.headline = text(body.headline, 300) || null;
  if (!partial || body.body !== undefined) out.body = text(body.body, 3000) || null;
  if (!partial || body.cta !== undefined) out.cta = text(body.cta, 80) || null;
  if (!partial || body.note !== undefined) out.note = text(body.note, 1000) || null;
  if (!partial || body.hookTypes !== undefined) {
    out.hook_types = (Array.isArray(body.hookTypes) ? body.hookTypes : String(body.hookTypes || '').split(','))
      .map(x => String(x).trim().slice(0, 30)).filter(Boolean).slice(0, 8);
  }
  if (!partial || body.adStartedAt !== undefined) {
    const raw = text(body.adStartedAt, 20);
    const d = parseStartDate(raw, now);
    if (raw && !d) return { error: '게재 시작일은 오늘이나 지난 날짜로 넣어 주세요.' };
    out.ad_started_at = d;
  }
  return { value: out };
}
