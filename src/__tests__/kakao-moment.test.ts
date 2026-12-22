import { describe, expect, it } from 'vitest';
import {
  toKakaoDate, kstDate, splitDateRange, kakaoSyncPlan, mapKakaoMetrics, parseKakaoReportRows, mergeRows,
  kakaoEntityStatus, normalizeKakaoAdAccountId, buildKakaoAuthorizeUrl, kakaoTokenRequestBody,
  signKakaoState, verifyKakaoState, momentAccountsFromTokenInfo, activeCampaignIds, chunkList, splitMessageCost,
  buildMessageReportRequests, parseMessageConversions, attachMessageConversions,
} from '../../lib/kakaoMoment.mjs';

describe('카카오모먼트 날짜', () => {
  it('한국시간 기준으로 오늘·어제를 셉니다', () => {
    const now = new Date('2026-12-17T16:30:00Z'); // 한국 12-18 01:30
    expect(kstDate(now)).toBe('2026-12-18');
    expect(kstDate(now, -1)).toBe('2026-12-17');
    expect(toKakaoDate('2026-12-18')).toBe('20261218');
  });

  it('보고서는 31일씩 나눠 요청합니다', () => {
    const parts = splitDateRange('2026-09-01', '2026-12-16');
    expect(parts[0]).toEqual({ since: '2026-09-01', until: '2026-10-01' });
    expect(parts.at(-1)?.until).toBe('2026-12-16');
    expect(parts.every(p => p.since <= p.until)).toBe(true);
  });

  it('days=0은 어제만, days=1은 오늘만, 그 밖은 어제까지 + 오늘', () => {
    const now = new Date('2026-12-17T03:00:00Z'); // 한국 12-17 12:00
    expect(kakaoSyncPlan(0, now)).toMatchObject({ range: { since: '2026-12-16', until: '2026-12-16' }, includeToday: false });
    expect(kakaoSyncPlan(1, now)).toMatchObject({ range: null, includeToday: true, today: '2026-12-17' });
    const p = kakaoSyncPlan(3, now);
    expect(p.range).toEqual({ since: '2026-12-15', until: '2026-12-16' });
    expect(p.includeToday).toBe(true);
    const long = kakaoSyncPlan(200, now);
    expect(long.detailRange?.since).toBe(kstDate(now, -89));
  });
});

describe('카카오모먼트 보고서 읽기', () => {
  const body = {
    code: 0,
    data: [
      { start: '2026-12-15', end: '2026-12-15', dimensions: { campaign_id: 11 }, metrics: { imp: 1000, click: 30, cost: 15000, conv_purchase_7d: 2, conv_purchase_p_7d: 59000, conv_participation_7d: 1, conv_signup_7d: 2 } },
      { start: '2026-12-15', end: '2026-12-15', dimensions: { campaign_id: 11 }, metrics: { imp: 10, click: 1, cost: 500 } },
      { start: '2026-12-16', end: '2026-12-16', dimensions: {}, metrics: {} },
    ],
  };
  it('지표를 공통 필드로 바꾸고 빈 줄은 건너뜁니다', () => {
    const rows = parseKakaoReportRows(body, 'campaign');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: '2026-12-15', id: '11', impressions: 1000, clicks: 30, spend: 15000, purchases: 2, revenue: 59000, dbCount: 3 });
    const merged = mergeRows(rows);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ impressions: 1010, clicks: 31, spend: 15500 });
  });
  it('오늘 보고서는 날짜 대신 넘긴 날짜를 씁니다', () => {
    const rows = parseKakaoReportRows({ data: [{ dimensions: { ad_account_id: 5 }, metrics: { imp: 3, click: 0, cost: 0 } }] }, 'account', '2026-12-17');
    expect(rows[0]).toMatchObject({ date: '2026-12-17', impressions: 3 });
  });
  it('지표가 없으면 0으로 둡니다', () => {
    expect(mapKakaoMetrics(undefined)).toMatchObject({ impressions: 0, clicks: 0, spend: 0, purchases: 0, revenue: 0 });
  });
  it('성과가 있던 캠페인만 소재 수집 대상으로 고릅니다', () => {
    const rows = [
      { date: '2026-12-15', id: '1', impressions: 0, spend: 0 },
      { date: '2026-12-15', id: '2', impressions: 10, spend: 0 },
      { date: '2026-09-01', id: '3', impressions: 99, spend: 100 },
    ];
    expect(activeCampaignIds(rows, '2026-12-01')).toEqual(['2']);
  });
});

