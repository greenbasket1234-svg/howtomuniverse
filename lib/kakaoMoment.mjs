// 카카오모먼트(카카오 광고) 성과 수집에 쓰는 순수 함수들.
//
// 연결 방식
//  - 하우투엠 카카오계정으로 '비즈니스 인증'을 한 번 해서 비즈니스 토큰 1개를 받습니다(회사 공용).
//    토큰에는 갱신 토큰이 없고, 오래 쓰지 않으면 카카오가 만료시킵니다. 매일 자동 수집으로 계속 쓰면 유지됩니다.
//  - 그 카카오계정이 멤버인 광고계정만 조회할 수 있습니다. 광고주마다 광고계정 ID만 고르면 됩니다.
//  - 앱 설정(카카오디벨로퍼스)은 서버 환경변수로만 보관합니다:
//      KAKAO_REST_API_KEY, KAKAO_CLIENT_SECRET(클라이언트 시크릿을 끈 경우 생략), KAKAO_MOMENT_REDIRECT_URI(선택)
//
// 공식 문서: developers.kakao.com/docs/latest/ko/kakaomoment/report , /business-auth/rest-api
import crypto from 'node:crypto';

export const KAKAO_MOMENT_API_BASE = 'https://apis.moment.kakao.com';
export const KAKAO_AUTH_BASE = 'https://kauth.kakao.com';
export const KAKAO_API_BASE = 'https://kapi.kakao.com';
export const KAKAO_MOMENT_CHANNEL = 'kakao';
/** 성과 조회와 캠페인·광고그룹 켜기·끄기에 씁니다(카카오모먼트 관리 권한). */
export const KAKAO_MOMENT_DEFAULT_SCOPE = 'moment_management';
export const KAKAO_MOMENT_CALLBACK_PATH = '/api/integrations/kakao-moment/callback';
/** 광고계정 보고서는 한 번에 최대 31일까지만 조회됩니다. */
export const KAKAO_REPORT_MAX_DAYS = 31;
/** 광고그룹 보고서(소재 단위)는 한 번에 광고그룹 40개까지 */
export const KAKAO_ADGROUP_REPORT_BATCH = 40;
/** 보고서 호출 간격(ms). 광고계정·캠페인·소재 보고서는 5초에 1번, 광고그룹 보고서는 1초에 1번입니다. */
export const KAKAO_REPORT_INTERVAL_MS = { account: 5_200, adGroup: 1_100, list: 1_100 };
/** 소재 세부는 다른 매체처럼 최근 90일까지만 받습니다. */
export const KAKAO_DETAIL_MAX_DAYS = 90;
/** 한 번에 조회할 광고그룹 최대 수(성과가 있었던 캠페인의 그룹만 봅니다). */
export const KAKAO_MAX_ADGROUPS = 200;
export const KAKAO_METRICS_GROUPS = ['BASIC', 'PIXEL_SDK_CONVERSION'];
export const KAKAO_STATE_TTL_MS = 10 * 60 * 1000;

const num = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** 'YYYY-MM-DD' → 'yyyyMMdd' */
export function toKakaoDate(iso) {
  const s = String(iso ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`날짜 형식이 올바르지 않습니다: ${s}`);
  return s.replaceAll('-', '');
}

/** 응답 날짜('yyyy-MM-dd' 또는 'yyyyMMdd')를 'YYYY-MM-DD'로 */
export function fromKakaoDate(v) {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return null;
}

