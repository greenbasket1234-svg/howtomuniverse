// 광고 운영 > AI 추천·조치 - 계정 전체(캠페인·세트·소재)를 한 번에 훑어 "끄는 걸 검토할 대상"을 고릅니다.
// 같은 계산을 화면(오늘의 추천)과 서버 정기 실행(성과 규칙)이 함께 씁니다.
// 원본은 동기화로 쌓인 DB(creative_daily_metrics, campaign_daily_metrics, ad_entity_status)뿐이며
// 매체 API를 부르지 않습니다. 데이터가 부족한 지표는 0으로 꾸미지 않고 신호에서 뺍니다.

/** 기본 기준값. 화면과 규칙에서 바꿀 수 있습니다. */
export const DEFAULT_THRESHOLDS = Object.freeze({
  /** 최근 며칠을 "지금 성과"로 볼지(그 앞 같은 길이를 비교 구간으로 씁니다) */
  days: 7,
  /** CTR을 판단할 최소 노출 */
  minImpressions: 1000,
  /** 같은 광고주·매체·단위 평균 CTR의 몇 배 미만이면 낮다고 볼지 */
  lowCtrRatio: 0.5,
  /** CPC가 직전 구간보다 몇 % 이상 오르면 신호 */
  cpcRisePct: 30,
  /** CPC 비교에 필요한 구간별 최소 클릭 */
  minClicks: 20,
  /** 소재 피로도 점수 기준(소재 피로도 관리 화면과 같은 계산) */
  fatigueScore: 85,
  /** 전환 0인데 이 금액 이상 썼으면 신호 */
  noConversionSpend: 50000,
  /** 매출을 추적하는 대상에서 ROAS(%)가 이 값 미만이면 신호 */
  lowRoasPct: 100,
  /** ROAS 판단에 필요한 최소 광고비 */
  lowRoasSpend: 100000,
  /** 같은 광고주·매체·단위 평균 CPA의 몇 배 이상이면 신호 */
  highCpaRatio: 2,
});

export const SIGNAL_CODES = ['no_conversion', 'low_roas', 'high_cpa', 'low_ctr', 'cpc_rise', 'fatigue'];
export const SIGNAL_LABEL = {
  no_conversion: '전환 0',
  low_roas: '낮은 ROAS',
  high_cpa: '높은 CPA',
  low_ctr: '낮은 CTR',
  cpc_rise: 'CPC 상승',
  fatigue: '소재 피로',
};
const SIGNAL_WEIGHT = { no_conversion: 40, low_roas: 35, high_cpa: 30, low_ctr: 25, cpc_rise: 20, fatigue: 25 };
export const UNIT_CODES = ['campaign', 'adset', 'creative'];

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const clamp = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };
const won = (n) => `₩${Math.round(n).toLocaleString('ko-KR')}`;

/** 화면·규칙에서 넘어온 기준값을 안전한 범위로 맞춥니다. */
export function normalizeThresholds(input = {}) {
  const d = DEFAULT_THRESHOLDS; const x = input || {};
  return {
    days: Math.round(clamp(x.days, 3, 30, d.days)),
    minImpressions: clamp(x.minImpressions, 100, 1000000, d.minImpressions),
    lowCtrRatio: clamp(x.lowCtrRatio, 0.05, 1, d.lowCtrRatio),
    cpcRisePct: clamp(x.cpcRisePct, 5, 500, d.cpcRisePct),
    minClicks: clamp(x.minClicks, 5, 100000, d.minClicks),
    fatigueScore: clamp(x.fatigueScore, 30, 100, d.fatigueScore),
    noConversionSpend: clamp(x.noConversionSpend, 1000, 100000000, d.noConversionSpend),
    lowRoasPct: clamp(x.lowRoasPct, 1, 1000, d.lowRoasPct),
    lowRoasSpend: clamp(x.lowRoasSpend, 1000, 100000000, d.lowRoasSpend),
    highCpaRatio: clamp(x.highCpaRatio, 1.1, 20, d.highCpaRatio),
  };
}

