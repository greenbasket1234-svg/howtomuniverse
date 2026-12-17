import { describe, expect, it } from 'vitest';
import { parseKeywordLines, normalizeNaverCreatePlan, planHash, offLevelOf, executeNaverCreatePlan, normalizeBid, sameSite } from '../../lib/naverCampaignCreate.mjs';

const channels = [{ id: 'bsn-1', name: '땡큐파머스', url: 'https://www.thankyoufarmers.com' }];
const campaigns = [{ id: 'cmp-1', name: '기존 캠페인', on: true }];
const adgroups = [{ id: 'grp-1', name: '기존 그룹', on: true, campaignId: 'cmp-1', bidAmt: 300, channelId: 'bsn-1' }];

const newCampaignInput = {
  mode: 'new-campaign', campaignName: '겨울 사과', dailyBudget: '30,000', adgroupName: '사과 선물', groupBid: '200', channelId: 'bsn-1',
  keywords: '사과선물\n부사 사과\t500\n사과선물\n너무너무너무너무너무너무너무너무너무너무너무긴키워드입니다', adType: 'text',
  headline: '땡큐파머스 사과', description: '산지에서 바로 보내는 꿀사과, 오늘 주문하면 내일 도착', landingUrl: 'https://www.thankyoufarmers.com/apple',
};

/** 가짜 네이버: 받은 요청을 기록하고, 설정한 대로 응답합니다. */
function fakeNaver(opts: { campaignLock?: boolean; lockFails?: boolean; keywordFail?: (kw: string) => boolean; status5xx?: boolean } = {}) {
  const calls: { method: string; uri: string; params: any; body: any }[] = [];
  let n = 0;
  const request = async (method: string, uri: string, params: any, body: any) => {
    calls.push({ method, uri, params, body });
    if (method === 'POST' && uri === '/ncc/campaigns') return { nccCampaignId: 'cmp-new', userLock: opts.campaignLock ?? true };
    if (method === 'PUT' && uri.startsWith('/ncc/campaigns/')) { if (opts.lockFails) throw new Error('lock fail'); return { userLock: true }; }
    if (method === 'POST' && uri === '/ncc/adgroups') return { nccAdgroupId: 'grp-new', userLock: body.userLock === true };
    if (method === 'POST' && uri === '/ncc/keywords') {
      if (opts.status5xx) throw Object.assign(new Error('server'), { httpStatus: 500 });
      if (opts.keywordFail && body.some((k: any) => opts.keywordFail!(k.keyword))) throw Object.assign(new Error('금지 키워드'), { httpStatus: 400 });
      return body.map((k: any) => ({ nccKeywordId: `kw-${++n}`, keyword: k.keyword, userLock: k.userLock === true }));
    }
    if (method === 'PUT' && uri === '/ncc/keywords') return body;
    if (method === 'POST' && uri === '/ncc/ads') return { nccAdId: 'ad-1', userLock: body.userLock === true };
    if (method === 'PUT' && uri.startsWith('/ncc/ads/')) return { userLock: true };
    throw new Error(`unexpected ${method} ${uri}`);
  };
  return { calls, api: { customerId: '123', request } };
}

describe('네이버 키워드 붙여넣기', () => {
  it('한 줄 하나, 시트 두 칸(키워드·입찰가), 겹침·긴 키워드를 나눈다', () => {
    const r = parseKeywordLines('사과\n배\t1,200\n사과\n귤, 한라봉\n' + '가'.repeat(26));
    expect(parseKeywordLines('딸기, 1,500').keywords).toEqual([{ keyword: '딸기', bidAmt: 1500 }]);
    expect(parseKeywordLines('딸기,500').keywords).toEqual([{ keyword: '딸기', bidAmt: 500 }]);
    expect(r.keywords).toEqual([{ keyword: '사과', bidAmt: null }, { keyword: '배', bidAmt: 1200 }, { keyword: '귤', bidAmt: null }, { keyword: '한라봉', bidAmt: null }]);
    expect(r.duplicates).toEqual(['사과']);
    expect(r.invalid).toHaveLength(1);
  });
  it('입찰가는 70~100,000원, 10원 단위', () => {
    expect(normalizeBid('65')).toBeNull();
    expect(normalizeBid('123')).toBe(120);
    expect(normalizeBid('100,010')).toBeNull();
    expect(normalizeBid('99,996')).toBe(100000);
  });
  it('연결 주소는 사이트와 같은 도메인이어야 한다', () => {
    expect(sameSite('https://m.example.com/a', 'https://www.example.com')).toBe(true);
    expect(sameSite('https://other.com', 'https://www.example.com')).toBe(false);
  });
});

