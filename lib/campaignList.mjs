/**
 * 캠페인 관리 목록(GET /api/campaigns)용 순수 함수.
 *
 * 같은 매체 광고계정이 광고주 두 곳 이상에 연결돼 있으면 같은 캠페인이 광고주마다 한 번씩 나옵니다.
 * 예전에는 먼저 나온 광고주 것만 남기고 나머지를 버려서, 나중에 연결한 광고주(예: 새로 만든 광고주)로
 * 걸러 보면 캠페인이 0개로 보였습니다. 홈은 광고주별로 저장된 성과를 읽기 때문에 소진 금액은 보였습니다.
 *
 * 이제 한 번만 남기되, 같은 캠페인을 가진 다른 광고주 ID를 sharedAdvertiserIds에 담아 둡니다.
 * 화면은 이 목록까지 보고 광고주 필터를 적용합니다.
 */
export function dedupeCampaignsAcrossAdvertisers(campaigns) {
  const byKey = new Map();
  const out = [];
  for (const c of campaigns || []) {
    const key = `${c.platform}~${c.id}`;
    const kept = byKey.get(key);
    if (!kept) {
      const copy = { ...c };
      byKey.set(key, copy);
      out.push(copy);
      continue;
    }
    const other = String(c.advertiserId ?? '');
    if (!other || other === String(kept.advertiserId ?? '')) continue;
    const shared = kept.sharedAdvertiserIds || (kept.sharedAdvertiserIds = []);
    if (!shared.includes(other)) shared.push(other);
  }
  return out;
}

/** 매체 조회 실패를 화면에 보여줄 한 줄로 만듭니다(토큰 등 긴 내용은 잘라냅니다). */
export function campaignLoadFailure(label, error) {
  const message = error instanceof Error ? error.message : String(error ?? '알 수 없는 오류');
  return { label, error: message.length > 200 ? `${message.slice(0, 200)}…` : message };
}

const CAMPAIGN_CHANNELS = ['meta', 'naver', 'google', 'kakao'];
const CHANNEL_LABEL = { meta: 'Meta', naver: '네이버', google: 'Google', naver_gfa: '네이버 GFA', kakao: '카카오', daangn: '당근', tiktok: '틱톡', cafe24: '카페24', naver_store: '스마트스토어' };
const channelLabel = (ch) => CHANNEL_LABEL[ch] || ch;

/**
 * 캠페인이 하나도 안 나온 광고주에 대해 "왜 빠졌는지"를 한 줄씩 만듭니다(조용히 0개로 보이지 않도록).
 * - attempted: 이번 요청에서 실제로 매체를 조회한 계정 { advertiserId, channel, ok, count }
 * - scopedAdvertisers: 요청자가 볼 수 있는 광고주 { id, name }
 * - accountRows: 조회하지 않은 광고주의 media_accounts 행 전부(작업공간·상태·매체 무관)
 *   { advertiser_id, channel, status, same_tenant, has_account_id }
 */
export function explainEmptyCampaignAdvertisers({ attempted, scopedAdvertisers, accountRows, campaignAdvertiserIds }) {
  const nameOf = new Map((scopedAdvertisers || []).map(a => [String(a.id), a.name]));
  const shown = new Set((campaignAdvertiserIds || []).map(String));
  const notices = [];
  // 1) 조회는 됐는데 매체가 캠페인을 0개 돌려준 계정
  for (const a of attempted || []) {
    const id = String(a.advertiserId);
    if (!a.ok || a.count > 0 || shown.has(id)) continue;
    notices.push({ label: `${nameOf.get(id) || id} ${channelLabel(a.channel)}`, message: '매체 조회는 성공했지만 캠페인이 0개로 왔습니다. 연결한 광고계정 ID가 맞는지 확인해 주세요.' });
  }
  // 2) 아예 조회 대상에 들어가지 않은 광고주
  const attemptedIds = new Set((attempted || []).map(a => String(a.advertiserId)));
  const rowsByAdv = new Map();
  for (const r of accountRows || []) {
    const id = String(r.advertiser_id);
    if (!rowsByAdv.has(id)) rowsByAdv.set(id, []);
    rowsByAdv.get(id).push(r);
  }
  for (const adv of scopedAdvertisers || []) {
    const id = String(adv.id);
    if (attemptedIds.has(id) || shown.has(id)) continue;
    const rows = rowsByAdv.get(id) || [];
    if (!rows.length) {
      notices.push({ label: adv.name, message: '연결된 매체 계정이 없습니다(Meta·네이버·구글 모두 없음).' });
      continue;
    }
    const reasons = rows.map(r => {
      const ch = channelLabel(r.channel);
      if (!CAMPAIGN_CHANNELS.includes(r.channel)) return `${ch}: 캠페인 관리가 지원하지 않는 매체`;
      if (r.status !== 'connected') return `${ch}: 연결 상태가 '${r.status}'`;
      if (r.same_tenant === false) return `${ch}: 다른 작업공간(tenant)에 저장된 연결`;
      if (r.has_account_id === false) return `${ch}: 광고계정 ID가 비어 있음`;
      return `${ch}: 조회 대상에서 빠짐`;
    });
    notices.push({ label: adv.name, message: `캠페인 관리에서 조회할 수 있는 연결 계정이 없습니다 (${reasons.join(', ')}).` });
  }
  return notices;
}

/** 캠페인 목록을 만들 때 매체별로 동시에 조회하는 광고계정 수. 매체 호출 한도에 걸리지 않게 작게 잡습니다. */
export const CAMPAIGN_LIST_CONCURRENCY = { meta: 4, naver: 3, google: 3 };

const emptyPart = () => ({ campaigns: [], failures: [], attempted: [] });

/** 조각 여러 개를 넘겨받은 순서대로 하나로 합칩니다. */
export function mergeCampaignParts(parts) {
  const out = emptyPart();
  for (const p of parts) for (const key of Object.keys(out)) out[key].push(...p[key]);
  return out;
}

/**
 * 계정마다 worker(item, part)를 최대 concurrency개까지 동시에 실행하고, 결과를 계정 순서대로 합칩니다.
 * 먼저 끝난 순서로 쌓으면 dedupeCampaignsAcrossAdvertisers가 남기는 광고주와 화면 순서가 매번 달라지므로,
 * 계정마다 따로 담아 두었다가 마지막에 원래 순서로 합칩니다.
 */
export async function collectCampaignParts(items, concurrency, worker) {
  const parts = items.map(emptyPart);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const i = cursor++;
      await worker(items[i], parts[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return mergeCampaignParts(parts);
}
