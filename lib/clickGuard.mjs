/**
 * clickGuard.mjs – 부정클릭차단(2026-12-16)용 순수 함수 모음
 *
 * 흐름
 * 1) 광고주 랜딩 페이지의 추적 스크립트(/api/cg/t.js)가 URL에 광고 파라미터가 있을 때만
 *    /api/cg/c 로 1건을 보냅니다(광고 아닌 방문은 서버에 아무것도 보내지 않음 → 비용 최소).
 * 2) 서버는 5분마다 광고주별로 최근 기간의 클릭을 IP·기기별로 묶어 의심 IP를 고르고(findSuspiciousIps),
 *    네이버 검색광고(/tool/ip-exclusions)와 구글 광고(캠페인 제외 기준 ipBlock)에 등록합니다.
 * 3) 차단은 block_days가 지나면 자동 해제하고, 클릭 기록은 retention_days가 지나면 지웁니다.
 * Meta는 IP 차단을 지원하지 않아 대상이 아닙니다.
 */

/** 네이버 검색광고가 랜딩 URL에 붙이는 파라미터 */
export const NAVER_AD_PARAMS = ['n_media', 'n_query', 'n_rank', 'n_ad_group', 'n_ad', 'n_keyword_id', 'n_keyword', 'n_campaign_type', 'n_ad_group_type', 'NaPm'];
/** 구글 광고 자동 태그 파라미터 */
export const GOOGLE_AD_PARAMS = ['gclid', 'gbraid', 'wbraid', 'gad_source'];

/** 광고주 한 곳이 동시에 유지하는 차단 IP 수. 네이버 계정 제한(600개)·구글 캠페인 제한(500개)보다 작게 둡니다. */
export const MAX_ACTIVE_BLOCKS = 450;
/** 한 번의 판정에서 새로 차단 등록할 최대 IP 수(외부 API 호출량 제한) */
export const MAX_NEW_BLOCKS_PER_RUN = 30;
export const CLICK_GUARD_RUN_MINUTES = 5;

export const DEFAULT_CLICK_GUARD_SETTINGS = Object.freeze({
  enabled: true,
  autoBlock: true,
  blockNaver: true,
  blockGoogle: true,
  thresholdClicks: 3,
  windowHours: 24,
  blockDays: 30,
  retentionDays: 60,
  whitelistIps: [],
});

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 화면에서 받은 설정값을 허용 범위로 맞춥니다. */
export function normalizeClickGuardSettings(input = {}, base = DEFAULT_CLICK_GUARD_SETTINGS) {
  const src = input && typeof input === 'object' ? input : {};
  const bool = (key) => (src[key] === undefined ? base[key] : Boolean(src[key]));
  const whitelist = src.whitelistIps === undefined ? base.whitelistIps : parseIpList(src.whitelistIps);
  return {
    enabled: bool('enabled'),
    autoBlock: bool('autoBlock'),
    blockNaver: bool('blockNaver'),
    blockGoogle: bool('blockGoogle'),
    thresholdClicks: clampInt(src.thresholdClicks ?? base.thresholdClicks, 2, 50, base.thresholdClicks),
    windowHours: clampInt(src.windowHours ?? base.windowHours, 1, 24 * 7, base.windowHours),
    blockDays: clampInt(src.blockDays ?? base.blockDays, 1, 180, base.blockDays),
    retentionDays: clampInt(src.retentionDays ?? base.retentionDays, 30, 90, base.retentionDays),
    whitelistIps: whitelist.slice(0, 100),
  };
}

