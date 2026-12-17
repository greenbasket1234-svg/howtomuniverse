// 광고 운영 > AI 추천·조치 > 네이버 순위 입찰 (제안만)
// 키워드마다 목표 순위(PC/모바일)와 최대 입찰가를 정해 두면, 네이버 공식 API의
// "순위별 예상 입찰가"(POST /estimate/average-position-bid/id)와 전날 평균 노출순위(/stats avgRnk)로
// 입찰가를 계산해 "제안"만 보여 줍니다. 이 단계에서는 실제 입찰가를 바꾸지 않습니다.

export const NAVER_BID_MIN = 70;        // 네이버 검색광고 최소 입찰가(원)
export const NAVER_BID_MAX = 100000;    // 최대 입찰가(원)
export const NAVER_BID_STEP = 10;       // 입찰가 단위(원)
export const RANK_LIMIT = { PC: 10, MOBILE: 5 }; // 예상 입찰가를 받을 수 있는 순위 범위
export const DEFAULT_MAX_CHANGE_PCT = 30; // 예전 설정: 한 번에 바꾸는 폭(현재 입찰가 대비 ±%). 금액이 없을 때만 씀
export const DEFAULT_MAX_CHANGE_WON = 100; // 한 번에 바꾸는 금액(±원)
export const MAX_CHANGE_WON_MIN = NAVER_BID_STEP;
export const MAX_CHANGE_WON_MAX = NAVER_BID_MAX;
export const MAX_TARGETS_PER_ADVERTISER = 200;

const num = (v) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;

/** 한 번에 바꿀 금액: 10원 단위, 10원~10만원. 값이 없거나 0 이하면 null */
export function normalizeChangeWon(value) {
  const n = num(value);
  if (n === null || n <= 0) return null;
  const rounded = Math.round(n / NAVER_BID_STEP) * NAVER_BID_STEP;
  return Math.min(MAX_CHANGE_WON_MAX, Math.max(MAX_CHANGE_WON_MIN, rounded));
}

/** 10원 단위로 맞추고 네이버 허용 범위(70원~10만원) 안에 둡니다. */
export function roundBid(value) {
  const n = num(value);
  if (n === null) return null;
  const rounded = Math.round(n / NAVER_BID_STEP) * NAVER_BID_STEP;
  return Math.min(NAVER_BID_MAX, Math.max(NAVER_BID_MIN, rounded));
}

/** 화면에서 넘어온 키워드 설정을 안전하게 정리합니다. 잘못되면 { error }. */
export function normalizeBidTarget(input = {}) {
  const device = String(input.device || '').toUpperCase() === 'MOBILE' ? 'MOBILE' : 'PC';
  const keywordId = String(input.keywordId || '').trim().slice(0, 120);
  if (!keywordId) return { error: '키워드를 골라 주세요.' };
  const targetRank = Math.round(num(input.targetRank) ?? 0);
  if (targetRank < 1 || targetRank > RANK_LIMIT[device]) return { error: `${device === 'PC' ? 'PC' : '모바일'} 목표 순위는 1~${RANK_LIMIT[device]}위로 정해 주세요.` };
  const maxBidRaw = num(input.maxBid);
  if (maxBidRaw === null || maxBidRaw < NAVER_BID_MIN) return { error: `최대 입찰가는 ${NAVER_BID_MIN}원 이상으로 정해 주세요.` };
  const maxBid = roundBid(Math.floor(maxBidRaw / NAVER_BID_STEP) * NAVER_BID_STEP);
  const maxChangePct = Math.min(100, Math.max(5, Math.round(num(input.maxChangePct) ?? DEFAULT_MAX_CHANGE_PCT)));
  const maxChangeWon = normalizeChangeWon(input.maxChangeWon) ?? DEFAULT_MAX_CHANGE_WON;
  return {
    keywordId,
    keyword: String(input.keyword || '').slice(0, 200),
    adgroupId: String(input.adgroupId || '').slice(0, 120),
    adgroupName: String(input.adgroupName || '').slice(0, 300),
    campaignName: String(input.campaignName || '').slice(0, 300),
    device,
    targetRank,
    maxBid,
    maxChangePct,
    maxChangeWon,
    enabled: input.enabled !== false,
  };
}

/**
 * 키워드 하나의 제안 입찰가를 계산합니다.
 * - 기준: 목표 순위의 예상 입찰가
 * - 전날 평균 순위가 목표보다 낮았는데(숫자가 큼) 현재 입찰가가 이미 예상가 이상이면 10% 더 올림
 * - 한 번에 바꾸는 폭은 현재 입찰가에서 ±maxChangeWon원까지
 *   (금액이 없는 예전 설정이면 ±maxChangePct%까지)
 * - 최대 입찰가를 넘지 않음(넘으면 capped=true)
 */
