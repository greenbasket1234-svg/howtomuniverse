// 매체별 광고 관리 > 캠페인 > 세트(광고그룹) > 소재 화면용 조회.
// 소재 성과는 동기화로 쌓인 creative_daily_metrics(DB)만 읽습니다 - 화면을 열 때 매체 API를 부르지 않습니다.
// DB 전송량을 줄이려고 원본 일별 행이 아니라 소재별 합계(GROUP BY)와 최신 소재 정보 한 줄씩만 받아옵니다.

const WHERE = `tenant_id=$1 AND advertiser_id::text=$2 AND channel=$3 AND campaign_id=$4 AND adgroup_id=$5 AND date BETWEEN $6 AND $7`;

/** 소재별 기간 합계 */
export const CAMPAIGN_ADS_SUM_SQL = `SELECT ad_id, SUM(impressions)::float8 AS impressions, SUM(clicks)::float8 AS clicks, SUM(spend)::float8 AS spend,
    SUM(db_count)::float8 AS db_count, SUM(purchases)::float8 AS purchases, SUM(revenue)::float8 AS revenue, COUNT(DISTINCT date)::int AS days
  FROM creative_daily_metrics WHERE ${WHERE} GROUP BY ad_id`;

/** 소재마다 가장 최근 날짜의 이름·썸네일·문구 한 줄 */
export const CAMPAIGN_ADS_INFO_SQL = `SELECT DISTINCT ON (ad_id) ad_id, ad_name, adgroup_name, thumbnail_url, media_type, video_url, title, body, cta
  FROM creative_daily_metrics WHERE ${WHERE} ORDER BY ad_id, date DESC`;

/** 마지막 동기화 때 확인한 소재 ON/OFF (실시간 아님) */
export const CAMPAIGN_ADS_STATUS_SQL = `SELECT entity_id, status, checked_at FROM ad_entity_status
  WHERE tenant_id=$1 AND advertiser_id::text=$2 AND channel=$3 AND entity_type='creative' AND entity_id = ANY($4::text[])`;

const num = (v) => Number(v) || 0;

/** DB 결과 세 개를 화면용 소재 목록으로 합칩니다. 소진 금액이 큰 순서. */
export function mergeCampaignAds(sumRows = [], infoRows = [], statusRows = []) {
  const info = new Map(infoRows.map(r => [String(r.ad_id), r]));
  const status = new Map(statusRows.map(r => [String(r.entity_id), r]));
  return sumRows.map(r => {
    const id = String(r.ad_id);
    const i = info.get(id) || {};
    const s = status.get(id);
    const st = s?.status === 'on' || s?.status === 'off' ? s.status : 'unknown';
    return {
      adId: id,
      adName: i.ad_name || id,
      adgroupName: i.adgroup_name || '',
      thumbnailUrl: i.thumbnail_url || null,
      mediaType: i.media_type || null,
      videoUrl: i.video_url || null,
      title: i.title || '',
      body: i.body || '',
      cta: i.cta || '',
      status: st,
      statusCheckedAt: s?.checked_at ? new Date(s.checked_at).toISOString() : null,
      days: num(r.days),
      metrics: { impressions: num(r.impressions), clicks: num(r.clicks), spend: num(r.spend), dbCount: num(r.db_count), purchases: num(r.purchases), revenue: num(r.revenue) },
    };
  }).sort((a, b) => b.metrics.spend - a.metrics.spend || a.adName.localeCompare(b.adName));
}