/** DB 행 → 화면용 설정 */
export function siteSettingsFromRow(row) {
  if (!row) return { ...DEFAULT_CLICK_GUARD_SETTINGS };
  return normalizeClickGuardSettings({
    enabled: row.enabled, autoBlock: row.auto_block, blockNaver: row.block_naver, blockGoogle: row.block_google,
    thresholdClicks: row.threshold_clicks, windowHours: row.window_hours, blockDays: row.block_days,
    retentionDays: row.retention_days, whitelistIps: row.whitelist_ips || [],
  });
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

/** IP 문자열을 정리합니다(::ffff: 접두어 제거, 소문자). 형식이 틀리면 null. */
export function normalizeIp(value) {
  let ip = String(value ?? '').trim().toLowerCase();
  if (!ip) return null;
  if (ip.startsWith('::ffff:') && IPV4.test(ip.slice(7))) ip = ip.slice(7);
  if (IPV4.test(ip)) return ip;
  if (ip.includes(':') && IPV6.test(ip) && ip.length <= 39 && (ip.match(/::/g) || []).length <= 1) return ip;
  return null;
}

/** 사설·루프백 IP(차단해도 의미 없음) */
export function isPrivateOrLocalIp(ip) {
  if (!ip) return true;
  if (ip.includes(':')) return ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80');
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/** 줄바꿈·쉼표로 구분된 IP 목록을 정리합니다(틀린 값은 뺌, 중복 제거). */
export function parseIpList(value) {
  const parts = Array.isArray(value) ? value : String(value ?? '').split(/[\s,]+/);
  const out = [];
  for (const p of parts) {
    const ip = normalizeIp(p);
    if (ip && !out.includes(ip)) out.push(ip);
  }
  return out;
}

/**
 * 요청을 보낸 사람의 IP. Railway 프록시가 붙이는 X-Real-IP를 먼저 보고, 없으면 X-Forwarded-For의 첫 값.
 * @param {{ headers: Record<string, any>, socket?: { remoteAddress?: string } }} req
 */
export function clientIpFromRequest(req) {
  const real = normalizeIp(req.headers?.['x-real-ip']);
  if (real) return real;
  const fwd = req.headers?.['x-forwarded-for'];
  if (fwd) {
    const first = normalizeIp(String(fwd).split(',')[0]);
    if (first) return first;
  }
  return normalizeIp(req.socket?.remoteAddress);
}

/**
 * 랜딩 URL의 쿼리에서 광고 클릭인지 판단합니다. 광고 파라미터가 없으면 null.
 * @param {URLSearchParams | Record<string,string>} params
 */
export function detectAdClick(params) {
  const get = (k) => {
    if (!params) return null;
    if (typeof params.get === 'function') return params.get(k);
    return params[k] ?? null;
  };
  const has = (keys) => keys.some(k => { const v = get(k); return v !== null && v !== undefined && String(v) !== ''; });
  const text = (k) => { const v = get(k); return v ? String(v).slice(0, 100) : null; };
  if (has(NAVER_AD_PARAMS)) return { media: 'naver', keyword: text('n_query') || text('n_keyword') };
  if (has(GOOGLE_AD_PARAMS)) return { media: 'google', keyword: text('utm_term') };
  const source = String(get('utm_source') || '').toLowerCase();
  const medium = String(get('utm_medium') || '').toLowerCase();
  if (/(cpc|ppc|paid|sa|search_ad)/.test(medium)) {
    if (source.includes('naver')) return { media: 'naver', keyword: text('utm_term') };
    if (source.includes('google')) return { media: 'google', keyword: text('utm_term') };
  }
  return null;
}

const MOBILE_UA = /Mobi|Android|iPhone|iPad|iPod/i;

/**
 * 추적 스크립트가 보낸 내용을 정리합니다. 광고 클릭이 아니면 null(저장하지 않음).
 * @param {any} body { k: siteKey, u: 페이지 URL, d: 기기 ID }
 */
export function parseCollectPayload(body, userAgent) {
  if (!body || typeof body !== 'object') return null;
  const siteKey = String(body.k || '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(siteKey)) return null;
  let url;
  try { url = new URL(String(body.u || '')); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const ad = detectAdClick(url.searchParams);
  if (!ad) return null;
  const deviceId = /^[A-Za-z0-9_-]{8,64}$/.test(String(body.d || '')) ? String(body.d) : null;
  const ua = String(userAgent || '').slice(0, 300);
  return {
    siteKey,
    deviceId,
    media: ad.media,
    keyword: ad.keyword,
    isMobile: MOBILE_UA.test(ua),
    userAgent: ua || null,
    // 개인정보를 줄이려고 경로까지만 저장합니다(쿼리 문자열 제외).
    pageUrl: `${url.origin}${url.pathname}`.slice(0, 300),
  };
}

/** 이 user-agent가 봇·크롤러인지(검색엔진 봇은 광고 클릭이 아니라 수집하지 않음) */
export function isBotUserAgent(ua) {
  return /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|yeti/i.test(String(ua || ''));
}

/**
 * 의심 IP를 고릅니다.
 * - 같은 IP가 기간 안에 thresholdClicks번 이상 광고를 클릭
 * - 또는 같은 기기(device_id)가 thresholdClicks번 이상 클릭하면 그 기기가 쓴 IP 전부
 * 예외 목록·사설 IP·이미 차단 중인 IP는 뺍니다. 클릭이 많은 순서.
 * @param {{ ipRows: {ip:string, clicks:number, devices?:number, last_at?:string}[], deviceRows?: {device_id:string, clicks:number, ips:string[]}[], settings: any, activeIps?: Iterable<string> }} input
 * @returns {{ ip:string, clicks:number, reason:string }[]}
 */
export function findSuspiciousIps({ ipRows = [], deviceRows = [], settings, activeIps = [] }) {
  const s = normalizeClickGuardSettings(settings || {});
  const skip = new Set([...s.whitelistIps, ...[...activeIps].map(normalizeIp).filter(Boolean)]);
  const found = new Map();
  const add = (rawIp, clicks, reason) => {
    const ip = normalizeIp(rawIp);
    if (!ip || skip.has(ip) || isPrivateOrLocalIp(ip)) return;
    const prev = found.get(ip);
    if (!prev || prev.clicks < clicks) found.set(ip, { ip, clicks, reason });
  };
  for (const r of ipRows) {
    const clicks = Number(r.clicks) || 0;
    if (clicks >= s.thresholdClicks) add(r.ip, clicks, `${s.windowHours}시간 동안 광고 ${clicks}회 클릭`);
  }
  for (const d of deviceRows) {
    const clicks = Number(d.clicks) || 0;
    if (clicks < s.thresholdClicks) continue;
    for (const ip of d.ips || []) add(ip, clicks, `같은 기기에서 ${s.windowHours}시간 동안 광고 ${clicks}회 클릭`);
  }
  return [...found.values()].sort((a, b) => b.clicks - a.clicks);
}

/**
 * 새로 차단할 수 있는 수. 유지 중인 차단이 한도에 가까우면 줄입니다.
 */
export function blockCapacity(activeCount) {
  return Math.max(0, Math.min(MAX_NEW_BLOCKS_PER_RUN, MAX_ACTIVE_BLOCKS - (Number(activeCount) || 0)));
}

/** 네이버 IP 제외 목록 응답에서 IP → ipFilterId */
export function naverExclusionMap(list) {
  const map = new Map();
  for (const row of Array.isArray(list) ? list : []) {
    const ip = normalizeIp(row?.filterIp);
    if (ip && row?.ipFilterId !== undefined && row?.ipFilterId !== null) map.set(ip, String(row.ipFilterId));
  }
  return map;
}

/** 구글 광고 IP 제외를 넣을 수 있는 캠페인 유형(검색·디스플레이·실적 최대화·동영상·쇼핑) */
export const GOOGLE_IP_BLOCK_CHANNELS = new Set(['SEARCH', 'DISPLAY', 'PERFORMANCE_MAX', 'VIDEO', 'SHOPPING', 'DEMAND_GEN']);

/** 캠페인별 IP 차단 결과로 상태를 정합니다. */
export function googleBlockStatus(okCount, failCount) {
  if (okCount > 0 && failCount === 0) return 'blocked';
  if (okCount > 0) return 'partial';
  if (failCount > 0) return 'failed';
  return 'skipped';
}

/** 사이트 키(추적 스크립트용 공개 값). 추측할 수 없게 무작위 24바이트. */
export function makeSiteKey(randomBytes) {
  return Buffer.from(randomBytes(18)).toString('base64url');
}

/**
 * 광고주 랜딩 페이지에 넣는 추적 스크립트. 광고 파라미터가 있을 때만 한 번 전송합니다.
 * 같은 주소를 새로고침한 것은 다시 보내지 않습니다(광고 클릭마다 gclid·NaPm 값이 달라 주소가 바뀝니다).
 */
export const CLICK_GUARD_TRACKER_JS = `(function(){try{
var s=document.currentScript;if(!s)return;var src=new URL(s.src);var k=src.searchParams.get('k');if(!k)return;
var q=location.search;if(!/[?&](n_media|n_query|n_ad|n_keyword|n_rank|NaPm|gclid|gbraid|wbraid|gad_source|utm_medium)=/.test(q))return;
var st=window.localStorage;var d=null;try{d=st.getItem('_hxcg_d');if(!d){d=(Date.now().toString(36)+Math.random().toString(36).slice(2,12));st.setItem('_hxcg_d',d);}}catch(e){}
try{var last=sessionStorage.getItem('_hxcg_l');if(last===location.href)return;sessionStorage.setItem('_hxcg_l',location.href);}catch(e){}
var body=JSON.stringify({k:k,u:location.href,d:d});var url=src.origin+'/api/cg/c';
if(navigator.sendBeacon){navigator.sendBeacon(url,new Blob([body],{type:'text/plain'}));}
else{fetch(url,{method:'POST',body:body,mode:'no-cors',keepalive:true,headers:{'Content-Type':'text/plain'}});}
}catch(e){}})();`;

/** 화면에 보여줄 설치 코드 */
export function trackerSnippet(origin, siteKey) {
  return `<script async src="${String(origin).replace(/\/+$/, '')}/api/cg/t.js?k=${siteKey}"></script>`;
}

/** 구독 상품의 기능 key */
export const CLICK_GUARD_FEATURE_KEY = 'clickguard';

/** 부정클릭차단만 든 추가 상품인지. 이런 상품은 광고주의 기존 구독을 바꾸지 않고 기능만 켭니다. */
export function isClickGuardOnlyPlan(entitlements) {
  const list = (Array.isArray(entitlements) ? entitlements : []).filter(e => e && e.enabled !== false);
  return list.length > 0 && list.every(e => e.featureKey === CLICK_GUARD_FEATURE_KEY);
}

/** 광고주 구독 행으로 부정클릭차단을 쓸 수 있는지 */
export function clickGuardAllowedFor(subscriptionRow) {
  if (!subscriptionRow) return false;
  if (subscriptionRow.status === 'cancelled' || subscriptionRow.status === 'paused') return false;
  return Boolean(subscriptionRow.entitlements && subscriptionRow.entitlements.clickGuardEnabled === true);
}

export const CLICK_GUARD_PLAN_REQUIRED = '부정클릭차단은 구독 상품 \'부정클릭차단\'(월 10,000원)을 신청하면 쓸 수 있어요.';
