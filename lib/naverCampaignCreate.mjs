/**
 * 네이버 검색광고(파워링크) 캠페인 만들기.
 *
 * 캠페인 관리 > "캠페인 만들기"에서 쓰입니다. 화면에서 입력한 내용을 여기서 검사·정리해
 * 미리보기로 보여주고, 사람이 확인한 뒤에만 실제 네이버 계정에 만듭니다.
 *
 * 돈이 나가지 않게 하는 규칙(서버가 강제합니다. 화면 값으로 바꿀 수 없습니다):
 * - 새로 만드는 것 중 가장 위 단계는 항상 OFF(userLock=true)로 만듭니다.
 *   새 캠페인이면 캠페인을, 기존 캠페인에 새 그룹이면 그룹을, 기존 그룹에 더하면 키워드·소재 각각을 OFF로 둡니다.
 * - OFF로 만들어졌는지 네이버 응답으로 다시 확인하고, 아니면 바로 OFF로 바꿉니다. 그래도 OFF가 확인되지 않으면
 *   그 아래 단계는 만들지 않고 멈춥니다.
 * - 생성(POST) 요청은 같은 내용이 두 번 만들어지지 않도록, 처리되지 않은 것이 확실한 요청 수 초과(429·11001)만 다시 보냅니다.
 */
import { createHash } from 'node:crypto';

export const NAVER_CREATE_ACTION = 'naver_campaign_create';
export const NAVER_CREATE_MODES = ['new-campaign', 'new-adgroup', 'add-to-adgroup'];
export const KEYWORDS_PER_REQUEST = 100; // 네이버 키워드 등록 API 한 번에 최대 100개
export const MAX_KEYWORDS = 1000;
export const BID_MIN = 70;
export const BID_MAX = 100000;
export const BUDGET_MIN = 50;
export const BUDGET_MAX = 1000000000;
export const KEYWORD_MAX_LENGTH = 25;
export const HEADLINE_MAX = 15;
export const DESCRIPTION_MAX = 45;
export const RSA_DESCRIPTION_MIN = 20;
export const RSA_HEADLINES = [3, 15];
export const RSA_DESCRIPTIONS = [2, 4];
export const NAME_MAX = 50;

const KEYWORD_CHARS = /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 #.&+\-]+$/;

const text = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const keywordKey = kw => kw.replace(/\s+/g, '').toLowerCase();

/** 입찰가: 70~100,000원, 10원 단위(네이버 규칙). 맞지 않으면 null */
export function normalizeBid(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(String(value).replace(/[,원\s]/g, ''));
  if (!Number.isFinite(n)) return null;
  if (n < BID_MIN || n > BID_MAX) return null;
  const rounded = Math.round(n / 10) * 10;
  return rounded;
}

/**
 * 붙여넣은 키워드를 나눕니다. 한 줄에 하나씩, 또는 시트에서 복사한 두 칸(키워드, 입찰가).
 * "키워드,입찰가" / "키워드<탭>입찰가"면 입찰가로 보고, 그 밖의 쉼표·탭은 키워드 여러 개로 봅니다.
 * @returns {{ keywords: {keyword:string,bidAmt:number|null}[], invalid: {text:string,reason:string}[], duplicates: string[] }}
 */
export function parseKeywordLines(input) {
  const keywords = [];
  const invalid = [];
  const duplicates = [];
  const seen = new Set();
  const lines = String(input ?? '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // 시트에서 복사하면 칸이 탭으로 나뉩니다. 탭이 있으면 탭으로만 나눠서 "1,200" 같은 입찰가가 쪼개지지 않게 합니다.
    const parts = (line.includes('\t') ? line.split('\t') : line.split(',')).map(p => p.trim()).filter(Boolean);
    const withBid = line.includes('\t') ? null : line.match(/^([^,]+?)\s*,\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원?$/);
    let entries;
    if (withBid || (parts.length === 2 && /^[\d,.\s원]+$/.test(parts[1]))) {
      const [kwText, bidText] = withBid ? [withBid[1], withBid[2]] : parts;
      const bid = normalizeBid(bidText);
      if (bid === null) { invalid.push({ text: line, reason: `입찰가는 ${BID_MIN}~${BID_MAX.toLocaleString('en-US')}원이어야 해요` }); continue; }
      entries = [{ keyword: kwText, bidAmt: bid }];
    } else {
      entries = parts.filter(p => !/^[\d,.\s원]+$/.test(p)).map(p => ({ keyword: p, bidAmt: null }));
    }
    for (const entry of entries) {
      const kw = text(entry.keyword, 100);
      if (!kw) continue;
      if (kw.replace(/\s/g, '').length > KEYWORD_MAX_LENGTH) { invalid.push({ text: kw, reason: `${KEYWORD_MAX_LENGTH}자를 넘어요` }); continue; }
      if (!KEYWORD_CHARS.test(kw)) { invalid.push({ text: kw, reason: '쓸 수 없는 글자가 있어요 (한글·영문·숫자·# . & - + 만 가능)' }); continue; }
      const key = keywordKey(kw);
      if (seen.has(key)) { duplicates.push(kw); continue; }
      seen.add(key);
      keywords.push({ keyword: kw, bidAmt: entry.bidAmt });
    }
  }
  return { keywords, invalid, duplicates };
}

