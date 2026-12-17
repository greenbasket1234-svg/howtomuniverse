/* ========================================================================
   소규모 백링크 자동화 (플러스 서비스 > 백링크 자동화, 2026-12-18)
   -----------------------------------------------------------------------
   광고주 URL·키워드·이미지를 받아 AI가 채널마다 다른 글을 쓰고, 우리가 가진 채널(워드프레스는 자동 발행,
   네이버 블로그·티스토리처럼 글쓰기 API가 없는 곳은 수동 발행)에 며칠 간격으로 나눠 올립니다.
   발행 뒤에는 글에 광고주 링크가 살아 있는지 주기적으로 확인합니다.
   이 파일은 DB·네트워크 없이 계산만 하는 함수들입니다(server.mjs가 씁니다).
   ======================================================================== */

export const BACKLINK_MAX_KEYWORDS = 5;
export const BACKLINK_MAX_IMAGES = 8;
export const BACKLINK_MAX_IMAGE_BYTES = 600_000; // 화면이 1280px JPEG로 줄여서 보냅니다(장당 보통 150~300KB). 8장이 요청 한도(5MB) 안에 들어가야 합니다.
export const BACKLINK_MAX_CHANNELS_PER_JOB = 30;
export const BACKLINK_MAX_POSTS_PER_CHANNEL = 3;
export const BACKLINK_WORKER_MINUTES = 5;
export const BACKLINK_RECHECK_DAYS = 7;

export const MANUAL_PLATFORMS = {
  naver_blog: '네이버 블로그',
  tistory: '티스토리',
  blogger: '구글 블로거',
  other: '기타',
};

export const POST_STATUS_LABEL = {
  queued: '글 작성 대기',
  generating: '글 작성 중',
  review: '검토 필요',
  scheduled: '발행 예약',
  publishing: '발행 중',
  published: '발행 완료',
  failed: '실패',
  canceled: '취소',
};

/** http(s) 주소만 받습니다. 끝의 / 는 정리하고, 틀리면 null. */
export function normalizeUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname.includes('.') || u.username || u.password) return null;
  u.hash = '';
  const s = u.toString();
  return u.pathname === '/' && !u.search ? s.replace(/\/$/, '') : s;
}