function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 한국 날짜(YYYY-MM-DD) */
export function kstDate(now = new Date(), offsetDays = 0) {
  const d = new Date(now.getTime() + 9 * 3600_000);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

/** since~until을 최대 maxDays일씩 나눕니다(양 끝 포함). */
export function splitDateRange(since, until, maxDays = KAKAO_REPORT_MAX_DAYS) {
  const out = [];
  if (!since || !until || since > until) return out;
  let start = since;
  while (start <= until) {
    const end = addDaysIso(start, maxDays - 1);
    out.push({ since: start, until: end < until ? end : until });
    start = addDaysIso(end, 1);
  }
  return out;
}

/**
 * 수집 기간을 정합니다. 카카오 보고서는 오늘 데이터를 기간 조회에 넣어주지 않아서
 * (datePreset=TODAY로만 줌) 어제까지는 기간으로, 오늘은 따로 받습니다.
 *  days=0 → 어제 하루만, days=1 → 오늘만, 그 외 → 오늘 포함 최근 N일
 */
export function kakaoSyncPlan(days, now = new Date()) {
  const today = kstDate(now);
  const yesterday = kstDate(now, -1);
  const yesterdayOnly = Number(days) === 0;
  const n = yesterdayOnly ? 1 : Math.max(1, Math.floor(Number(days) || 90));
  const since = yesterdayOnly ? yesterday : kstDate(now, -(n - 1));
  const rangeUntil = yesterdayOnly ? yesterday : (n === 1 ? null : yesterday);
  const includeToday = !yesterdayOnly;
  const detailSince = yesterdayOnly ? yesterday : kstDate(now, -(Math.min(n, KAKAO_DETAIL_MAX_DAYS) - 1));
  return {
    today, since, until: includeToday ? today : yesterday,
    range: rangeUntil && since <= rangeUntil ? { since, until: rangeUntil } : null,
    detailRange: rangeUntil && detailSince <= rangeUntil ? { since: detailSince, until: rangeUntil } : null,
    includeToday,
  };
}

/**
 * 보고서 지표를 유니버스 공통 필드로 바꿉니다. 전환은 카카오 기본 보고서와 같은 7일 기준을 씁니다
 * (1일·7일을 더하면 중복이라 하나만 씁니다).
 *  - 구매·구매금액 → purchases / revenue
 *  - 잠재 고객 + 서비스 신청 → DB(dbCount)
 *  - 가입 완료 → completeRegistration, 장바구니추가 → addToCart
 */
export function mapKakaoMetrics(metrics) {
  const m = metrics && typeof metrics === 'object' ? metrics : {};
  return {
    impressions: Math.round(num(m.imp)),
    clicks: Math.round(num(m.click)),
    spend: num(m.cost),
    purchases: Math.round(num(m.conv_purchase_7d)),
    revenue: num(m.conv_purchase_p_7d),
    dbCount: Math.round(num(m.conv_participation_7d) + num(m.conv_signup_7d)),
    completeRegistration: Math.round(num(m.conv_cmpt_reg_7d)),
    addToCart: Math.round(num(m.conv_add_to_cart_7d)),
  };
}

const ID_KEYS = {
  account: ['ad_account_id', 'adAccountId'],
  campaign: ['campaign_id', 'campaignId'],
  adGroup: ['ad_group_id', 'adGroupId'],
  creative: ['creative_id', 'creativeId'],
};

/**
 * 보고서 응답 { data: [{ start, end, dimensions, metrics }] }를 날짜별 행으로 바꿉니다.
 * level이 account면 id 없이도 받습니다. 데이터가 없을 때 오는 빈 행({dimensions:{}, metrics:{}})은 건너뜁니다.
 */
export function parseKakaoReportRows(body, level, fallbackDate = null) {
  const list = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
  const keys = ID_KEYS[level] || [];
  const out = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const metrics = row.metrics && typeof row.metrics === 'object' ? row.metrics : {};
    if (!Object.keys(metrics).length) continue;
    const dims = row.dimensions && typeof row.dimensions === 'object' ? row.dimensions : {};
    const date = fromKakaoDate(row.start) || fromKakaoDate(row.date) || fallbackDate;
    if (!date) continue;
    let id = null;
    for (const k of keys) if (dims[k] !== undefined && dims[k] !== null && dims[k] !== '') { id = String(dims[k]); break; }
    if (!id && level !== 'account') continue;
    out.push({ date, id, ...mapKakaoMetrics(metrics) });
  }
  return out;
}

/** 같은 날짜·같은 ID 행을 합칩니다(차원별로 쪼개져 올 때 대비). */
export function mergeRows(rows) {
  const map = new Map();
  const sumKeys = ['impressions', 'clicks', 'spend', 'purchases', 'revenue', 'dbCount', 'completeRegistration', 'addToCart'];
  for (const r of rows) {
    const key = `${r.date}|${r.id ?? ''}`;
    const cur = map.get(key);
    if (!cur) { map.set(key, { ...r }); continue; }
    for (const k of sumKeys) cur[k] = num(cur[k]) + num(r[k]);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
}

/** 목록 응답에서 항목 배열을 꺼냅니다({content:[...]}, {data:[...]}, [...]) */
export function listContent(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.content)) return body.content;
  if (Array.isArray(body?.data)) return body.data;
  return [];
}