function lines(input) {
  return String(input ?? '').split(/\r?\n/).map(l => text(l, 200)).filter(Boolean);
}

/** http(s) 주소만 받습니다. */
export function normalizeUrl(value) {
  const raw = text(value, 1000);
  if (!raw) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) return '';
    return u.toString();
  } catch {
    return '';
  }
}

const bareHost = host => String(host || '').toLowerCase().replace(/^www\.|^m\./, '');
/** 연결 주소가 사이트(비즈채널)와 같은 도메인인지(네이버는 다른 도메인 소재를 반려합니다). */
export function sameSite(url, siteUrl) {
  try {
    const a = bareHost(new URL(url).hostname);
    const b = bareHost(new URL(siteUrl).hostname);
    return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
  } catch {
    return false;
  }
}

/**
 * 화면 입력을 검사·정리합니다. 네이버에는 아무것도 보내지 않습니다.
 * @param {object} input 화면에서 보낸 값
 * @param {{ channels?: {id:string,name:string,url:string}[], campaigns?: {id:string,name:string,on:boolean}[], adgroups?: {id:string,name:string,on:boolean,campaignId:string}[], existingKeywords?: string[] }} context 네이버에서 읽어 온 값
 * @returns {{ plan: object|null, errors: string[], warnings: string[] }}
 */
