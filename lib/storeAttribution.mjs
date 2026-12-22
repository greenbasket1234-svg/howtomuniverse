// 소재별 자사몰 매출(GA4 utm_content 기준)에 쓰는 순수 함수들.
// 광고 링크의 utm_content에 매체 소재 ID를 넣으면(메타 {{ad.id}}, 구글 {creative}, 카카오는 소재별 고정값),
// GA4의 '세션 수동 광고 콘텐츠'(sessionManualAdContent)로 그 방문에서 일어난 구매를 소재에 붙입니다.
// 클릭해서 들어온 방문의 구매만 잡혀서 매체가 보고하는 전환(뷰스루·다른 기기 포함)과는 다를 수 있습니다.

export const STORE_ATTRIBUTION_NOTE = 'GA4 기준(링크로 들어온 방문의 구매), 취소·환불 미반영';
/** 한 번에 불러오는 최대 기간(일) */
export const STORE_ATTRIBUTION_MAX_DAYS = 92;

const EMPTY_VALUES = new Set(['', '(not set)', '(none)', '(not provided)', '(direct)']);

/** utm_content 값 정리. 비었거나 GA4의 빈 표시면 null. */
export function normalizeUtmContent(value) {
  const s = String(value ?? '').trim();
  if (EMPTY_VALUES.has(s.toLowerCase())) return null;
  // 매크로가 치환되지 않고 그대로 들어온 경우({{ad.id}}, {creative})도 소재 ID가 아닙니다.
  if (/^\{\{?[^}]*\}?\}$/.test(s)) return null;
  return s.slice(0, 200);
}

/** runReport 요청: 날짜 × 출처 × 매체 × 캠페인 × utm_content 별 세션·구매·매출 */
export function ga4CreativeReportBody(from, to) {
  return {
    dateRanges: [{ startDate: from, endDate: to }],
    dimensions: [
      { name: 'date' },
      { name: 'sessionSource' },
      { name: 'sessionMedium' },
      { name: 'sessionCampaignName' },
      { name: 'sessionManualAdContent' },
    ],
    metrics: [{ name: 'sessions' }, { name: 'ecommercePurchases' }, { name: 'purchaseRevenue' }],
    dimensionFilter: {
      notExpression: { filter: { fieldName: 'sessionManualAdContent', stringFilter: { matchType: 'EXACT', value: '(not set)' } } },
    },
    limit: 100000,
  };
}

const num = v => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };

/** runReport 응답 → [{ date, source, medium, campaign, content, sessions, purchases, revenue }] */
export function parseGa4CreativeRows(response) {
  const rows = Array.isArray(response?.rows) ? response.rows : [];
  const out = [];
  for (const r of rows) {
    const d = r?.dimensionValues || [];
    const m = String(d[0]?.value ?? '').match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) continue;
    const content = normalizeUtmContent(d[4]?.value);
    if (!content) continue;
    const mv = r?.metricValues || [];
    out.push({
      date: `${m[1]}-${m[2]}-${m[3]}`,
      source: String(d[1]?.value ?? '').slice(0, 100),
      medium: String(d[2]?.value ?? '').slice(0, 100),
      campaign: String(d[3]?.value ?? '').slice(0, 200),
      content,
      sessions: num(mv[0]?.value),
      purchases: num(mv[1]?.value),
      revenue: num(mv[2]?.value),
    });
  }
  return out;
}

/** 불러올 기간: 오늘(KST) 이후는 빼고 최대 92일. 잘못된 날짜면 null. */
export function storeAttributionRange(from, to, todayKst) {
  const ok = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''));
  if (!ok(from) || !ok(to) || !ok(todayKst) || from > to) return null;
  const end = to < todayKst ? to : todayKst;
  if (end < from) return null;
  const minStart = new Date(Date.parse(`${end}T00:00:00Z`) - (STORE_ATTRIBUTION_MAX_DAYS - 1) * 86400000).toISOString().slice(0, 10);
  return { from: from > minStart ? from : minStart, to: end };
}

/** 저장된 줄 → utm_content(소재 ID)별 합계 [{ content, sessions, purchases, revenue, sources }] */
export function aggregateByContent(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const content = normalizeUtmContent(r?.content);
    if (!content) continue;
    const cur = map.get(content) || { content, sessions: 0, purchases: 0, revenue: 0, sources: [] };
    cur.sessions += num(r.sessions);
    cur.purchases += num(r.purchases);
    cur.revenue += num(r.revenue);
    const src = [r.source, r.medium].filter(Boolean).join(' / ');
    if (src && !cur.sources.includes(src) && cur.sources.length < 5) cur.sources.push(src);
    map.set(content, cur);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue || b.sessions - a.sessions);
}