/** 링크 확인·비교용 호스트(www. 제거, 소문자) */
export function hostKey(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

/** 키워드: 쉼표·줄바꿈 구분, 공백 정리, 중복 제거, 최대 5개, 각 40자 */
export function parseKeywords(value) {
  const parts = Array.isArray(value) ? value : String(value ?? '').split(/[,\n]/);
  const out = [];
  for (const p of parts) {
    const k = String(p ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (k && !out.includes(k)) out.push(k);
    if (out.length >= BACKLINK_MAX_KEYWORDS) break;
  }
  return out;
}

const clampInt = (v, min, max, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

/** 작업 신청 값 정리. 틀린 값이 있으면 { error } */
export function normalizeJobInput(body) {
  const targetUrl = normalizeUrl(body?.targetUrl);
  if (!targetUrl) return { error: '광고주 사이트 주소(URL)를 정확히 입력해 주세요.' };
  const keywords = parseKeywords(body?.keywords);
  if (!keywords.length) return { error: '키워드를 1개 이상 입력해 주세요.' };
  const channelIds = [...new Set((Array.isArray(body?.channelIds) ? body.channelIds : []).map(String).filter(id => /^[0-9a-f-]{36}$/i.test(id)))];
  if (!channelIds.length) return { error: '글을 올릴 채널을 1개 이상 골라 주세요.' };
  if (channelIds.length > BACKLINK_MAX_CHANNELS_PER_JOB) return { error: `채널은 한 번에 ${BACKLINK_MAX_CHANNELS_PER_JOB}개까지 고를 수 있어요.` };
  return {
    value: {
      targetUrl,
      brandName: String(body?.brandName ?? '').trim().slice(0, 60),
      keywords,
      notes: String(body?.notes ?? '').trim().slice(0, 1000),
      channelIds,
      postsPerChannel: clampInt(body?.postsPerChannel, 1, BACKLINK_MAX_POSTS_PER_CHANNEL, 1),
      intervalDays: clampInt(body?.intervalDays, 1, 30, 3),
      requireReview: body?.requireReview !== false,
      disclosure: body?.disclosure !== false,
    },
  };
}

/** data:image/...;base64 이미지 정리(JPG·PNG·WEBP, 장당 600KB, 최대 8장). 틀린 이미지는 건너뜁니다. */
export function parseImages(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(item?.dataUrl ?? ''));
    if (!m) continue;
    const bytes = Buffer.from(m[2], 'base64');
    if (!bytes.length || bytes.length > BACKLINK_MAX_IMAGE_BYTES) continue;
    const name = String(item?.name ?? '').replace(/[^\w.\-가-힣 ]/g, '').trim().slice(0, 80) || `image-${out.length + 1}`;
    out.push({ mime: m[1], bytes, name });
    if (out.length >= BACKLINK_MAX_IMAGES) break;
  }
  return out;
}

/**
 * 발행 예정 시각. 같은 채널의 글은 intervalDays 간격, 채널끼리는 6시간씩 엇갈리고, 0~3시간 무작위로 흩어
 * 여러 사이트에 같은 시각에 한꺼번에 올라가지 않게 합니다. 한국 시간 새벽(0~8시)에 걸리면 9시 이후로 미룹니다.
 */
export function planSchedule({ channelIds, postsPerChannel, intervalDays, start = new Date(), random = Math.random }) {
  const out = [];
  channelIds.forEach((channelId, ci) => {
    for (let k = 0; k < postsPerChannel; k++) {
      let t = start.getTime() + k * intervalDays * 86_400_000 + (ci % 4) * 6 * 3_600_000 + Math.floor(random() * 3 * 3_600_000);
      const kstHour = new Date(t + 9 * 3_600_000).getUTCHours();
      if (kstHour < 9) t += (9 - kstHour) * 3_600_000;
      out.push({ channelId, seq: k, scheduledAt: new Date(t) });
    }
  });
  return out;
}

/** 글마다 주 키워드와 링크 문구(앵커)를 돌려가며 정합니다. 같은 앵커가 몰리면 부자연스러운 링크로 보입니다. */
export function pickAngle(index, keywords, brandName, targetUrl) {
  const keyword = keywords[index % keywords.length];
  const anchors = [brandName || hostKey(targetUrl), keyword, `${brandName || keyword} 바로가기`, hostKey(targetUrl), `${keyword} 알아보기`].filter(Boolean);
  const angles = ['처음 알아보는 사람을 위한 안내', '고를 때 확인할 점 체크리스트', '자주 묻는 질문 정리', '비교·선택 기준', '이용 전 준비와 과정', '지역·상황별 팁'];
  return { keyword, anchor: anchors[index % anchors.length], angle: angles[index % angles.length] };
}

export const BACKLINK_SYSTEM = `당신은 한국어 정보성 블로그 글을 쓰는 에디터입니다.
광고주 사이트를 소개하는 글을 쓰지만, 읽는 사람에게 실제로 도움이 되는 정보 글이어야 합니다.

반드시 지킬 것:
- 지어낸 후기·체험담·환자/고객 사례·별점·수상·통계·가격을 쓰지 않습니다. "제가 직접 가 봤는데" 같은 1인칭 경험담도 쓰지 않습니다.
- 받은 정보(사이트 주소, 브랜드명, 키워드, 메모)에 없는 사실은 단정하지 않습니다. 모르면 일반적인 정보로 씁니다.
- "최고", "1위", "100% 효과", "부작용 없음" 같은 확인할 수 없는 최상급·보장 표현을 쓰지 않습니다. 의료·건강·금융 주제는 특히 조심하고, 필요하면 전문가 상담을 권합니다.
- 광고주 링크는 본문 중간 자연스러운 문장 안에 정확히 1번 넣습니다. 링크 문구(앵커)는 받은 앵커를 그대로 씁니다.
- 같은 광고주로 여러 글을 쓰므로, 받은 '글 방향'에 맞춰 제목·구성·첫 문장을 매번 다르게 씁니다.
- 분량은 본문 1,500~2,500자. 소제목(h2) 3~5개.
- html에는 <h2>, <h3>, <p>, <ul>, <ol>, <li>, <strong>, <a href>만 씁니다. 이미지 자리에는 {{IMAGE_1}} 처럼 번호 표시만 단독 줄로 넣습니다(받은 이미지 수만큼만).
- 제목(title)은 40자 이내, 주 키워드를 자연스럽게 포함합니다.
- excerpt는 검색 결과에 보일 요약 한 문장(80자 이내)입니다. tags는 3~6개입니다.`;

export const BACKLINK_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['title', 'excerpt', 'html', 'tags'],
  properties: {
    title: { type: 'string' },
    excerpt: { type: 'string' },
    html: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

/** Claude에 보낼 글 요청 */
export function buildArticlePrompt({ job, keyword, anchor, angle, imageCount, channelName, previousTitles = [] }) {
  return [
    `광고주 사이트: ${job.target_url}`,
    job.brand_name ? `브랜드(상호)명: ${job.brand_name}` : null,
    `주 키워드: ${keyword}`,
    `함께 쓸 수 있는 키워드: ${(job.keywords || []).filter(k => k !== keyword).join(', ') || '(없음)'}`,
    `글 방향: ${angle}`,
    `링크: <a href="${job.target_url}">${anchor}</a> (이 태그 그대로 본문에 1번)`,
    `이미지 수: ${imageCount}장${imageCount ? ` ({{IMAGE_1}}~{{IMAGE_${imageCount}}})` : ''}`,
    `올라갈 채널: ${channelName}`,
    job.notes ? `광고주 메모(사실로 써도 되는 정보): ${job.notes}` : null,
    previousTitles.length ? `이미 쓴 제목(겹치지 않게): ${previousTitles.slice(-10).join(' / ')}` : null,
  ].filter(Boolean).join('\n');
}

const ALLOWED_TAGS = new Set(['h2', 'h3', 'p', 'ul', 'ol', 'li', 'strong', 'em', 'a', 'br', 'figure', 'img', 'blockquote']);
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * AI가 준 HTML을 허용한 태그만 남깁니다. a는 http(s) href만, 나머지 속성은 모두 지웁니다.
 * script·style·iframe은 내용째 지웁니다.
 */
export function sanitizeArticleHtml(html) {
  let s = String(html ?? '');
  s = s.replace(/<(script|style|iframe|object|embed|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (tag, name, attrs) => {
    const n = name.toLowerCase();
    if (!ALLOWED_TAGS.has(n)) return '';
    if (tag.startsWith('</')) return n === 'br' || n === 'img' ? '' : `</${n}>`;
    if (n === 'a') {
      const m = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      const href = m ? (m[2] ?? m[3] ?? m[4] ?? '') : '';
      return /^https?:\/\//i.test(href.trim()) ? `<a href="${escAttr(href.trim())}">` : '<a>';
    }
    if (n === 'img') {
      const m = /\bsrc\s*=\s*"([^"]*)"/i.exec(attrs);
      const alt = /\balt\s*=\s*"([^"]*)"/i.exec(attrs);
      return m && /^https?:\/\//i.test(m[1]) ? `<img src="${escAttr(m[1])}" alt="${escAttr(alt?.[1] || '')}">` : '';
    }
    return `<${n}>`;
  });
  return s.trim();
}