export function normalizeNaverCreatePlan(input = {}, context = {}) {
  const errors = [];
  const warnings = [];
  const mode = NAVER_CREATE_MODES.includes(input.mode) ? input.mode : '';
  if (!mode) errors.push('만들 방법을 골라 주세요.');
  const channels = context.channels || [];
  const plan = { mode, campaign: null, adgroup: null, keywords: [], ad: null };

  if (mode === 'new-campaign') {
    const name = text(input.campaignName, NAME_MAX);
    const budget = Number(String(input.dailyBudget ?? '').replace(/[,원\s]/g, ''));
    if (!name) errors.push('캠페인 이름을 입력해 주세요.');
    if (name && (context.campaigns || []).some(c => c.name === name)) errors.push(`같은 이름의 캠페인 "${name}"이 이미 있어요.`);
    if (!Number.isFinite(budget) || budget < BUDGET_MIN || budget > BUDGET_MAX) errors.push(`하루 예산은 ${BUDGET_MIN}원 이상으로 입력해 주세요.`);
    else if (budget % 10 !== 0) errors.push('하루 예산은 10원 단위로 입력해 주세요.');
    plan.campaign = { isNew: true, name, dailyBudget: Number.isFinite(budget) ? budget : 0 };
  } else if (mode === 'new-adgroup' || mode === 'add-to-adgroup') {
    const id = text(input.campaignId, 120);
    const found = (context.campaigns || []).find(c => c.id === id);
    if (!found) errors.push('캠페인을 골라 주세요.');
    plan.campaign = { isNew: false, id, name: found?.name || '', on: Boolean(found?.on) };
  }

  if (mode === 'new-campaign' || mode === 'new-adgroup') {
    const name = text(input.adgroupName, NAME_MAX);
    const bidAmt = normalizeBid(input.groupBid);
    const channel = channels.find(c => c.id === text(input.channelId, 120));
    if (!name) errors.push('광고그룹 이름을 입력해 주세요.');
    if (name && mode === 'new-adgroup' && (context.adgroups || []).some(g => g.name === name)) errors.push(`이 캠페인에 같은 이름의 광고그룹 "${name}"이 이미 있어요.`);
    if (bidAmt === null) errors.push(`기본 입찰가는 ${BID_MIN}~${BID_MAX.toLocaleString('en-US')}원으로 입력해 주세요.`);
    if (!channel) errors.push('광고할 사이트(비즈채널)를 골라 주세요.');
    plan.adgroup = { isNew: true, name, bidAmt: bidAmt ?? 0, channelId: channel?.id || '', channelName: channel?.name || '', siteUrl: channel?.url || '' };
  } else if (mode === 'add-to-adgroup') {
    const id = text(input.adgroupId, 120);
    const found = (context.adgroups || []).find(g => g.id === id);
    if (!found) errors.push('광고그룹을 골라 주세요.');
    const channel = channels.find(c => c.id === found?.channelId);
    plan.adgroup = { isNew: false, id, name: found?.name || '', on: Boolean(found?.on), bidAmt: found?.bidAmt || 0, channelId: found?.channelId || '', channelName: channel?.name || '', siteUrl: channel?.url || found?.siteUrl || '' };
  }

  // 키워드
  const parsed = parseKeywordLines(input.keywords);
  const existing = new Set((context.existingKeywords || []).map(keywordKey));
  const alreadyThere = parsed.keywords.filter(k => existing.has(keywordKey(k.keyword))).map(k => k.keyword);
  plan.keywords = parsed.keywords.filter(k => !existing.has(keywordKey(k.keyword)));
  if (plan.keywords.length > MAX_KEYWORDS) errors.push(`키워드는 한 번에 ${MAX_KEYWORDS.toLocaleString('en-US')}개까지 만들 수 있어요. 지금 ${plan.keywords.length.toLocaleString('en-US')}개예요.`);
  if (parsed.invalid.length) warnings.push(`키워드 ${parsed.invalid.length}개는 빼고 만들어요: ${parsed.invalid.slice(0, 5).map(i => `${i.text}(${i.reason})`).join(', ')}${parsed.invalid.length > 5 ? ' 외' : ''}`);
  if (parsed.duplicates.length) warnings.push(`겹치는 키워드 ${parsed.duplicates.length}개는 한 번만 만들어요.`);
  if (alreadyThere.length) warnings.push(`이미 이 광고그룹에 있는 키워드 ${alreadyThere.length}개는 빼요: ${alreadyThere.slice(0, 5).join(', ')}${alreadyThere.length > 5 ? ' 외' : ''}`);

  // 소재
  const adType = input.adType === 'text' ? 'TEXT_45' : input.adType === 'rsa' ? 'RSA_AD' : '';
  if (adType) {
    const siteUrl = plan.adgroup?.siteUrl || '';
    const finalUrl = normalizeUrl(input.landingUrl) || normalizeUrl(siteUrl);
    if (!finalUrl) errors.push('소재 연결 주소(랜딩 URL)를 입력해 주세요.');
    else if (siteUrl && !sameSite(finalUrl, siteUrl)) errors.push('소재 연결 주소는 고른 사이트와 같은 도메인이어야 해요. 네이버가 반려해요.');
    const displayUrl = normalizeUrl(siteUrl) || finalUrl;
    if (adType === 'TEXT_45') {
      const headline = text(input.headline, 100);
      const description = text(input.description, 200);
      if (!headline) errors.push('소재 제목을 입력해 주세요.');
      else if (headline.length > HEADLINE_MAX) errors.push(`소재 제목은 ${HEADLINE_MAX}자까지예요. 지금 ${headline.length}자예요.`);
      if (!description) errors.push('소재 설명을 입력해 주세요.');
      else if (description.length > DESCRIPTION_MAX) errors.push(`소재 설명은 ${DESCRIPTION_MAX}자까지예요. 지금 ${description.length}자예요.`);
      plan.ad = { type: adType, headline, description, finalUrl, displayUrl };
    } else {
      const headlines = [...new Set(lines(input.headlines))];
      const descriptions = [...new Set(lines(input.descriptions))];
      if (headlines.length < RSA_HEADLINES[0] || headlines.length > RSA_HEADLINES[1]) errors.push(`반응형 소재 제목은 ${RSA_HEADLINES[0]}~${RSA_HEADLINES[1]}개 넣어 주세요. 지금 ${headlines.length}개예요.`);
      const longHeads = headlines.filter(h => h.length > HEADLINE_MAX);
      if (longHeads.length) errors.push(`제목은 ${HEADLINE_MAX}자까지예요: ${longHeads.slice(0, 3).join(', ')}`);
      if (descriptions.length < RSA_DESCRIPTIONS[0] || descriptions.length > RSA_DESCRIPTIONS[1]) errors.push(`반응형 소재 설명은 ${RSA_DESCRIPTIONS[0]}~${RSA_DESCRIPTIONS[1]}개 넣어 주세요. 지금 ${descriptions.length}개예요.`);
      const badDesc = descriptions.filter(d => d.length < RSA_DESCRIPTION_MIN || d.length > DESCRIPTION_MAX);
      if (badDesc.length) errors.push(`설명은 ${RSA_DESCRIPTION_MIN}~${DESCRIPTION_MAX}자여야 해요: ${badDesc.slice(0, 3).join(', ')}`);
      plan.ad = { type: adType, headlines, descriptions, finalUrl, displayUrl };
    }
  }

  if (mode === 'add-to-adgroup' && !plan.keywords.length && !plan.ad) errors.push('추가할 키워드나 소재를 넣어 주세요.');
  if (mode && mode !== 'add-to-adgroup' && !plan.keywords.length) warnings.push('키워드 없이 만들어요. 키워드가 없으면 광고가 나가지 않아요.');
  if (mode && mode !== 'add-to-adgroup' && !plan.ad) warnings.push('소재 없이 만들어요. 소재가 없으면 광고가 나가지 않아요.');
  if (mode === 'new-campaign' || mode === 'new-adgroup') warnings.push('확장 검색·ADVoost Max 등 나머지 그룹 설정은 네이버 기본값으로 만들어요.');
  if (plan.ad || plan.keywords.length) warnings.push('키워드와 소재는 네이버 검수를 거친 뒤에 노출돼요.');

  return { plan: errors.length ? null : plan, errors, warnings };
}

