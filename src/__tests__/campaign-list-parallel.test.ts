import { beforeEach, describe, expect, it } from 'vitest';
import { CAMPAIGN_LIST_CONCURRENCY, collectCampaignParts, mergeCampaignParts } from '../../lib/campaignList.mjs';
import { clearMetricCache, readMetricCache, writeMetricCache } from '../utils/metricCache';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

describe('캠페인 목록 동시 조회', () => {
  it('먼저 끝난 계정이 있어도 계정 순서대로 합친다', async () => {
    const out = await collectCampaignParts([30, 1, 15], 3, async (ms: number, part) => {
      await wait(ms);
      part.campaigns.push(ms); part.attempted.push(ms);
      if (ms === 1) part.failures.push('실패');
    });
    expect(out).toEqual({ campaigns: [30, 1, 15], attempted: [30, 1, 15], failures: ['실패'] });
  });
  it('정한 수보다 많이 동시에 부르지 않는다', async () => {
    let running = 0, peak = 0;
    await collectCampaignParts(Array.from({ length: 10 }, (_, i) => i), CAMPAIGN_LIST_CONCURRENCY.naver, async () => {
      running++; peak = Math.max(peak, running);
      await wait(3);
      running--;
    });
    expect(peak).toBe(3);
  });
  it('계정이 없으면 빈 결과를 돌려준다', async () => {
    expect(await collectCampaignParts([], 3, async () => {})).toEqual(mergeCampaignParts([]));
  });
});

describe('키워드 응답 기억해 두기', () => {
  beforeEach(clearMetricCache);
  it('정한 시간 안에만 다시 쓴다', () => {
    writeMetricCache('u1', 'k', [1], 1000);
    expect(readMetricCache('u1', 'k', 500, 1499)).toEqual([1]);
    expect(readMetricCache('u1', 'k', 500, 1500)).toBeNull();
  });
  it('다른 사람이 로그인하면 이전 사람의 데이터를 쓰지 않는다', () => {
    writeMetricCache('u1', 'k', [1], 1000);
    expect(readMetricCache('u2', 'k', 500, 1001)).toBeNull();
    expect(readMetricCache('u1', 'k', 500, 1001)).toBeNull();
  });
  it('최근 3개 조건만 남긴다', () => {
    for (const k of ['a', 'b', 'c', 'd']) writeMetricCache('u1', k, k, 1000);
    expect(readMetricCache('u1', 'a', 500, 1001)).toBeNull();
    expect(readMetricCache('u1', 'd', 500, 1001)).toBe('d');
  });
});