/** 캠페인·광고그룹·소재 상태(config)를 유니버스 상태 값으로 */
export function kakaoEntityStatus(item) {
  // 다른 매체와 같은 값(on/off/unknown)으로 맞춥니다. 사용자가 켠 상태(config)를 기준으로 하고,
  // 심사·예산 소진 등으로 카카오가 멈춘 경우(systemConfig)는 켜짐으로 둡니다.
  const config = String(item?.config ?? item?.userConfig ?? '').toUpperCase();
  if (config === 'DEL' || config === 'OFF') return 'off';
  if (config === 'ON') return 'on';
  return 'unknown';
}

export function normalizeKakaoAdAccount(item) {
  if (!item || item.id === undefined || item.id === null) return null;
  const id = String(item.id);
  if (!/^\d{1,20}$/.test(id)) return null;
  return { id, account_id: id, name: String(item.name || `카카오 광고계정 ${id}`), memberType: item.memberType || null, config: item.config || null };
}

/** 광고계정 ID 입력을 숫자만 남겨 확인합니다. */
export function normalizeKakaoAdAccountId(v) {
  const s = String(v ?? '').trim();
  return /^\d{1,20}$/.test(s) ? s : null;
}

export function chunkList(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** 인가 요청 주소. resource_ids=moment:* 로 그 카카오계정의 모든 광고계정을 대상으로 합니다. */
export function buildKakaoAuthorizeUrl({ clientId, redirectUri, scope = KAKAO_MOMENT_DEFAULT_SCOPE, state }) {
  const qs = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope, state });
  qs.append('resource_ids', 'moment:*');
  return `${KAKAO_AUTH_BASE}/oauth/business/authorize?${qs.toString()}`;
}