describe('카카오모먼트 상태·계정', () => {
  it('상태 값을 다른 매체와 같은 on/off로 맞춥니다', () => {
    expect(kakaoEntityStatus({ config: 'ON', systemConfig: 'OFF' })).toBe('on');
    expect(kakaoEntityStatus({ config: 'OFF' })).toBe('off');
    expect(kakaoEntityStatus({ config: 'DEL' })).toBe('off');
    expect(kakaoEntityStatus({})).toBe('unknown');
  });
  it('광고계정 ID는 숫자만 받습니다', () => {
    expect(normalizeKakaoAdAccountId(' 12345 ')).toBe('12345');
    expect(normalizeKakaoAdAccountId('abc')).toBeNull();
  });
  it('토큰 정보에서 모먼트 광고계정 목록을 꺼냅니다', () => {
    expect(momentAccountsFromTokenInfo({ biz_agreements: [{ group: 'moment', scope: ['moment_management'], ad_account_ids: ['1', '2'] }] })).toEqual({ scopes: ['moment_management'], adAccountIds: ['1', '2'] });
    expect(momentAccountsFromTokenInfo(null)).toEqual({ scopes: [], adAccountIds: [] });
  });
  it('묶음으로 나눕니다', () => {
    expect(chunkList([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe('카카오 비즈니스 로그인', () => {
  it('로그인 주소에 모먼트 권한과 resource_ids를 넣습니다', () => {
    const url = new URL(buildKakaoAuthorizeUrl({ clientId: 'abc', redirectUri: 'https://app.howtom.co.kr/api/integrations/kakao-moment/callback', scope: 'moment_management', state: 's1' }));
    expect(url.origin + url.pathname).toBe('https://kauth.kakao.com/oauth/business/authorize');
    expect(url.searchParams.get('scope')).toBe('moment_management');
    expect(url.searchParams.get('resource_ids')).toBe('moment:*');
    expect(url.searchParams.get('state')).toBe('s1');
  });
  it('토큰 요청 본문에 시크릿이 있을 때만 넣습니다', () => {
    const withSecret = new URLSearchParams(kakaoTokenRequestBody({ clientId: 'a', clientSecret: 'b', redirectUri: 'r', code: 'c' }));
    expect(withSecret.get('grant_type')).toBe('authorization_code');
    expect(withSecret.get('client_secret')).toBe('b');
    const noSecret = new URLSearchParams(kakaoTokenRequestBody({ clientId: 'a', clientSecret: '', redirectUri: 'r', code: 'c' }));
    expect(noSecret.has('client_secret')).toBe(false);
  });
  it('state는 서명·만료를 확인합니다', () => {
    const now = Date.now();
    const s = signKakaoState({ tenantId: 't1', userId: 'u1' }, 'secret', now);
    expect(verifyKakaoState(s, 'secret', now + 1000)).toMatchObject({ tenantId: 't1', userId: 'u1' });
    expect(verifyKakaoState(s, 'other', now + 1000)).toBeNull();
    expect(verifyKakaoState(s, 'secret', now + 11 * 60 * 1000)).toBeNull();
    expect(verifyKakaoState(s.slice(0, -2) + 'xx', 'secret', now)).toBeNull();
    expect(verifyKakaoState('', 'secret', now)).toBeNull();
  });
});

describe('카카오모먼트 켜기·끄기', () => {
  it('캠페인·광고그룹 요청을 만듭니다', async () => {
    const { kakaoOnOffRequest } = await import('../../lib/kakaoMoment.mjs');
    expect(kakaoOnOffRequest('campaign', '5678', 'on')).toEqual({ path: '/openapi/v4/campaigns/onOff', bodyText: '{"id":5678,"config":"ON"}' });
    expect(kakaoOnOffRequest('adset', 91, 'off')).toEqual({ path: '/openapi/v4/adGroups/onOff', bodyText: '{"id":91,"config":"OFF"}' });
    expect(() => kakaoOnOffRequest('creative', '1', 'on')).toThrow();
    expect(() => kakaoOnOffRequest('campaign', '12a', 'on')).toThrow();
    expect(() => kakaoOnOffRequest('campaign', '1', 'pause')).toThrow();
  });

  it('목록 상태: 끈 것은 off, 카카오가 멈춘 것은 review', async () => {
    const { kakaoCampaignListStatus } = await import('../../lib/kakaoMoment.mjs');
    expect(kakaoCampaignListStatus({ config: 'ON', systemConfig: 'ON' })).toBe('on');
    expect(kakaoCampaignListStatus({ config: 'ON' })).toBe('on');
    expect(kakaoCampaignListStatus({ config: 'ON', systemConfig: 'ADMIN_STOP' })).toBe('review');
    expect(kakaoCampaignListStatus({ config: 'OFF', systemConfig: 'ON' })).toBe('off');
  });

  it('오류 메시지에 카카오의 자세한 이유를 넣습니다', async () => {
    const { kakaoErrorMessage } = await import('../../lib/kakaoMoment.mjs');
    expect(kakaoErrorMessage(400, { code: -813, msg: 'KakaoMomentException', extras: { detailCode: 31001, detailMsg: '캠페인이 존재하지 않습니다.' } })).toContain('캠페인이 존재하지 않습니다.');
  });
});

describe('카카오 메시지광고', () => {
  it('채널 프로필과 메시지 목록을 읽습니다', async () => {
    const { normalizeKakaoChannelProfiles, normalizeKakaoMessageAd, dedupeMessageAds, summarizeMessageAds } = await import('../../lib/kakaoMoment.mjs');
    expect(normalizeKakaoChannelProfiles([{ id: '_ZQxd', name: '땡큐파머스' }, { id: '_ZQxd', name: '중복' }, { name: 'x' }])).toEqual([{ id: '_ZQxd', name: '땡큐파머스' }]);
    const profile = { id: '_ZQxd', name: '땡큐파머스' };
    const row = normalizeKakaoMessageAd({ messageAdId: 77, name: '연말 특가', status: 'FINISHED', sendingReservation: { date: '2026-12-18 10:00' }, metrics: { cost: 178820, msg_send: 8941, msg_send_fail: 3, msg_open: 4894, msg_click: 175 } }, profile);
    expect(row).toMatchObject({ messageAdId: '77', sendDate: '2026-12-18', sendAt: '2026-12-18 10:00', cost: 178820, msgSend: 8941, msgOpen: 4894, msgClick: 175, channelName: '땡큐파머스' });
    expect(normalizeKakaoMessageAd({ messageAdId: 1, status: 'DRAFT', metrics: null })).toBeNull();
    expect(normalizeKakaoMessageAd({ messageAdId: 2, status: 'READY', metrics: null, createdDate: '2026-12-20T01:00:00' })).toMatchObject({ sendDate: '2026-12-20', cost: 0 });
    expect(dedupeMessageAds([row, { ...row, channelName: '다른 채널' }])).toHaveLength(1);
    const t = summarizeMessageAds([row]);
    expect(t.openRate.toFixed(3)).toBe('54.737');
    expect(t.clickRate.toFixed(3)).toBe('3.576');
  });
});

describe('메시지 비용 행을 메시지별로 나누기', () => {
  it('보고서 비용을 넘지 않게 나누고 남은 몫을 돌려줍니다', async () => {
    const { splitMessageCost, assignMessagesToRows } = await import('../../lib/kakaoMoment.mjs');
    expect(splitMessageCost(178820, [{ messageAdId: '7', name: '돼지국밥', cost: 178820, msgClick: 152 }])).toEqual({ rows: [{ campaignId: 'msg:7', name: '카카오 메시지: 돼지국밥', spend: 178820, clicks: 152, purchases: 0, revenue: 0, dbCount: 0 }], leftover: 0 });
    expect(splitMessageCost(1000, [{ messageAdId: '1', cost: 600 }]).leftover).toBe(400);
    const over = splitMessageCost(100, [{ messageAdId: '1', cost: 100 }, { messageAdId: '2', cost: 100 }]);
    expect(over.rows.reduce((s, r) => s + r.spend, 0)).toBe(100);
    const rows = [{ campaignId: 'a', spend: 500 }, { campaignId: 'b', spend: 300 }];
    const m = assignMessagesToRows([{ messageAdId: '1', cost: 300 }, { messageAdId: '2', cost: 9 }], rows);
    expect(m.get('b')!.map((x: any) => x.messageAdId)).toEqual(['1']);
    expect(m.get('a')!.map((x: any) => x.messageAdId)).toEqual(['2']);
  });
});

describe('카카오 메시지광고 구매·구매금액', () => {
  const msgs = [
    { messageAdId: '9', channelProfileId: 'p1', sendDate: '2026-12-22', cost: 153640, msgClick: 40 },
    { messageAdId: '8', channelProfileId: 'p1', sendDate: '2026-12-20', cost: 1000, msgClick: 1 },
    { messageAdId: '7', channelProfileId: 'p2', sendDate: '2026-12-21', cost: 500, msgClick: 0 },
    { messageAdId: '6', channelProfileId: 'p1', sendDate: '2026-12-25', cost: 0, msgClick: 0 }, // 발송 예정
  ];
  it('채널마다 발송일부터 오늘까지 메시지별 보고서를 묻습니다', () => {
    const reqs = buildMessageReportRequests(msgs, '2026-12-23');
    expect(reqs).toHaveLength(2);
    const p1 = reqs.find(r => r.profileId === 'p1')!;
    expect(p1.body).toEqual({ messageAdIds: ['8', '9'], start: '2026-12-20', end: '2026-12-23', dimension: 'MESSAGE_AD', metricsGroup: ['PIXEL_SDK_CONVERSION'] });
  });
  it('보고서의 7일 구매·구매금액을 메시지별로 더합니다', () => {
    const map = parseMessageConversions({ data: [
      { start: '2026-12-22', end: '2026-12-22', dimensions: { message_ad_id: 9 }, metrics: { conv_purchase_7d: 3, conv_purchase_p_7d: 120000, conv_purchase_1d: 2, conv_purchase_p_1d: 80000 } },
      { start: '2026-12-23', end: '2026-12-23', dimensions: { message_ad_id: 9 }, metrics: { conv_purchase_7d: 1, conv_purchase_p_7d: 30000 } },
      { dimensions: { message_ad_id: 8 }, metrics: {} },
    ] });
    expect(map.get('9')).toMatchObject({ purchases: 4, revenue: 150000 });
    expect(map.has('8')).toBe(false);
  });
  it('읽은 채널의 빠진 메시지는 0, 못 읽은 채널은 모름으로 둡니다', () => {
    const rows = attachMessageConversions(msgs, new Map([['9', { purchases: 4, revenue: 150000, dbCount: 0, completeRegistration: 0, addToCart: 0 }]]), new Set(['p1']));
    expect(rows[0]).toMatchObject({ revenue: 150000, conversionsKnown: true });
    expect(rows[1]).toMatchObject({ revenue: 0, conversionsKnown: true });
    expect(rows[2]).toMatchObject({ conversionsKnown: false });
  });
  it('비용을 나눌 때 메시지 구매금액도 그 메시지 줄로 갑니다', () => {
    const split = splitMessageCost(153640, [{ messageAdId: '9', name: '크리스마스특가', cost: 153640, msgClick: 40, purchases: 4, revenue: 150000 }]);
    expect(split.rows[0]).toMatchObject({ campaignId: 'msg:9', spend: 153640, clicks: 40, purchases: 4, revenue: 150000 });
    expect(split.leftover).toBe(0);
  });
});