export function computeBidSuggestion({ currentBid, estimateBid, avgRank, targetRank, maxBid, maxChangePct = DEFAULT_MAX_CHANGE_PCT, maxChangeWon = null }) {
  const current = num(currentBid);
  const estimate = num(estimateBid);
  const rank = num(avgRank);
  const cap = roundBid(maxBid) ?? NAVER_BID_MAX;
  const reasons = [];
  if (estimate === null || estimate <= 0) {
    return { action: 'unknown', suggestedBid: current, capped: false, limited: false, reasons: ['네이버가 이 순위의 예상 입찰가를 주지 않았어요(검색량이 적거나 노출 이력이 부족할 수 있어요).'] };
  }
  let wanted = estimate;
  reasons.push(`목표 ${targetRank}위 예상 입찰가 ${won(estimate)}`);
  if (rank !== null && rank > 0) {
    if (rank > targetRank + 0.5 && current !== null && current >= estimate) {
      wanted = Math.max(estimate, current) * 1.1;
      reasons.push(`어제 평균 ${rank.toFixed(1)}위로 목표보다 낮아 10% 더 올림`);
    } else if (rank > targetRank + 0.5) {
      reasons.push(`어제 평균 ${rank.toFixed(1)}위(목표보다 낮음)`);
    } else if (rank < targetRank - 0.5) {
      reasons.push(`어제 평균 ${rank.toFixed(1)}위(목표보다 높음)`);
    } else {
      reasons.push(`어제 평균 ${rank.toFixed(1)}위(목표 근처)`);
    }
  } else {
    reasons.push('어제 노출이 없어 평균 순위는 없음');
  }
  let limited = false;
  if (current !== null && current > 0) {
    const stepWon = normalizeChangeWon(maxChangeWon);
    if (stepWon !== null) {
      const lo = current - stepWon; const hi = current + stepWon;
      if (wanted > hi) { wanted = hi; limited = true; reasons.push(`한 번에 ${won(stepWon)}까지만 올림`); }
      if (wanted < lo) { wanted = lo; limited = true; reasons.push(`한 번에 ${won(stepWon)}까지만 내림`); }
    } else {
      const pct = Math.min(100, Math.max(5, num(maxChangePct) ?? DEFAULT_MAX_CHANGE_PCT)) / 100;
      const lo = current * (1 - pct); const hi = current * (1 + pct);
      if (wanted > hi) { wanted = hi; limited = true; reasons.push(`한 번에 ${Math.round(pct * 100)}%까지만 올림`); }
      if (wanted < lo) { wanted = lo; limited = true; reasons.push(`한 번에 ${Math.round(pct * 100)}%까지만 내림`); }
    }
  }
  let capped = false;
  let suggested = roundBid(wanted);
  if (suggested > cap) { suggested = cap; capped = true; reasons.push(`최대 입찰가 ${won(cap)}에 막힘`); }
  let action = 'keep';
  if (current === null) action = 'set';
  else if (suggested - current >= NAVER_BID_STEP) action = 'raise';
  else if (current - suggested >= NAVER_BID_STEP) action = 'lower';
  return { action, suggestedBid: suggested, capped, limited, reasons };
}

/** POST /estimate/average-position-bid/id 응답 → Map(nccKeywordId → bid) */
export function parsePositionBidEstimate(data) {
  const rows = Array.isArray(data?.estimate) ? data.estimate : (Array.isArray(data) ? data : []);
  const map = new Map();
  for (const r of rows) {
    const id = String(r?.nccKeywordId || r?.key || '').trim();
    const bid = num(r?.bid);
    if (id && bid !== null) map.set(id, bid);
  }
  return map;
}

/** 키워드의 현재 입찰가: 광고그룹 입찰가를 쓰는 키워드면 광고그룹 값 */
export function effectiveKeywordBid(keyword, adgroupBid) {
  if (!keyword) return null;
  if (keyword.useGroupBidAmt) return num(adgroupBid);
  return num(keyword.bidAmt);
}

export function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** 최근 14일 네이버 키워드(광고그룹 대체 행 제외), 광고비 순 */
export const NAVER_BID_KEYWORDS_SQL = `
  SELECT keyword_id, MAX(keyword) AS keyword, MAX(adgroup_id) AS adgroup_id, MAX(adgroup_name) AS adgroup_name,
         MAX(campaign_name) AS campaign_name, MAX(campaign_type) AS campaign_type,
         SUM(impressions)::bigint AS impressions, SUM(clicks)::bigint AS clicks, SUM(spend)::numeric AS spend
    FROM keyword_daily_metrics
   WHERE tenant_id = $1 AND advertiser_id = $2 AND channel = 'naver' AND date >= $3
     AND keyword_id <> '' AND keyword_id <> COALESCE(adgroup_id, '') AND keyword NOT LIKE '%(광고그룹 전체)'
   GROUP BY keyword_id
   ORDER BY SUM(spend) DESC, SUM(impressions) DESC
   LIMIT 300`;

/* ── 네이버 공식 평균 노출순위(/stats avgRnk) 기록 ──
   네이버는 실시간 순위를 주지 않고, 하루 단위 평균 노출순위만 줍니다(어제까지).
   노출이 없던 날은 순위가 없어서 avgRank=null로 둡니다. */
export const RANK_HISTORY_DAYS = 7;

/** /stats 응답 행을 [{date, avgRank, impressions}]로 정리합니다(날짜순). */
export function normalizeRankRows(rows, fallbackDate = null) {
  const byDate = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const date = String(row?.dateStart || row?.date || fallbackDate || '').slice(0, 10);
    if (!date) continue;
    const impressions = Number(row?.impCnt) || 0;
    const rank = Number(row?.avgRnk);
    const avgRank = impressions > 0 && Number.isFinite(rank) && rank > 0 ? Math.round(rank * 10) / 10 : null;
    byDate.set(date, { date, avgRank, impressions });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 가장 최근 순위, 그 전 순위, 변화(+면 순위가 올라감 = 숫자가 작아짐), 기간 평균을 계산합니다. */
export function summarizeRankHistory(days) {
  const ranked = (Array.isArray(days) ? days : []).filter(d => d && d.avgRank != null).sort((a, b) => a.date.localeCompare(b.date));
  const latest = ranked.length ? ranked[ranked.length - 1] : null;
  const previous = ranked.length > 1 ? ranked[ranked.length - 2] : null;
  const change = latest && previous ? Math.round((previous.avgRank - latest.avgRank) * 10) / 10 : null;
  const weekAvg = ranked.length ? Math.round((ranked.reduce((s, d) => s + d.avgRank, 0) / ranked.length) * 10) / 10 : null;
  return { latest, previous, change, weekAvg, rankedDays: ranked.length };
}
