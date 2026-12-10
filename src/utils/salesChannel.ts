/**
 * 캠페인을 판매처(자사몰/스마트스토어)로 나눕니다.
 *
 * 광고주마다 규칙을 따로 둡니다. 규칙이 없는 광고주의 캠페인은 판매처 "미구분"(null)입니다.
 * 규칙을 바꾸거나 광고주를 추가하려면 아래 SALES_CHANNEL_RULES만 고치면 됩니다.
 *  - advertiser: 광고주 이름(띄어쓰기·대소문자 무시, 일부만 맞아도 됨)
 *  - media: 매체별 규칙. channels(매체 키 앞부분)로 찾습니다.
 *      fixed: 이 매체 캠페인은 이름과 상관없이 항상 이 판매처
 *      rules: 위에서부터 차례로 확인해서 처음 맞는 판매처(대소문자 무시)
 *             contains: 캠페인명 어디든 들어 있으면 / prefix: 캠페인명이 이걸로 시작하면
 *      fallback: rules에 하나도 안 맞을 때의 판매처
 *  - 여기에 없는 매체의 캠페인은 미구분(null)으로 둡니다.
 */
export type SalesChannel = 'own' | 'smartstore';
export const SALES_CHANNEL_LABEL: Record<SalesChannel, string> = { own: '자사몰', smartstore: '스마트스토어' };
export const SALES_CHANNELS: SalesChannel[] = ['own', 'smartstore'];

type MatchRule = { channel: SalesChannel; contains?: string; prefix?: string };
type MediaRule = { channels: string[]; fixed?: SalesChannel; rules?: MatchRule[]; fallback?: SalesChannel };
type AdvertiserRule = { advertiser: string; media: MediaRule[] };

export const SALES_CHANNEL_RULES: AdvertiserRule[] = [
  {
    advertiser: '땡큐파머스',
    media: [
      // 구글(유튜브 포함)은 전부 자사몰입니다.
      { channels: ['google', 'youtube'], fixed: 'own' },
      // 메타만 자사몰/스마트스토어로 나뉩니다: 이름에 TYF가 있으면 자사몰, 없으면 스마트스토어.
      // 스마트스토어 캠페인에 "SS_"를 붙이면 TYF보다 먼저 스마트스토어로 잡습니다.
      {
        channels: ['meta', 'facebook', 'instagram'],
        rules: [
          { channel: 'smartstore', prefix: 'SS_' },
          { channel: 'smartstore', contains: '_SS_' },
          { channel: 'own', contains: 'TYF' },
        ],
        fallback: 'smartstore',
      },
    ],
  },
];

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

export function salesChannelRuleFor(advertiserName?: string | null): AdvertiserRule | null {
  if (!advertiserName) return null;
  const n = norm(advertiserName);
  return SALES_CHANNEL_RULES.find(r => n.includes(norm(r.advertiser))) || null;
}

/** 판매처를 돌려줍니다. 광고주나 매체에 규칙이 없으면 null(미구분). */
export function salesChannelOf(campaignName: string, advertiserName: string | null | undefined, channel: string): SalesChannel | null {
  const rule = salesChannelRuleFor(advertiserName);
  if (!rule) return null;
  const ch = (channel || '').toLowerCase();
  const media = rule.media.find(m => m.channels.some(c => ch.startsWith(c)));
  if (!media) return null;
  if (media.fixed) return media.fixed;
  const name = (campaignName || '').toLowerCase();
  for (const r of media.rules || []) {
    if (r.prefix && name.startsWith(r.prefix.toLowerCase())) return r.channel;
    if (r.contains && name.includes(r.contains.toLowerCase())) return r.channel;
  }
  return media.fallback ?? null;
}
