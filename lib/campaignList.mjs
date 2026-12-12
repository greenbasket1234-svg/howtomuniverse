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