describe('네이버 캠페인 만들기 검사', () => {
  it('새 캠페인 입력을 정리하고 캠페인을 OFF 단계로 둔다', () => {
    const { plan, errors, warnings } = normalizeNaverCreatePlan(newCampaignInput, { channels, campaigns });
    expect(errors).toEqual([]);
    expect(plan!.campaign).toMatchObject({ isNew: true, name: '겨울 사과', dailyBudget: 30000 });
    expect(plan!.keywords.map((k: any) => k.keyword)).toEqual(['사과선물', '부사 사과']);
    expect(offLevelOf(plan)).toBe('campaign');
    expect(warnings.join(' ')).toContain('1개는 빼고');
  });
  it('이름 겹침·예산·소재 글자 수·다른 도메인을 막는다', () => {
    const { plan, errors } = normalizeNaverCreatePlan({ ...newCampaignInput, campaignName: '기존 캠페인', dailyBudget: '30', headline: '열여섯글자가넘는아주긴제목입니다아', landingUrl: 'https://other.com' }, { channels, campaigns });
    expect(plan).toBeNull();
    expect(errors.join('|')).toMatch(/이미 있어요/);
    expect(errors.join('|')).toMatch(/하루 예산/);
    expect(errors.join('|')).toMatch(/15자까지/);
    expect(errors.join('|')).toMatch(/같은 도메인/);
  });
  it('기존 그룹에 추가할 때 이미 있는 키워드는 뺀다', () => {
    const { plan } = normalizeNaverCreatePlan({ mode: 'add-to-adgroup', campaignId: 'cmp-1', adgroupId: 'grp-1', keywords: '사과\n배' }, { channels, campaigns, adgroups, existingKeywords: ['사 과'] });
    expect(plan!.keywords.map((k: any) => k.keyword)).toEqual(['배']);
    expect(offLevelOf(plan)).toBe('items');
  });
  it('반응형 소재는 제목 3개 이상, 설명 20~45자', () => {
    const { errors } = normalizeNaverCreatePlan({ ...newCampaignInput, adType: 'rsa', headlines: '하나\n둘', descriptions: '짧아요\n이 설명은 스무 글자를 넘는 충분히 긴 설명입니다' }, { channels, campaigns });
    expect(errors.join('|')).toMatch(/3~15개/);
    expect(errors.join('|')).toMatch(/20~45자/);
  });
  it('미리보기 확인 값은 내용이 바뀌면 달라진다', () => {
    const a = normalizeNaverCreatePlan(newCampaignInput, { channels, campaigns }).plan;
    const b = normalizeNaverCreatePlan({ ...newCampaignInput, dailyBudget: '40000' }, { channels, campaigns }).plan;
    expect(planHash(a)).not.toBe(planHash(b));
    expect(planHash(a)).toBe(planHash(normalizeNaverCreatePlan(newCampaignInput, { channels, campaigns }).plan));
  });
});

