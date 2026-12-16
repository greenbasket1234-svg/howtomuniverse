// AI·자동화 > AI 추천 > 네이버 순위 입찰: 참고용 실시간 순위
// 네이버 검색광고 API에는 "지금 몇 위인지" 알려 주는 기능이 없어서, 하루 몇 번 네이버 파워링크
// 광고 목록 화면(광고 더보기)을 읽어 우리 사이트가 몇 번째에 보이는지 확인합니다.
// - 공식 API가 아니라 화면을 읽는 방식이라 네이버가 막거나 화면 구조가 바뀌면 실패할 수 있어요.
// - 결과는 우리 서버 위치·시간에서 본 한 번의 모습이라 지역·기기·사람마다 다를 수 있어요.
// - 그래서 화면에 "참고"로만 보여 주고, 입찰가 계산이나 변경에는 절대 쓰지 않습니다.

export const LIVE_RANK_HOURS_KST = [10, 14, 18]; // 하루 3번
export const LIVE_RANK_MINUTE = 20;               // 다른 예약 작업(:05·:10·:35·:40)과 겹치지 않게
export const LIVE_RANK_MAX_PER_RUN = 300;         // 한 번에 확인하는 최대 키워드 수(전체)
export const LIVE_RANK_MANUAL_MAX = 30;           // "지금 확인" 한 번에 확인하는 최대 키워드 수(광고주별)
export const LIVE_RANK_MANUAL_COOLDOWN_MIN = 30;  // "지금 확인"은 광고주마다 30분에 한 번
export const LIVE_RANK_KEEP_DAYS = 30;            // 기록 보관 기간
export const LIVE_RANK_DELAY_MS = [4000, 7000];   // 요청 사이 쉬는 시간(무작위)

export const LIVE_RANK_STATUS_LABEL = {
  found: '노출',
  not_shown: '노출 안 됨',
  no_ads: '광고 목록을 읽지 못함',
  no_site: '사이트 주소 없음',
  blocked: '네이버가 막음',
  error: '확인 실패',
};

/** 파워링크 광고 목록 주소. PC는 광고 더보기, 모바일은 모바일 광고 더보기 화면을 씁니다. */
export function liveRankUrl(keyword, device) {
  const q = encodeURIComponent(String(keyword || '').trim());
  return String(device).toUpperCase() === 'MOBILE'
    ? `https://m.ad.search.naver.com/search.naver?where=m_expd&query=${q}`
    : `https://ad.search.naver.com/search.naver?where=ad&query=${q}`;
}

const NAVER_HOST_RE = /(^|\.)(naver\.com|naver\.me|pstatic\.net|naver\.net)$/;

/**
 * 사이트 주소를 비교용 키로 바꿉니다.
 * - "https://www.Example.co.kr/abc" → "example.co.kr"
 * - 네이버 안 주소(스마트스토어·블로그 등)는 첫 경로까지: "smartstore.naver.com/shop"
 */
export function siteKey(value) {
  let s = String(value ?? '').trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^www\./, '');
  const [hostPart, ...rest] = s.split('/');
  const host = hostPart.split('?')[0].split('#')[0].split(':')[0].replace(/\.$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null;
  if (NAVER_HOST_RE.test(host)) {
    const seg = (rest[0] || '').split('?')[0].split('#')[0];
    return seg ? `${host}/${seg}` : host;
  }
  return host;
}

const decode = (s) => String(s)
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');

