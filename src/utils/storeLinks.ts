/**
 * 자사몰 추적 링크: 광고 링크에 UTM을 붙여 GA4에서 소재별 주문·매출을 볼 수 있게 합니다.
 * utm_content에는 매체의 소재(광고) ID를 넣습니다. 그래야 유니버스 소재 데이터와 바로 맞춰집니다.
 *  - 메타: URL 매개변수 {{ad.id}} (광고마다 자동으로 바뀜)
 *  - 구글: 최종 URL 접미사 {creative} (P-Max는 소재 ID를 지원하지 않음)
 *  - 카카오 등: 공식 가이드에 없는 값은 바뀌지 않을 수 있어 소재별로 고정 링크를 씁니다.
 */
export type UtmPair = { source: string; medium: string };

const UTM_BY_CHANNEL: Record<string, UtmPair> = {
  meta: { source: 'meta', medium: 'paid_social' },
  google: { source: 'google', medium: 'cpc' },
  youtube: { source: 'google', medium: 'video' },
  kakao: { source: 'kakao', medium: 'display' },
  naver: { source: 'naver', medium: 'cpc' },
  daangn: { source: 'daangn', medium: 'display' },
  danggeun: { source: 'daangn', medium: 'display' },
};

export function utmFor(channel: string): UtmPair {
  const key = String(channel || '').toLowerCase();
  return UTM_BY_CHANNEL[key] || { source: key || 'ad', medium: 'paid' };
}

export type MacroTemplate = { channel: string; label: string; where: string; value: string; note: string };

/** 한 번만 넣으면 모든 소재에 자동으로 소재 ID가 들어가는 매체 */
export const MACRO_TEMPLATES: MacroTemplate[] = [
  {
    channel: 'meta',
    label: '메타',
    where: '광고 단계 > 추적 > URL 매개변수',
    value: 'utm_source=meta&utm_medium=paid_social&utm_campaign={{campaign.id}}&utm_content={{ad.id}}',
    note: '광고를 여러 개 골라 한 번에 수정해도 돼요. 웹사이트 URL은 자사몰 주소 그대로 두세요.',
  },
  {
    channel: 'google',
    label: '구글',
    where: '캠페인 설정 > 캠페인 URL 옵션 > 최종 URL 접미사',
    value: 'utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}',
    note: '실적 최대화(P-Max)는 소재 ID를 지원하지 않아서 소재별로는 잡히지 않아요.',
  },
];

/** 매크로가 있는 매체인지 */
export function hasMacroTemplate(channel: string): boolean {
  return MACRO_TEMPLATES.some(t => t.channel === String(channel || '').toLowerCase());
}

/** 랜딩 주소 정리. http(s) 주소가 아니면 null. 스킴이 없으면 https://를 붙입니다. */
export function normalizeLandingUrl(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** 랜딩 주소에 소재별 UTM을 붙인 링크. 기존 utm_* 값은 바꾸고 다른 값은 그대로 둡니다. */
export function buildStoreLink(landing: string, opts: { channel: string; campaignId?: string; adId: string }): string | null {
  const base = normalizeLandingUrl(landing);
  const adId = String(opts.adId || '').trim();
  if (!base || !adId) return null;
  const url = new URL(base);
  const { source, medium } = utmFor(opts.channel);
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_medium', medium);
  const campaign = String(opts.campaignId || '').trim();
  if (campaign) url.searchParams.set('utm_campaign', campaign);
  else url.searchParams.delete('utm_campaign');
  url.searchParams.set('utm_content', adId);
  return url.toString();
}

/** 소재 분석의 소재 id(`매체-소재ID`) → { channel, adId } */
export function splitCreativeId(id: string): { channel: string; adId: string } {
  const s = String(id || '');
  const i = s.indexOf('-');
  return i < 0 ? { channel: '', adId: s } : { channel: s.slice(0, i), adId: s.slice(i + 1) };
}

/** 소재별 자사몰 값을 찾는 열쇠 */
export function storeKey(advertiserName: string, adId: string): string {
  return `${String(advertiserName || '').trim()}|${String(adId || '').trim()}`;
}
