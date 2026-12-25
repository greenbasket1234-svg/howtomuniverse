// 광고 유입 정리: 브라우저가 기억한 최초·최종 유입을 매체와 캠페인·광고그룹·소재 ID로 나눕니다.
// 매체마다 넣을 링크 값은 README '광고 링크'에 있습니다.
const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'campaign_id', 'adgroup_id', 'ad_id',
  'n_media', 'n_query', 'n_keyword', 'n_keyword_id', 'n_ad_group', 'n_ad', 'n_campaign_type', 'n_rank', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid'];
const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

const SOURCE_MEDIA = [
  [/naver/, 'naver'], [/^(meta|facebook|fb|instagram|ig)$/, 'meta'], [/google|youtube/, 'google'], [/tiktok/, 'tiktok'],
  [/kakao|daum/, 'kakao'], [/daangn|karrot|당근/, 'daangn'],
];
const SEARCH_HOSTS = [[/naver\.com$/, 'naver'], [/google\./, 'google'], [/daum\.net$/, 'kakao'], [/bing\.com$/, 'search']];

/** 유입 하나를 매체로 분류합니다. 광고 값이 있으면 광고 매체, 없으면 검색·다른 사이트·직접 방문 */
export function mediaOf(params = {}, referrer = '') {
  const src = String(params.utm_source || '').toLowerCase();
  for (const [re, m] of SOURCE_MEDIA) if (re.test(src)) return m;
  if (params.n_media || params.n_keyword) return 'naver';
  if (params.gclid || params.gbraid || params.wbraid) return 'google';
  if (params.fbclid) return 'meta';
  if (params.ttclid) return 'tiktok';
  if (src) return src.replace(/[^a-z0-9_.-]/g, '').slice(0, 30) || 'etc';
  const host = String(referrer || '').toLowerCase();
  if (!host) return 'direct';
  for (const [re, m] of SEARCH_HOSTS) if (re.test(host)) return m === 'search' ? 'search' : `${m}_organic`;
  return 'referral';
}

/** 브라우저가 보낸 유입 하나를 저장할 모양으로 바꿉니다. 이상한 값은 버립니다. */
export function normalizeTouch(t) {
  if (!t || typeof t !== 'object') return null;
  const params = {};
  for (const k of KEYS) { const v = clean(t.params?.[k]); if (v) params[k] = v; }
  const referrer = clean(t.referrer, 120).toLowerCase().replace(/[^a-z0-9.-]/g, '');
  const landing = clean(t.landing, 100);
  const at = Date.parse(t.at);
  const touchedAt = Number.isFinite(at) && at <= Date.now() + 60_000 && at > Date.now() - 40 * 864e5 ? new Date(at).toISOString() : null;
  return {
    media: mediaOf(params, referrer),
    utm_source: params.utm_source || null, utm_medium: params.utm_medium || null, utm_campaign: params.utm_campaign || null,
    utm_content: params.utm_content || null, utm_term: params.utm_term || null,
    campaign_id: params.campaign_id || params.utm_id || null,
    adgroup_id: params.adgroup_id || params.n_ad_group || null,
    ad_id: params.ad_id || params.n_ad || null,
    keyword: params.n_keyword || params.n_query || params.utm_term || null,
    click_id: params.gclid || params.gbraid || params.wbraid || params.fbclid || params.ttclid || null,
    params, referrer: referrer || null, landing: landing.startsWith('/') ? landing : null, touched_at: touchedAt,
  };
}

/** {first, last} → 저장할 줄들. 유입 기록이 없으면 직접 방문 한 줄(최종)만 남깁니다. */
export function leadTouches(touches) {
  const first = normalizeTouch(touches?.first); const last = normalizeTouch(touches?.last) || first;
  const rows = [];
  if (first) rows.push(['first', first]);
  rows.push(['last', last || normalizeTouch({ params: {} })]);
  return rows;
}