/** 'YYYY-MM-DD'에서 n일을 더한 날짜 */
export function addDays(date, n) {
  const t = new Date(`${date}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** 기간: 최근 days일(끝 날짜 포함)과 그 앞 같은 길이 */
export function windowsFor(endDate, days) {
  const curFrom = addDays(endDate, -(days - 1));
  return { prevFrom: addDays(curFrom, -days), prevTo: addDays(curFrom, -1), curFrom, curTo: endDate };
}

function emptyAgg() { return { impressions: 0, clicks: 0, spend: 0, dbCount: 0, purchases: 0, revenue: 0 }; }
function addInto(a, r) {
  a.impressions += num(r.impressions); a.clicks += num(r.clicks); a.spend += num(r.spend);
  a.dbCount += num(r.db_count); a.purchases += num(r.purchases); a.revenue += num(r.revenue);
}
function rates(a) {
  const conv = a.dbCount + a.purchases;
  return {
    ...a,
    conv,
    ctr: a.impressions > 0 ? a.clicks / a.impressions * 100 : null,
    cpc: a.clicks > 0 ? a.spend / a.clicks : null,
    roas: a.spend > 0 && a.revenue > 0 ? a.revenue / a.spend * 100 : null,
    cpa: conv > 0 ? a.spend / conv : null,
  };
}
const pct = (a, b) => (a !== null && b !== null && b > 0 ? (a - b) / b * 100 : null);

/**
 * 소재 피로도(소재 피로도 관리 화면과 같은 규칙): 최근 3일/7일과 그 직전 구간의 CPM·CTR·CPC 변화.
 * daily: [{date, impressions, clicks, spend}] - 한 소재의 일별 행
 */
export function fatigueScoreOf(daily) {
  const dates = [...new Set(daily.map(r => String(r.date).slice(0, 10)))].sort().reverse();
  const pick = (n, offset = 0) => { const s = new Set(dates.slice(offset, offset + n)); return daily.filter(r => s.has(String(r.date).slice(0, 10))); };
  const agg = (rows) => { const x = rows.reduce((a, r) => ({ impressions: a.impressions + num(r.impressions), clicks: a.clicks + num(r.clicks), spend: a.spend + num(r.spend) }), { impressions: 0, clicks: 0, spend: 0 }); return { cpm: x.impressions ? x.spend / x.impressions * 1000 : 0, ctr: x.impressions ? x.clicks / x.impressions * 100 : 0, cpc: x.clicks ? x.spend / x.clicks : 0 }; };
  const p = (a, b) => (b > 0 ? (a - b) / b * 100 : null);
  const r3 = agg(pick(3)), p3 = agg(pick(3, 3)), r7 = agg(pick(7)), p7 = agg(pick(7, 7));
  const cpm3 = p(r3.cpm, p3.cpm), cpm7 = p(r7.cpm, p7.cpm), ctr = p(r7.ctr, p7.ctr), cpc = p(r7.cpc, p7.cpc);
  let score = 0;
  if ((cpm3 || 0) >= 50) score += 25; else if ((cpm3 || 0) >= 25) score += 12;
  if ((cpm7 || 0) >= 30) score += 25; else if ((cpm7 || 0) >= 15) score += 12;
  if ((ctr || 0) <= -20) score += 25; else if ((ctr || 0) <= -10) score += 12;
  if ((cpc || 0) >= 30) score += 20; else if ((cpc || 0) >= 15) score += 10;
  const activeDays = new Set(daily.filter(r => num(r.impressions) > 0 || num(r.spend) > 0).map(r => String(r.date).slice(0, 10))).size;
  if (activeDays >= 21) score += 5;
  return Math.min(100, score);
}

/**
 * 일별 행을 대상(캠페인·세트·소재)별로 묶습니다.
 * creativeRows: creative_daily_metrics 행, campaignRows: campaign_daily_metrics 행
 */
function collectEntities(creativeRows, campaignRows, win) {
  const map = new Map();
  const touch = (unit, advertiserId, channel, id, base) => {
    const key = `${unit}|${advertiserId}|${channel}|${id}`;
    let e = map.get(key);
    if (!e) {
      e = { key, unit, advertiserId, channel, id, name: base.name || id, campaignId: base.campaignId || '', campaignName: base.campaignName || '', adsetId: base.adsetId || '', adsetName: base.adsetName || '', thumbnailUrl: null, mediaType: null, latestDate: '', cur: emptyAgg(), prev: emptyAgg(), daily: [] };
      map.set(key, e);
    }
    return e;
  };
  const place = (e, r) => {
    const d = String(r.date).slice(0, 10);
    if (d >= win.curFrom && d <= win.curTo) addInto(e.cur, r);
    else if (d >= win.prevFrom && d <= win.prevTo) addInto(e.prev, r);
    return d;
  };
  for (const r of creativeRows || []) {
    const adv = String(r.advertiser_id), ch = String(r.channel);
    const base = { campaignId: r.campaign_id ? String(r.campaign_id) : '', campaignName: r.campaign_name || '', adsetId: r.adgroup_id ? String(r.adgroup_id) : '', adsetName: r.adgroup_name || '' };
    const c = touch('creative', adv, ch, String(r.ad_id), { ...base, name: r.ad_name });
    const d = place(c, r);
    c.daily.push({ date: d, impressions: num(r.impressions), clicks: num(r.clicks), spend: num(r.spend) });
    if (d >= c.latestDate) {
      c.latestDate = d;
      if (r.ad_name) c.name = r.ad_name;
      if (r.thumbnail_url) c.thumbnailUrl = r.thumbnail_url;
      if (r.media_type) c.mediaType = r.media_type;
      if (r.adgroup_name) c.adsetName = r.adgroup_name;
      if (r.campaign_name) c.campaignName = r.campaign_name;
    }
    if (r.adgroup_id) {
      const s = touch('adset', adv, ch, String(r.adgroup_id), { ...base, name: r.adgroup_name });
      place(s, r);
      if (d >= s.latestDate) { s.latestDate = d; if (r.adgroup_name) s.name = r.adgroup_name; if (r.campaign_name) s.campaignName = r.campaign_name; }
    }
  }
  for (const r of campaignRows || []) {
    const adv = String(r.advertiser_id), ch = String(r.channel);
    const c = touch('campaign', adv, ch, String(r.campaign_id), { name: r.campaign_name, campaignId: String(r.campaign_id), campaignName: r.campaign_name });
    const d = place(c, r);
    if (d >= c.latestDate) { c.latestDate = d; if (r.campaign_name) { c.name = r.campaign_name; c.campaignName = r.campaign_name; } }
  }
  return [...map.values()];
}

/** 구글은 캠페인·광고그룹 단위만 켜고 끌 수 있습니다. */
export function canToggleUnit(unit, channel) {
  if (channel === 'google') return unit === 'campaign' || unit === 'adset';
  return channel === 'meta' || channel === 'naver';
}

/**
 * 끄는 걸 검토할 대상 목록을 만듭니다.
 * @param {object} p
 * @param {object[]} p.creativeRows creative_daily_metrics 행(비교 구간 포함)
 * @param {object[]} p.campaignRows campaign_daily_metrics 행(비교 구간 포함)
 * @param {object[]} p.statusRows ad_entity_status 행(advertiser_id, channel, entity_type, entity_id, status)
 * @param {string} p.endDate 'YYYY-MM-DD' - 최근 구간의 마지막 날
 * @param {object} [p.thresholds]
 * @param {Record<string,string>} [p.advertiserNames]
 */
export function buildOffRecommendations({ creativeRows = [], campaignRows = [], statusRows = [], endDate, thresholds, advertiserNames = {} }) {
  const t = normalizeThresholds(thresholds);
  const win = windowsFor(endDate, t.days);
  const status = new Map(statusRows.map(r => [`${r.entity_type}|${r.advertiser_id}|${r.channel}|${r.entity_id}`, r.status]));
  const entities = collectEntities(creativeRows, campaignRows, win)
    .filter(e => e.cur.spend > 0)
    .filter(e => status.get(`${e.unit}|${e.advertiserId}|${e.channel}|${e.id}`) !== 'off');

  // 같은 광고주·매체·단위의 평균(합계 기준)을 비교 기준으로 씁니다.
  const peers = new Map();
  for (const e of entities) {
    const k = `${e.unit}|${e.advertiserId}|${e.channel}`;
    const p = peers.get(k) || emptyAgg();
    addInto(p, { impressions: e.cur.impressions, clicks: e.cur.clicks, spend: e.cur.spend, db_count: e.cur.dbCount, purchases: e.cur.purchases, revenue: e.cur.revenue });
    peers.set(k, p);
  }

  const out = [];
  for (const e of entities) {
    const cur = rates(e.cur), prev = rates(e.prev);
    const peer = rates(peers.get(`${e.unit}|${e.advertiserId}|${e.channel}`));
    const signals = [];
    const push = (code, detail) => signals.push({ code, label: SIGNAL_LABEL[code], detail });

    if (cur.conv === 0 && cur.revenue === 0 && cur.spend >= t.noConversionSpend) push('no_conversion', `${won(cur.spend)} 썼는데 전환 0`);
    if (cur.revenue > 0 && cur.spend >= t.lowRoasSpend && cur.roas !== null && cur.roas < t.lowRoasPct) push('low_roas', `ROAS ${cur.roas.toFixed(0)}% (기준 ${t.lowRoasPct}%)`);
    if (cur.cpa !== null && peer.cpa !== null && peer.conv >= 3 && cur.spend >= t.noConversionSpend / 2 && cur.cpa >= peer.cpa * t.highCpaRatio) push('high_cpa', `CPA ${won(cur.cpa)}, 평균 ${won(peer.cpa)}의 ${(cur.cpa / peer.cpa).toFixed(1)}배`);
    if (cur.impressions >= t.minImpressions && cur.ctr !== null && peer.ctr !== null && peer.ctr > 0 && cur.ctr < peer.ctr * t.lowCtrRatio) push('low_ctr', `CTR ${cur.ctr.toFixed(2)}%, 평균 ${peer.ctr.toFixed(2)}%`);
    const cpcChange = cur.clicks >= t.minClicks && prev.clicks >= t.minClicks ? pct(cur.cpc, prev.cpc) : null;
    if (cpcChange !== null && cpcChange >= t.cpcRisePct) push('cpc_rise', `CPC ${won(prev.cpc)} → ${won(cur.cpc)} (+${cpcChange.toFixed(0)}%)`);
    let fatigue = null;
    if (e.unit === 'creative' && e.mediaType !== 'text') {
      fatigue = fatigueScoreOf(e.daily);
      if (fatigue >= t.fatigueScore) push('fatigue', `피로도 ${fatigue}점`);
    }
    if (!signals.length) continue;

    const base = signals.reduce((s, x) => s + SIGNAL_WEIGHT[x.code], 0);
    // 같은 신호라도 돈을 많이 쓰는 대상을 먼저 봅니다(최대 +20).
    const spendShare = peer.spend > 0 ? cur.spend / peer.spend : 0;
    const score = Math.min(100, Math.round(base + Math.min(20, spendShare * 40)));
    out.push({
      key: e.key, unit: e.unit, advertiserId: e.advertiserId, advertiserName: advertiserNames[e.advertiserId] || '',
      channel: e.channel, id: e.id, name: e.name, campaignId: e.campaignId, campaignName: e.campaignName, adsetId: e.adsetId, adsetName: e.adsetName,
      thumbnailUrl: e.thumbnailUrl, mediaType: e.mediaType,
      status: status.get(`${e.unit}|${e.advertiserId}|${e.channel}|${e.id}`) || 'unknown',
      canToggle: canToggleUnit(e.unit, e.channel),
      metrics: {
        spend: cur.spend, impressions: cur.impressions, clicks: cur.clicks, conv: cur.conv, revenue: cur.revenue,
        ctr: cur.ctr, cpc: cur.cpc, roas: cur.roas, cpa: cur.cpa, dailySpend: cur.spend / t.days,
        cpcChange, fatigue,
      },
      signals, score, severity: score >= 50 ? 'high' : 'medium',
    });
  }
  out.sort((a, b) => b.score - a.score || b.metrics.spend - a.metrics.spend);
  return { items: out, period: { from: win.curFrom, to: win.curTo, compareFrom: win.prevFrom, compareTo: win.prevTo }, thresholds: t };
}

/** 성과 규칙 설정을 정리합니다(서버 저장 전·실행 전). */
export function normalizePerformanceConfig(cfg = {}) {
  const units = Array.isArray(cfg.units) ? cfg.units.filter(u => UNIT_CODES.includes(u)) : [];
  const signals = Array.isArray(cfg.signals) ? cfg.signals.filter(s => SIGNAL_CODES.includes(s)) : [];
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(cfg.time || '')) ? String(cfg.time) : '10:00';
  return {
    units: units.length ? units : ['creative'],
    signals: signals.length ? signals : [...SIGNAL_CODES],
    minSignals: Math.round(clamp(cfg.minSignals, 1, SIGNAL_CODES.length, 1)),
    action: cfg.action === 'off' ? 'off' : 'notify',
    time,
    maxOffPerRun: Math.round(clamp(cfg.maxOffPerRun, 1, 20, 5)),
    thresholds: normalizeThresholds(cfg.thresholds),
  };
}

/** 성과 규칙 조건에 맞는 추천만 남깁니다. */
export function matchPerformanceRule(items, cfg) {
  const c = normalizePerformanceConfig(cfg);
  const want = new Set(c.signals);
  return items.filter(i => c.units.includes(i.unit) && i.signals.filter(s => want.has(s.code)).length >= c.minSignals);
}

/**
 * 성과 규칙을 지금 실행할 때인지: 매일 cfg.time(한국 시간) 이후 그날 아직 실행하지 않았으면 실행합니다.
 * 서버가 그 분에 재시작돼도 그날 안에 늦게라도 한 번 실행됩니다.
 */
export function performanceRuleDue(rule, now = new Date()) {
  const cfg = normalizePerformanceConfig(rule.config || {});
  const kstNow = new Date(now.getTime() + 9 * 3600000);
  const today = kstNow.toISOString().slice(0, 10);
  const [h, m] = cfg.time.split(':').map(Number);
  const dueAt = new Date(Date.parse(`${today}T00:00:00Z`) - 9 * 3600000 + (h * 60 + m) * 60000);
  if (now < dueAt) return { due: false, at: dueAt };
  const last = rule.last_run_at ? new Date(rule.last_run_at) : null;
  if (last && last >= dueAt) return { due: false, at: dueAt };
  return { due: true, at: dueAt };
}

/**
 * 유료 플랜(자동화) 확인을 거칠 계정인지와, 거친다면 어느 광고주의 구독을 볼지.
 * - 광고주 포털 계정
 * - 광고주 한 곳만 보도록 범위가 정해진 팀원 계정(광고주가 직접 쓰는 로그인일 수 있음)
 * 대표·시스템 관리자와 여러 광고주를 맡거나 전체를 보는 직원은 확인하지 않습니다.
 * @returns {{ gated: boolean, advertiserId: string | null }}
 */
export function automationPlanScope(requester) {
  if (!requester || requester.isOwner) return { gated: false, advertiserId: null };
  const ids = Array.isArray(requester.advertiserIds) ? requester.advertiserIds.map(String) : null;
  const one = ids && ids.length === 1 ? ids[0] : null;
  if (requester.isAdvertiserAccount) return { gated: true, advertiserId: one };
  if ((requester.permissionKeys || []).includes('admin.system.manage')) return { gated: false, advertiserId: null };
  if (one) return { gated: true, advertiserId: one };
  return { gated: false, advertiserId: null };
}

/** 광고주 계정이 자동화(AI 추천·조치·자동화 규칙)를 쓸 수 있는지: 구독 기능 권한 automationEnabled */
export function automationAllowedFor(entitlements) {
  return Boolean(entitlements && entitlements.automationEnabled === true);
}

/** DB 조회 SQL - 테넌트 전체 또는 광고주 목록($4)으로 제한 */
export const AI_ACTIONS_CREATIVE_SQL = `SELECT advertiser_id::text AS advertiser_id, channel, campaign_id, campaign_name, adgroup_id, adgroup_name, ad_id, ad_name, date::text AS date,
    impressions::float8 AS impressions, clicks::float8 AS clicks, spend::float8 AS spend, db_count::float8 AS db_count, purchases::float8 AS purchases, revenue::float8 AS revenue,
    thumbnail_url, media_type
  FROM creative_daily_metrics WHERE tenant_id=$1 AND date BETWEEN $2 AND $3 AND ($4::text[] IS NULL OR advertiser_id::text = ANY($4::text[]))`;
export const AI_ACTIONS_CAMPAIGN_SQL = `SELECT advertiser_id::text AS advertiser_id, channel, campaign_id, campaign_name, date::text AS date,
    impressions::float8 AS impressions, clicks::float8 AS clicks, spend::float8 AS spend, db_count::float8 AS db_count, purchases::float8 AS purchases, revenue::float8 AS revenue
  FROM campaign_daily_metrics WHERE tenant_id=$1 AND date BETWEEN $2 AND $3 AND ($4::text[] IS NULL OR advertiser_id::text = ANY($4::text[]))`;
export const AI_ACTIONS_STATUS_SQL = `SELECT advertiser_id::text AS advertiser_id, channel, entity_type, entity_id, status FROM ad_entity_status
  WHERE tenant_id=$1 AND entity_type IN ('campaign','adset','creative') AND ($2::text[] IS NULL OR advertiser_id::text = ANY($2::text[]))`;