export function kakaoTokenRequestBody({ clientId, clientSecret, redirectUri, code }) {
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, redirect_uri: redirectUri, code });
  if (clientSecret) body.set('client_secret', clientSecret);
  return body.toString();
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/** 콜백에서 위조를 막는 서명된 state 값(10분 유효). */
export function signKakaoState(payload, secret, now = Date.now()) {
  if (!secret) throw new Error('state 서명 키가 없습니다.');
  const body = b64url(JSON.stringify({ ...payload, exp: now + KAKAO_STATE_TTL_MS, n: crypto.randomBytes(8).toString('hex') }));
  const sig = b64url(crypto.createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyKakaoState(state, secret, now = Date.now()) {
  if (!secret || typeof state !== 'string' || !state.includes('.')) return null;
  const [body, sig] = state.split('.');
  const expected = b64url(crypto.createHmac('sha256', secret).update(body).digest());
  const a = Buffer.from(sig || ''); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number' || payload.exp < now) return null;
    return payload;
  } catch { return null; }
}

/** tokeninfo 응답에서 카카오모먼트로 접근 가능한 광고계정 ID 목록('*'이면 전체) */
export function momentAccountsFromTokenInfo(info) {
  const list = Array.isArray(info?.biz_agreements) ? info.biz_agreements : [];
  const moment = list.find(a => String(a?.group || '').toLowerCase() === 'moment');
  if (!moment) return { scopes: [], adAccountIds: [] };
  return { scopes: Array.isArray(moment.scope) ? moment.scope : [], adAccountIds: Array.isArray(moment.ad_account_ids) ? moment.ad_account_ids.map(String) : [] };
}

/** 카카오 오류 응답을 사람이 읽을 문장으로 */
export function kakaoErrorMessage(status, body) {
  const code = body?.code ?? body?.error_code ?? body?.error;
  // 카카오모먼트 오류는 자세한 이유가 extras.detailMsg에 옵니다(예: "캠페인이 존재하지 않습니다.").
  const detail = body?.extras?.detailMsg ?? '';
  const msg = detail || (body?.msg ?? body?.message ?? body?.error_description ?? '');
  if (status === 401 || code === -401) return `카카오 비즈니스 토큰이 없거나 만료됐습니다. 광고계정 연동 화면에서 카카오 비즈니스 로그인을 다시 해 주세요.${msg ? ` (${msg})` : ''}`;
  if (status === 403) return `카카오가 접근을 거부했습니다. 앱의 카카오모먼트 권한 승인 여부와, 로그인한 카카오계정이 이 광고계정의 멤버인지 확인해 주세요.${msg ? ` (${msg})` : ''}`;
  if (status === 429) return '카카오 API 호출 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.';
  return `카카오 API 오류(HTTP ${status}${code !== undefined ? `, ${code}` : ''})${msg ? `: ${msg}` : ''}`;
}

/** 일별 계정 행에서 성과가 있었던 캠페인 ID만(소재 세부를 받을 대상) */
export function activeCampaignIds(campaignRows, since) {
  const set = new Set();
  for (const r of campaignRows || []) {
    if (since && r.date < since) continue;
    if (num(r.impressions) > 0 || num(r.spend) > 0 || num(r.clicks) > 0) set.add(String(r.id));
  }
  return [...set];
}

/** 카카오모먼트 쓰기 API(켜기·끄기·예산)는 사용자·광고계정마다 5초에 1번입니다. */
export const KAKAO_WRITE_INTERVAL_MS = 5_200;

/** 캠페인 관리 목록에 보일 상태: 사용자가 끈 것은 off, 켰지만 카카오가 멈춘 것(심사·관리자 정지)은 review */
export function kakaoCampaignListStatus(item) {
  const status = kakaoEntityStatus(item);
  if (status !== 'on') return status === 'off' ? 'off' : 'review';
  const system = String(item?.systemConfig ?? 'ON').toUpperCase();
  return system && system !== 'ON' ? 'review' : 'on';
}

/** 켜기·끄기 요청 (PUT /openapi/v4/campaigns/onOff, /openapi/v4/adGroups/onOff) */
export function kakaoOnOffRequest(targetType, targetId, targetStatus) {
  const path = targetType === 'adset' ? '/openapi/v4/adGroups/onOff' : targetType === 'campaign' ? '/openapi/v4/campaigns/onOff' : null;
  if (!path) throw Object.assign(new Error('카카오모먼트는 캠페인·광고그룹 단위 켜기·끄기만 지원합니다.'), { status: 400 });
  const id = String(targetId ?? '').trim();
  if (!/^\d{1,20}$/.test(id)) throw Object.assign(new Error(`카카오모먼트 ${targetType === 'adset' ? '광고그룹' : '캠페인'} 번호가 올바르지 않습니다: ${id}`), { status: 400 });
  if (targetStatus !== 'on' && targetStatus !== 'off') throw Object.assign(new Error('상태는 on 또는 off여야 합니다.'), { status: 400 });
  // 번호가 커도 자릿수를 잃지 않도록 JSON을 직접 만듭니다(숫자 그대로, 따옴표 없이).
  return { path, bodyText: `{"id":${id},"config":"${targetStatus === 'on' ? 'ON' : 'OFF'}"}` };
}

// ── 메시지광고 (카카오모먼트 "메시지" 메뉴) ─────────────────────────────
// 문서: developers.kakao.com/docs/latest/ko/kakaomoment/msg-ad-mgmt , /ad-account (채널 프로필 목록)
export const KAKAO_MESSAGE_ADS_PATH = '/openapi/message/v2/message-ads';
export const KAKAO_CHANNEL_PROFILES_PATH = '/openapi/v4/adAccounts/channel/profiles';
/** 메시지 목록 한 페이지 크기 */
export const KAKAO_MESSAGE_PAGE_SIZE = 100;
/** 매일 자동 수집 때도 최근 이만큼의 메시지를 다시 읽어 늦게 들어온 열람·클릭을 반영합니다. */
export const KAKAO_MESSAGE_MIN_DAYS = 14;
/** 임시저장·삭제된 메시지는 성과가 없어 저장하지 않습니다. */
const SKIP_MESSAGE_STATUS = new Set(['DRAFT', 'DEL']);

/** 채널 프로필 목록 응답 → [{ id, name }] */
export function normalizeKakaoChannelProfiles(body) {
  const list = Array.isArray(body) ? body : listContent(body);
  const out = [];
  const seen = new Set();
  for (const p of list) {
    const id = String(p?.id ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: String(p?.name || id) });
  }
  return out;
}