describe('네이버 캠페인 만들기 실행', () => {
  it('새 캠페인은 OFF로 만들고 그 아래 그룹·키워드·소재를 만든다', async () => {
    const plan = normalizeNaverCreatePlan(newCampaignInput, { channels, campaigns }).plan!;
    const { api, calls } = fakeNaver();
    const r = await executeNaverCreatePlan(plan, api);
    expect(r.ok).toBe(true);
    expect(calls[0].body).toMatchObject({ campaignTp: 'WEB_SITE', userLock: true, useDailyBudget: true, dailyBudget: 30000 });
    expect(calls.map(c => `${c.method} ${c.uri}`)).toEqual(['POST /ncc/campaigns', 'POST /ncc/adgroups', 'POST /ncc/keywords', 'POST /ncc/ads']);
    expect(calls[1].body).toMatchObject({ nccCampaignId: 'cmp-new', pcChannelId: 'bsn-1', bidAmt: 200 });
    expect(calls[2].body[1]).toMatchObject({ keyword: '부사 사과', bidAmt: 500, useGroupBidAmt: false });
    expect(calls[3].body).toMatchObject({ type: 'TEXT_45', ad: { headline: '땡큐파머스 사과' } });
    expect(r.created).toMatchObject({ campaignId: 'cmp-new', adgroupId: 'grp-new', adId: 'ad-1' });
  });
  it('캠페인이 OFF로 확인되지 않으면 아래 단계를 만들지 않는다', async () => {
    const plan = normalizeNaverCreatePlan(newCampaignInput, { channels, campaigns }).plan!;
    const { api, calls } = fakeNaver({ campaignLock: false, lockFails: true });
    const r = await executeNaverCreatePlan(plan, api);
    expect(r.ok).toBe(false);
    expect(r.stoppedAt).toBe('campaign');
    expect(calls.some(c => c.uri === '/ncc/adgroups')).toBe(false);
  });
  it('응답이 OFF가 아니면 OFF로 바꾼 뒤에 계속한다', async () => {
    const plan = normalizeNaverCreatePlan(newCampaignInput, { channels, campaigns }).plan!;
    const { api, calls } = fakeNaver({ campaignLock: false });
    const r = await executeNaverCreatePlan(plan, api);
    expect(r.ok).toBe(true);
    expect(calls[1]).toMatchObject({ method: 'PUT', uri: '/ncc/campaigns/cmp-new', body: { userLock: true } });
  });
  it('기존 캠페인에 새 그룹이면 그룹을 OFF로 만든다', async () => {
    const plan = normalizeNaverCreatePlan({ ...newCampaignInput, mode: 'new-adgroup', campaignId: 'cmp-1' }, { channels, campaigns, adgroups }).plan!;
    const { api, calls } = fakeNaver();
    await executeNaverCreatePlan(plan, api);
    expect(calls[0]).toMatchObject({ uri: '/ncc/adgroups', body: { nccCampaignId: 'cmp-1', userLock: true } });
    expect(calls[1].body[0].userLock).toBeUndefined();
  });
  it('기존 그룹에 더하면 키워드·소재 각각을 OFF로 만든다', async () => {
    const plan = normalizeNaverCreatePlan({ mode: 'add-to-adgroup', campaignId: 'cmp-1', adgroupId: 'grp-1', keywords: '배', adType: 'text', headline: '배 선물', description: '아삭한 배 선물세트를 산지에서 보내 드려요' }, { channels, campaigns, adgroups }).plan!;
    const { api, calls } = fakeNaver();
    const r = await executeNaverCreatePlan(plan, api);
    expect(r.ok).toBe(true);
    expect(calls[0].body[0].userLock).toBe(true);
    expect(calls.find(c => c.uri === '/ncc/ads')!.body.userLock).toBe(true);
  });
  it('묶음이 거절되면 하나씩 보내서 나머지는 만들고, 5xx면 다시 보내지 않는다', async () => {
    const plan = normalizeNaverCreatePlan({ mode: 'add-to-adgroup', campaignId: 'cmp-1', adgroupId: 'grp-1', keywords: '배\n금지어\n귤' }, { channels, campaigns, adgroups }).plan!;
    const a = fakeNaver({ keywordFail: kw => kw === '금지어' });
    const r = await executeNaverCreatePlan(plan, a.api);
    expect(r.created.keywordIds).toHaveLength(2);
    expect(r.failedKeywords.map(f => f.keyword)).toEqual(['금지어']);
    const b = fakeNaver({ status5xx: true });
    const r2 = await executeNaverCreatePlan(plan, b.api);
    expect(b.calls.filter(c => c.uri === '/ncc/keywords')).toHaveLength(1);
    expect(r2.failedKeywords).toHaveLength(3);
  });
});
