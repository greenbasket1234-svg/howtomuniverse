import { describe, expect, it } from 'vitest';
import { computeBidSuggestion, effectiveKeywordBid, normalizeBidTarget, parsePositionBidEstimate, roundBid, chunk } from '../../lib/naverBidding.mjs';

describe('입찰가 단위', () => {
  it('10원 단위, 70원~10만원 안으로 맞춘다', () => {
    expect(roundBid(123)).toBe(120);
    expect(roundBid(10)).toBe(70);
    expect(roundBid(250000)).toBe(100000);
    expect(roundBid(null)).toBeNull();
  });
});

describe('키워드 설정 정리', () => {
  it('정상 설정', () => {
    const t = normalizeBidTarget({ keywordId: 'nkw-1', device: 'pc', targetRank: 3, maxBid: 1234 });
    expect(t).toMatchObject({ keywordId: 'nkw-1', device: 'PC', targetRank: 3, maxBid: 1230, maxChangeWon: 100, enabled: true });
  });
  it('모바일은 5위까지만', () => {
    expect(normalizeBidTarget({ keywordId: 'k', device: 'MOBILE', targetRank: 6, maxBid: 500 })).toHaveProperty('error');
  });
  it('최대 입찰가가 없으면 거절', () => {
    expect(normalizeBidTarget({ keywordId: 'k', targetRank: 1 })).toHaveProperty('error');
    expect(normalizeBidTarget({ keywordId: 'k', targetRank: 1, maxBid: 50 })).toHaveProperty('error');
  });
  it('한 번에 바꿀 금액은 10원 단위로, 10원 이상', () => {
    expect(normalizeBidTarget({ keywordId: 'k', targetRank: 1, maxBid: 500, maxChangeWon: 54 })).toMatchObject({ maxChangeWon: 50 });
    expect(normalizeBidTarget({ keywordId: 'k', targetRank: 1, maxBid: 500, maxChangeWon: 3 })).toMatchObject({ maxChangeWon: 10 });
    expect(normalizeBidTarget({ keywordId: 'k', targetRank: 1, maxBid: 500, maxChangeWon: 0 })).toMatchObject({ maxChangeWon: 100 });
  });
  it('키워드가 없으면 거절', () => {
    expect(normalizeBidTarget({ targetRank: 1, maxBid: 500 })).toHaveProperty('error');
  });
});

describe('제안 입찰가 계산', () => {
  it('금액이 없는 예전 설정은 한 번에 30%까지만', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 2000, avgRank: 5, targetRank: 3, maxBid: 5000 });
    expect(r.action).toBe('raise');
    expect(r.suggestedBid).toBe(1300);
    expect(r.limited).toBe(true);
  });
  it('금액으로 정하면 한 번에 그 금액까지만 올린다', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 2000, avgRank: 5, targetRank: 3, maxBid: 5000, maxChangeWon: 50 });
    expect(r.suggestedBid).toBe(1050);
    expect(r.limited).toBe(true);
    expect(r.reasons.join(' ')).toContain('50원까지만 올림');
  });
  it('금액으로 정하면 한 번에 그 금액까지만 내린다', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 500, avgRank: 2, targetRank: 3, maxBid: 5000, maxChangeWon: 200 });
    expect(r.action).toBe('lower');
    expect(r.suggestedBid).toBe(800);
  });
  it('금액 안의 차이는 그대로 제안한다', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 1080, avgRank: 3, targetRank: 3, maxBid: 5000, maxChangeWon: 100 });
    expect(r.suggestedBid).toBe(1080);
    expect(r.limited).toBe(false);
  });
  it('최대 입찰가를 넘지 않는다', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 1200, avgRank: 3, targetRank: 3, maxBid: 1100 });
    expect(r.suggestedBid).toBe(1100);
    expect(r.capped).toBe(true);
  });
  it('예상가가 더 낮으면 내린다', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 800, avgRank: 2, targetRank: 3, maxBid: 5000 });
    expect(r.action).toBe('lower');
    expect(r.suggestedBid).toBe(800);
  });
  it('어제 순위가 목표보다 낮고 이미 예상가 이상이면 10% 더 올린다', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 900, avgRank: 5.2, targetRank: 3, maxBid: 5000 });
    expect(r.suggestedBid).toBe(1100);
    expect(r.action).toBe('raise');
  });
  it('예상가가 없으면 제안하지 않는다', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: null, avgRank: 3, targetRank: 3, maxBid: 5000 });
    expect(r.action).toBe('unknown');
    expect(r.suggestedBid).toBe(1000);
  });
  it('차이가 10원 미만이면 유지', () => {
    const r = computeBidSuggestion({ currentBid: 1000, estimateBid: 1004, avgRank: 3, targetRank: 3, maxBid: 5000 });
    expect(r.action).toBe('keep');
  });
});

describe('네이버 응답 정리', () => {
  it('예상 입찰가 응답을 키워드 ID별로 묶는다', () => {
    const m = parsePositionBidEstimate({ device: 'PC', estimate: [{ nccKeywordId: 'a', position: 1, bid: 1500 }, { key: 'b', position: 2, bid: 900 }, { nccKeywordId: 'c', bid: null }] });
    expect(m.get('a')).toBe(1500);
    expect(m.get('b')).toBe(900);
    expect(m.has('c')).toBe(false);
  });
  it('광고그룹 입찰가를 쓰는 키워드는 광고그룹 값을 쓴다', () => {
    expect(effectiveKeywordBid({ useGroupBidAmt: true, bidAmt: 70 }, 500)).toBe(500);
    expect(effectiveKeywordBid({ useGroupBidAmt: false, bidAmt: 700 }, 500)).toBe(700);
  });
  it('묶음 나누기', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