/** 'yyyy-MM-dd HH:mm' 또는 ISO → 'YYYY-MM-DD' */
function messageDate(v) {
  const s = String(v ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

/** 메시지광고 목록 한 건 → 저장할 행. 성과(metrics)는 메시지별 누적값입니다. */
export function normalizeKakaoMessageAd(item, profile = null) {
  if (!item || typeof item !== 'object') return null;
  const id = String(item.messageAdId ?? item.id ?? '').trim();
  if (!id) return null;
  const status = String(item.status || '').toUpperCase();
  if (SKIP_MESSAGE_STATUS.has(status)) return null;
  const m = item.metrics && typeof item.metrics === 'object' ? item.metrics : {};
  const sendAt = item.sendingReservation?.date ? String(item.sendingReservation.date) : null;
  return {
    messageAdId: id,
    name: String(item.name || `메시지 ${id}`),
    status: status || null,
    messageType: item.messageType || item.sendingReservation?.messageType || null,
    channelProfileId: profile?.id || null,
    channelName: profile?.name || null,
    sendAt,
    sendDate: messageDate(sendAt) || messageDate(item.createdDate),
    cost: num(m.cost),
    msgSend: Math.round(num(m.msg_send)),
    msgSendFail: Math.round(num(m.msg_send_fail)),
    msgOpen: Math.round(num(m.msg_open)),
    msgClick: Math.round(num(m.msg_click)),
  };
}

/** 같은 메시지가 여러 채널에서 나오면(카카오 필터 문제) 처음 것 하나만 남깁니다. */
export function dedupeMessageAds(rows) {
  const map = new Map();
  for (const r of rows || []) if (r && !map.has(r.messageAdId)) map.set(r.messageAdId, r);
  return [...map.values()];
}

/** 화면 합계: 열람률 = 열람 ÷ 발송, 클릭률 = 클릭 ÷ 열람(카카오 대시보드와 같은 기준) */
export function summarizeMessageAds(rows) {
  const t = { count: 0, cost: 0, msgSend: 0, msgOpen: 0, msgClick: 0 };
  for (const r of rows || []) { t.count++; t.cost += num(r.cost); t.msgSend += num(r.msgSend); t.msgOpen += num(r.msgOpen); t.msgClick += num(r.msgClick); }
  return { ...t, openRate: t.msgSend ? t.msgOpen / t.msgSend * 100 : 0, clickRate: t.msgOpen ? t.msgClick / t.msgOpen * 100 : 0 };
}

/** 카카오 보고서에서 캠페인 목록에 없는 번호(메시지광고) 행의 이름은 이것으로 시작합니다. */
export const KAKAO_MESSAGE_ROW_PREFIX = '카카오 메시지';

/** 메시지별로 나눈 성과 행의 캠페인 번호 */
export const kakaoMessageCampaignId = (messageAdId) => `msg:${messageAdId}`;
/** 보고서의 메시지 비용 행을 메시지별로 나눈 뒤 남은 몫의 이름(이미 나눴다는 표시) */
export const KAKAO_MESSAGE_REST_PREFIX = `${KAKAO_MESSAGE_ROW_PREFIX} 나머지`;

/**
 * 보고서의 메시지 비용 행 하나(fullSpend)를 그날 보낸 메시지별 행으로 나눕니다.
 *  - 메시지 비용 합이 보고서 비용보다 크면 보고서 비용에 맞춰 비율로 줄입니다(합계가 보고서와 같도록).
 *  - 남는 몫(leftover)은 메시지로 설명되지 않는 비용입니다.
 */
export function splitMessageCost(fullSpend, messages) {
  const full = Math.max(0, num(fullSpend));
  const list = (messages || []).filter(m => m && m.messageAdId);
  const sum = list.reduce((s, m) => s + Math.max(0, num(m.cost)), 0);
  const scale = sum > full && sum > 0 ? full / sum : 1;
  const rows = list.map(m => ({
    campaignId: kakaoMessageCampaignId(m.messageAdId),
    name: `${KAKAO_MESSAGE_ROW_PREFIX}: ${m.name || m.messageAdId}`,
    spend: Math.round(Math.max(0, num(m.cost)) * scale),
    clicks: Math.round(num(m.msgClick)),
    // 구매·구매금액은 메시지 보고서 값입니다(발송일 줄에 메시지별 누적, 비용·클릭과 같은 방식).
    purchases: Math.round(num(m.purchases)),
    revenue: num(m.revenue),
    dbCount: Math.round(num(m.dbCount)),
  }));
  const used = rows.reduce((s, r) => s + r.spend, 0);
  return { rows, leftover: Math.max(0, Math.round(full - used)) };
}

/** 그날 보고서의 메시지 비용 행이 여러 개면, 비용이 같은 행에, 없으면 첫 행에 메시지를 붙입니다. */
export function assignMessagesToRows(messages, rows) {
  const out = new Map((rows || []).map(r => [String(r.campaignId), []]));
  if (!rows?.length) return out;
  for (const m of messages || []) {
    const row = rows.find(r => Math.round(num(r.spend)) === Math.round(num(m.cost)) && num(m.cost) > 0) || rows[0];
    out.get(String(row.campaignId)).push(m);
  }
  return out;
}

// ── 메시지광고 전환(구매·구매금액) ─────────────────────────────────────
// 메시지 목록의 metrics에는 비용·발송·열람·클릭만 있고 구매는 없습니다. 구매·구매금액은 메시지광고 보고서
// (POST /openapi/message/v2/message-ads/reports, metricsGroup PIXEL_SDK_CONVERSION)에서만 나옵니다.
export const KAKAO_MESSAGE_REPORTS_PATH = '/openapi/message/v2/message-ads/reports';
/** 보고서 한 번에 넣을 수 있는 메시지 수 */
export const KAKAO_MESSAGE_REPORT_BATCH = 100;

/**
 * 메시지 보고서 요청 본문들. 채널 프로필마다, 100개씩, 발송일부터 오늘까지 메시지별(MESSAGE_AD) 누적으로 묻습니다.
 * 아직 발송 전(발송일이 오늘보다 뒤)인 메시지는 뺍니다.
 */
export function buildMessageReportRequests(messages, today) {
  const byProfile = new Map();
  for (const m of messages || []) {
    if (!m?.messageAdId || !m.channelProfileId || !m.sendDate || m.sendDate > today) continue;
    if (!byProfile.has(m.channelProfileId)) byProfile.set(m.channelProfileId, []);
    byProfile.get(m.channelProfileId).push(m);
  }
  const out = [];
  for (const [profileId, list] of byProfile) {
    const sorted = [...list].sort((a, b) => a.sendDate.localeCompare(b.sendDate));
    for (const batch of chunkList(sorted, KAKAO_MESSAGE_REPORT_BATCH)) {
      out.push({
        profileId,
        body: {
          messageAdIds: batch.map(m => String(m.messageAdId)),
          start: batch[0].sendDate,
          end: today,
          dimension: 'MESSAGE_AD',
          metricsGroup: ['PIXEL_SDK_CONVERSION'],
        },
      });
    }
  }
  return out;
}

/**
 * 메시지 보고서 응답 → Map(메시지광고 번호 → { purchases, revenue, dbCount, completeRegistration, addToCart }).
 * 기간이 한 줄로 오든 날짜별로 오든 같은 메시지 값은 더합니다. 빈 줄(지표 없음)은 건너뜁니다.
 */
export function parseMessageConversions(body) {
  const out = new Map();
  const data = Array.isArray(body?.data) ? body.data : [];
  for (const row of data) {
    const id = String(row?.dimensions?.message_ad_id ?? row?.dimensions?.messageAdId ?? '').trim();
    const metrics = row?.metrics;
    if (!id || !metrics || typeof metrics !== 'object' || !Object.keys(metrics).length) continue;
    const m = mapKakaoMetrics(metrics);
    const prev = out.get(id) || { purchases: 0, revenue: 0, dbCount: 0, completeRegistration: 0, addToCart: 0 };
    out.set(id, {
      purchases: prev.purchases + m.purchases,
      revenue: prev.revenue + m.revenue,
      dbCount: prev.dbCount + m.dbCount,
      completeRegistration: prev.completeRegistration + m.completeRegistration,
      addToCart: prev.addToCart + m.addToCart,
    });
  }
  return out;
}

/**
 * 메시지 행에 전환을 붙입니다. 보고서를 읽은 채널의 메시지는 값이 없으면 0, 읽지 못한 채널의 메시지는 null(기존 값 유지).
 */
export function attachMessageConversions(messages, conversions, readProfileIds) {
  const read = new Set([...(readProfileIds || [])].map(String));
  return (messages || []).map(m => {
    if (!m) return m;
    const c = conversions?.get(String(m.messageAdId));
    if (c) return { ...m, ...c, conversionsKnown: true };
    if (m.channelProfileId && read.has(String(m.channelProfileId))) return { ...m, purchases: 0, revenue: 0, dbCount: 0, completeRegistration: 0, addToCart: 0, conversionsKnown: true };
    return { ...m, conversionsKnown: false };
  });
}