/** 본문에 광고주 링크가 몇 개 있는지(호스트 기준) */
export function countTargetLinks(html, targetUrl) {
  const host = hostKey(targetUrl);
  if (!host) return 0;
  let n = 0;
  for (const m of String(html ?? '').matchAll(/<a\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)/gi)) {
    const h = hostKey(m[1].replace(/&amp;/g, '&'));
    if (h === host || h.endsWith(`.${host}`)) n++;
  }
  return n;
}

/** 링크가 빠졌으면 마지막 문단 뒤에 한 줄로 넣습니다(AI가 가끔 빼먹습니다). */
export function ensureTargetLink(html, targetUrl, anchor) {
  if (countTargetLinks(html, targetUrl) > 0) return html;
  return `${html}\n<p>자세한 내용은 <a href="${escAttr(targetUrl)}">${escAttr(anchor)}</a>에서 확인할 수 있습니다.</p>`;
}

/** 광고 표기(경제적 대가를 받은 홍보 글임을 알림). 표시광고법·추천보증 심사지침 기준으로 글 맨 위에 둡니다. */
export function disclosureHtml(brandName) {
  return `<p><strong>[광고]</strong> 이 글은 ${escAttr(brandName || '광고주')}의 의뢰를 받아 작성한 홍보 콘텐츠입니다.</p>`;
}

/** {{IMAGE_n}} 자리에 이미지를 넣습니다. urls[i]가 없으면 그 자리를 지웁니다. 쓰이지 않은 이미지는 끝에 붙입니다. */
export function fillImagePlaceholders(html, urls, alt = '') {
  const used = new Set();
  let out = String(html ?? '').replace(/(?:<p>\s*)?\{\{IMAGE_(\d+)\}\}(?:\s*<\/p>)?/g, (_, d) => {
    const i = Number(d) - 1;
    if (!urls[i] || used.has(i)) return '';
    used.add(i);
    return `<figure><img src="${escAttr(urls[i])}" alt="${escAttr(alt)}"></figure>`;
  });
  urls.forEach((u, i) => { if (u && !used.has(i)) out += `\n<figure><img src="${escAttr(u)}" alt="${escAttr(alt)}"></figure>`; });
  return out;
}

/** 발행된 페이지 HTML에 광고주 링크가 있는지 */
export function pageHasTargetLink(pageHtml, targetUrl) {
  return countTargetLinks(pageHtml, targetUrl) > 0;
}

/** 워드프레스 사이트 주소 → REST API 기본 주소 */
export function wordpressApiBase(siteUrl) {
  const u = normalizeUrl(siteUrl);
  return u ? `${u.replace(/\/$/, '')}/wp-json/wp/v2` : null;
}

/** 작업 진행 요약(목록 화면용) */
export function summarizePosts(posts) {
  const s = { total: 0, published: 0, scheduled: 0, review: 0, failed: 0, pending: 0, linkOk: 0, linkMissing: 0 };
  for (const p of posts) {
    s.total++;
    if (p.status === 'published') s.published++;
    else if (p.status === 'scheduled' || p.status === 'publishing') s.scheduled++;
    else if (p.status === 'review') s.review++;
    else if (p.status === 'failed') s.failed++;
    else if (p.status === 'queued' || p.status === 'generating') s.pending++;
    if (p.link_status === 'ok') s.linkOk++;
    if (p.link_status === 'missing') s.linkMissing++;
  }
  return s;
}
