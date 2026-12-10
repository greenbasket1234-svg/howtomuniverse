/**
 * 캠페인명으로 판매처(자사몰/스마트스토어)를 나눕니다.
 *
 * 광고주마다 규칙을 따로 둡니다. 규칙이 없는 광고주의 캠페인은 판매처 "미구분"으로 보입니다.
 * 규칙을 바꾸거나 광고주를 추가하려면 아래 SALES_CHANNEL_RULES만 고치면 됩니다.
 *  - advertiser: 광고주 이름(띄어쓰기·대소문자 무시, 일부만 맞아도 됨)
 *  - rules: 위에서부터 차례로 확인해서 처음 맞는 판매처로 정합니다(대소문자 무시).
 *      contains: 캠페인명 어디든 들어 있으면 / prefix: 캠페인명이 이걸로 시작하면
 *  - fallback: 어떤 규칙에도 안 맞을 때의 판매처
 */
export type SalesChannel = 'own' | 'smartstore';
export const SALES_CHANNEL_LABEL: Record<SalesChannel, string> = { own: '자사몰', smartstore: '스마트스토어' };
export const SALES_CHANNELS: SalesChannel[] = ['own', 'smartstore'];

type MatchRule = { channel: SalesChannel; contains?: string; prefix?: string };
type AdvertiserRule = { advertiser: string; rules: MatchRule[]; fallback: SalesChannel };

export const SALES_CHANNEL_RULES: AdvertiserRule[] = [
  {
    advertiser: '땡큐파머스',
    rules: [
      // 스마트스토어 캠페인에 "SS_"를 붙이면 TYF보다 먼저 스마트스토어로 잡습니다.
      { channel: 'smartstore', prefix: 'SS_' },
      { channel: 'smartstore', contains: '_SS_' },
      { channel: 'own', contains: 'TYF' },
    ],
    fallback: 'smartstore',
  },
];

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

export function salesChannelRuleFor(advertiserName?: string | null): AdvertiserRule | null {
  if (!advertiserName) return null;
  const n = norm(advertiserName);
  return SALES_CHANNEL_RULES.find(r => n.includes(norm(r.advertiser))) || null;
}

/** 판매처를 돌려줍니다. 광고주에 규칙이 없으면 null(미구분). */
export function salesChannelOf(campaignName: string, advertiserName?: string | null): SalesChannel | null {
  const rule = salesChannelRuleFor(advertiserName);
  if (!rule) return null;
  const name = (campaignName || '').toLowerCase();
  for (const r of rule.rules) {
    if (r.prefix && name.startsWith(r.prefix.toLowerCase())) return r.channel;
    if (r.contains && name.includes(r.contains.toLowerCase())) return r.channel;
  }
  return rule.fallback;
}