/** 미리보기에서 확인한 내용 그대로 만드는지 확인하는 값 */
export function planHash(plan) {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 32);
}

/** 무엇을 OFF로 만들지: 새로 만드는 것 중 가장 위 단계 */
export function offLevelOf(plan) {
  if (plan.campaign?.isNew) return 'campaign';
  if (plan.adgroup?.isNew) return 'adgroup';
  return 'items';
}

/** 미리보기 요약(화면용) */
export function planSummary(plan) {
  const off = offLevelOf(plan);
  const bidCustom = plan.keywords.filter(k => k.bidAmt !== null).length;
  return {
    mode: plan.mode,
    offLevel: off,
    campaign: plan.campaign,
    adgroup: plan.adgroup,
    keywordCount: plan.keywords.length,
    keywordSample: plan.keywords.slice(0, 20),
    keywordsWithOwnBid: bidCustom,
    ad: plan.ad,
  };
}

export function naverAdBody(plan, customerId, adgroupId, userLock) {
  const ad = plan.ad;
  const links = { pc: { final: ad.finalUrl, display: ad.displayUrl }, mobile: { final: ad.finalUrl, display: ad.displayUrl } };
  if (ad.type === 'TEXT_45') {
    return { customerId, nccAdgroupId: adgroupId, type: 'TEXT_45', userLock, ad: { ...links, headline: ad.headline, description: ad.description } };
  }
  return {
    customerId, nccAdgroupId: adgroupId, type: 'RSA_AD', userLock, ad: links,
    assets: [
      ...ad.headlines.map(t => ({ linkType: 'HEADLINE', assetData: { text: t } })),
      ...ad.descriptions.map(t => ({ linkType: 'DESCRIPTION', assetData: { text: t } })),
    ],
  };
}

export function keywordBodies(keywords, userLock) {
  return keywords.map(k => ({
    keyword: k.keyword,
    ...(k.bidAmt !== null ? { bidAmt: k.bidAmt, useGroupBidAmt: false } : { useGroupBidAmt: true }),
    ...(userLock ? { userLock: true } : {}),
  }));
}

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const errMessage = e => (e instanceof Error ? e.message : String(e));
/** 4xx 거절이면 네이버가 처리하지 않은 것이라 다시 보내도 됩니다. 시간 초과·5xx는 만들어졌는지 알 수 없습니다. */
const clearlyRejected = e => Number(e?.httpStatus) >= 400 && Number(e?.httpStatus) < 500;