const DOMAIN_TOKEN_RE = /(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s<>"']*)?/i;

/** 표시 URL 글자에서 사이트 키를 뽑습니다(없으면 null). */
function keyFromText(text) {
  const m = decode(text).trim().match(DOMAIN_TOKEN_RE);
  return m ? siteKey(m[0]) : null;
}

/** 네이버 로봇 확인·차단 화면인지 */
export function looksBlocked(html) {
  const s = String(html || '');
  return /captcha|자동입력\s*방지|비정상적인\s*(접근|요청)|일시적으로\s*(제한|차단)/i.test(s);
}

/**
 * 광고 목록 화면에서 광고 순서대로 사이트 키를 뽑습니다.
 * class에 "url"이 들어간 요소(표시 URL)의 글자를 위에서부터 읽고, 같은 광고의 제목·URL처럼
 * 바로 이어서 같은 사이트가 나오면 하나로 칩니다.
 */
export function parseNaverAdList(html) {
  const s = String(html || '');
  const keys = [];
  const re = /<(a|span|cite|em|p|div|strong)\b[^>]*\bclass="([^"]*)"[^>]*>([\s\S]{0,400}?)<\/\1>/gi;
  let m;
  while ((m = re.exec(s))) {
    const cls = m[2].toLowerCase();
    if (!cls.includes('url')) continue; // 표시 URL 요소(class="url", "lnk_url", "txt_url" 등)만
    const text = m[3].replace(/<[^>]+>/g, ' ');
    const key = keyFromText(text);
    if (!key) continue;
    if (NAVER_HOST_RE.test(key) && !key.includes('/')) continue; // 네이버 자체 링크
    if (keys[keys.length - 1] === key) continue;
    keys.push(key);
  }
  // 같은 광고가 목록 뒤쪽(확장 소재 등)에서 다시 나와도 순위는 처음 나온 자리로 셉니다.
  const ads = [];
  const seen = new Set();
  for (const k of keys) {
    if (seen.has(k)) continue;
    seen.add(k);
    ads.push({ position: ads.length + 1, site: k });
  }
  return ads;
}

/** 목록에서 우리 사이트 순위(1부터). 못 찾으면 null */
export function findSiteRank(ads, mySiteKey) {
  const mine = siteKey(mySiteKey);
  if (!mine) return null;
  for (const ad of ads || []) {
    const site = ad.site;
    if (site === mine) return ad.position;
    // "shop.example.co.kr"처럼 하위 주소로 보이는 경우도 같은 사이트로 봅니다(네이버 안 주소 제외).
    if (!mine.includes('/') && !site.includes('/') && (site.endsWith(`.${mine}`) || mine.endsWith(`.${site}`))) return ad.position;
  }
  return null;
}

/** 화면 한 번 읽은 결과를 저장할 값으로 정리 */
export function summarizeLiveRank({ httpStatus, html, mySite }) {
  if (!siteKey(mySite)) return { status: 'no_site', rank: null, adCount: null, note: '광고 사이트 주소를 찾지 못했어요.' };
  if (httpStatus === 403 || httpStatus === 429) return { status: 'blocked', rank: null, adCount: null, note: `네이버가 요청을 막았어요(HTTP ${httpStatus}).` };
  if (looksBlocked(html)) return { status: 'blocked', rank: null, adCount: null, note: '네이버가 로봇 확인 화면을 보여 줬어요.' };
  if (httpStatus !== 200) return { status: 'error', rank: null, adCount: null, note: `네이버 응답 오류(HTTP ${httpStatus}).` };
  const ads = parseNaverAdList(html);
  if (!ads.length) return { status: 'no_ads', rank: null, adCount: 0, note: '광고 목록이 없거나 화면 구조가 바뀌어 읽지 못했어요.' };
  const rank = findSiteRank(ads, mySite);
  return rank == null
    ? { status: 'not_shown', rank: null, adCount: ads.length, note: `광고 ${ads.length}개 중에 보이지 않았어요.` }
    : { status: 'found', rank, adCount: ads.length, note: null };
}

/** 한국 시간 기준 예약 시각인지(같은 시각 두 번 실행 막는 키 포함) */
export function liveRankScheduleKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: 'numeric', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type) => parts.find(p => p.type === type)?.value;
  const hour = Number(get('hour')) % 24; const minute = Number(get('minute'));
  if (minute !== LIVE_RANK_MINUTE || !LIVE_RANK_HOURS_KST.includes(hour)) return null;
  return `${get('year')}-${get('month')}-${get('day')}-${hour}`;
}

export const randomDelayMs = () => LIVE_RANK_DELAY_MS[0] + Math.floor(Math.random() * (LIVE_RANK_DELAY_MS[1] - LIVE_RANK_DELAY_MS[0]));

/** 목표 키워드별 최근 확인 2개(이번·지난번) */
export const NAVER_LIVE_RANK_LATEST_SQL = `
  SELECT keyword_id, device, rank, ad_count, status, note, site_key, trigger, checked_at
    FROM (
      SELECT c.*, row_number() OVER (PARTITION BY keyword_id, device ORDER BY checked_at DESC) AS rn
        FROM naver_live_rank_checks c
       WHERE tenant_id = $1 AND advertiser_id = $2 AND checked_at >= now() - interval '7 days'
    ) x
   WHERE rn <= 2
   ORDER BY keyword_id, device, checked_at DESC`;