/**
 * 실제로 만듭니다.
 * @param {object} plan normalizeNaverCreatePlan의 plan
 * @param {{ customerId: number|string, request: (method:string, uri:string, params:object, body?:any) => Promise<any> }} api
 *   request는 생성(POST)을 처리되지 않았다는 게 확실할 때(429 등)만 다시 보내야 합니다.
 * @returns {Promise<{ ok: boolean, stoppedAt: string|null, created: object, steps: {step:string,ok:boolean,message:string}[], failedKeywords: {keyword:string,reason:string}[] }>}
 */
export async function executeNaverCreatePlan(plan, api) {
  const customerId = Number(api.customerId);
  const steps = [];
  const created = { campaignId: null, adgroupId: null, keywordIds: [], adId: null };
  const failedKeywords = [];
  const off = offLevelOf(plan);
  const result = (ok, stoppedAt) => ({ ok, stoppedAt, created, steps, failedKeywords });

  /** OFF 확인: 응답이 OFF가 아니면 OFF로 바꾸고 다시 확인합니다. */
  async function ensureLocked(path, idField, id, current) {
    if (current?.userLock === true) return true;
    try {
      const updated = await api.request('PUT', `/ncc/${path}/${id}`, { fields: 'userLock' }, { [idField]: id, userLock: true });
      return updated?.userLock === true;
    } catch {
      return false;
    }
  }

  // 1) 캠페인
  let campaignId = plan.campaign?.id || null;
  if (plan.campaign?.isNew) {
    let c;
    try {
      c = await api.request('POST', '/ncc/campaigns', {}, {
        customerId, name: plan.campaign.name, campaignTp: 'WEB_SITE', userLock: true,
        useDailyBudget: true, dailyBudget: plan.campaign.dailyBudget, deliveryMethod: 'STANDARD',
      });
    } catch (e) {
      steps.push({ step: 'campaign', ok: false, message: `캠페인을 만들지 못했어요: ${errMessage(e)}` });
      return result(false, 'campaign');
    }
    campaignId = c?.nccCampaignId || null;
    if (!campaignId) { steps.push({ step: 'campaign', ok: false, message: '네이버 응답에 캠페인 ID가 없어요. 네이버 광고관리에서 만들어졌는지 확인해 주세요.' }); return result(false, 'campaign'); }
    created.campaignId = campaignId;
    if (!(await ensureLocked('campaigns', 'nccCampaignId', campaignId, c))) {
      steps.push({ step: 'campaign', ok: false, message: '캠페인은 만들었지만 OFF인지 확인하지 못해서 멈췄어요. 네이버 광고관리에서 캠페인을 꺼 주세요.' });
      return result(false, 'campaign');
    }
    steps.push({ step: 'campaign', ok: true, message: `캠페인 "${plan.campaign.name}"을 OFF로 만들었어요.` });
  }

  // 2) 광고그룹
  let adgroupId = plan.adgroup?.id || null;
  if (plan.adgroup?.isNew) {
    let g;
    try {
      g = await api.request('POST', '/ncc/adgroups', {}, {
        customerId, nccCampaignId: campaignId, name: plan.adgroup.name, adgroupType: 'WEB_SITE',
        pcChannelId: plan.adgroup.channelId, mobileChannelId: plan.adgroup.channelId,
        bidAmt: plan.adgroup.bidAmt, useDailyBudget: false,
        ...(off === 'adgroup' ? { userLock: true } : {}),
      });
    } catch (e) {
      steps.push({ step: 'adgroup', ok: false, message: `광고그룹을 만들지 못했어요: ${errMessage(e)}` });
      return result(false, 'adgroup');
    }
    adgroupId = g?.nccAdgroupId || null;
    if (!adgroupId) { steps.push({ step: 'adgroup', ok: false, message: '네이버 응답에 광고그룹 ID가 없어요. 네이버 광고관리에서 확인해 주세요.' }); return result(false, 'adgroup'); }
    created.adgroupId = adgroupId;
    if (off === 'adgroup' && !(await ensureLocked('adgroups', 'nccAdgroupId', adgroupId, g))) {
      steps.push({ step: 'adgroup', ok: false, message: '광고그룹은 만들었지만 OFF인지 확인하지 못해서 멈췄어요. 네이버 광고관리에서 그룹을 꺼 주세요.' });
      return result(false, 'adgroup');
    }
    steps.push({ step: 'adgroup', ok: true, message: `광고그룹 "${plan.adgroup.name}"을 ${off === 'adgroup' ? 'OFF로 ' : ''}만들었어요.` });
  }

  const lockItems = off === 'items';
  let stoppedAt = null;

  // 3) 키워드 (100개씩)
  if (plan.keywords.length) {
    for (const part of chunks(plan.keywords, KEYWORDS_PER_REQUEST)) {
      let rows;
      try {
        rows = await api.request('POST', '/ncc/keywords', { nccAdgroupId: adgroupId }, keywordBodies(part, lockItems));
      } catch (e) {
        if (!clearlyRejected(e)) {
          // 만들어졌는지 알 수 없어서 다시 보내지 않습니다(두 번 만들어질 수 있음).
          for (const k of part) failedKeywords.push({ keyword: k.keyword, reason: `만들어졌는지 확인이 필요해요: ${errMessage(e)}` });
          continue;
        }
        // 묶음이 통째로 거절되면 어떤 키워드가 문제인지 하나씩 보내서 나머지는 만듭니다.
        rows = [];
        for (const k of part) {
          try {
            const one = await api.request('POST', '/ncc/keywords', { nccAdgroupId: adgroupId }, keywordBodies([k], lockItems));
            rows.push(...(Array.isArray(one) ? one : []));
          } catch (e2) {
            failedKeywords.push({ keyword: k.keyword, reason: errMessage(e2) });
          }
        }
      }
      for (const r of Array.isArray(rows) ? rows : []) {
        if (r?.nccKeywordId) created.keywordIds.push(r.nccKeywordId);
        else if (r?.keyword) failedKeywords.push({ keyword: r.keyword, reason: r?.resultStatus?.message || '네이버가 만들지 않았어요' });
      }
      if (lockItems) {
        const unlocked = (Array.isArray(rows) ? rows : []).filter(r => r?.nccKeywordId && r.userLock !== true);
        if (unlocked.length) {
          try {
            await api.request('PUT', '/ncc/keywords', { fields: 'userLock' }, unlocked.map(r => ({ nccKeywordId: r.nccKeywordId, nccAdgroupId: adgroupId, userLock: true })));
          } catch (e) {
            steps.push({ step: 'keywords', ok: false, message: `키워드 ${unlocked.length}개를 OFF로 바꾸지 못했어요. 네이버 광고관리에서 꺼 주세요: ${errMessage(e)}` });
            stoppedAt = 'keywords';
            break;
          }
        }
      }
    }
    const okCount = created.keywordIds.length;
    steps.push({
      step: 'keywords', ok: failedKeywords.length === 0,
      message: `키워드 ${okCount.toLocaleString('en-US')}개를 ${lockItems ? 'OFF로 ' : ''}만들었어요.${failedKeywords.length ? ` ${failedKeywords.length}개는 만들지 못했어요.` : ''}`,
    });
  }
  if (stoppedAt) return result(false, stoppedAt);

  // 4) 소재
  if (plan.ad) {
    try {
      const a = await api.request('POST', '/ncc/ads', {}, naverAdBody(plan, customerId, adgroupId, lockItems));
      created.adId = a?.nccAdId || null;
      if (lockItems && created.adId && !(await ensureLocked('ads', 'nccAdId', created.adId, a))) {
        steps.push({ step: 'ad', ok: false, message: '소재는 만들었지만 OFF로 바꾸지 못했어요. 네이버 광고관리에서 소재를 꺼 주세요.' });
        return result(false, 'ad');
      }
      steps.push({ step: 'ad', ok: true, message: `소재를 ${lockItems ? 'OFF로 ' : ''}만들었어요. 네이버 검수 후 노출돼요.` });
    } catch (e) {
      steps.push({ step: 'ad', ok: false, message: `소재를 만들지 못했어요: ${errMessage(e)}` });
      return result(false, 'ad');
    }
  }

  return result(failedKeywords.length === 0, null);
}
