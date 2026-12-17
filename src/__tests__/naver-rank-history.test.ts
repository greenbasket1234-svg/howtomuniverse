import { describe, expect, it } from 'vitest';
import { normalizeRankRows, summarizeRankHistory } from '../../lib/naverBidding.mjs';

describe('네이버 공식 평균 순위 기록', () => {
  it('일별 행을 날짜순으로 정리하고 노출 없는 날은 순위를 비웁니다', () => {
    const days = normalizeRankRows([
      { dateStart: '2026-12-16', impCnt: 120, avgRnk: 2.34 },
      { dateStart: '2026-12-15', impCnt: 0, avgRnk: 0 },
      { dateStart: '2026-12-14', impCnt: 80, avgRnk: '3.1' },
    ]);
    expect(days).toEqual([
      { date: '2026-12-14', avgRank: 3.1, impressions: 80 },
      { date: '2026-12-15', avgRank: null, impressions: 0 },
      { date: '2026-12-16', avgRank: 2.3, impressions: 120 },
    ]);
  });

  it('날짜가 없는 응답은 요청한 날짜로 넣습니다', () => {
    expect(normalizeRankRows([{ impCnt: 5, avgRnk: 4 }], '2026-12-16')).toEqual([{ date: '2026-12-16', avgRank: 4, impressions: 5 }]);
    expect(normalizeRankRows(null)).toEqual([]);
  });

  it('최근 순위와 그 전 순위로 변화를 계산합니다(숫자가 작아지면 올라감)', () => {
    const s = summarizeRankHistory([
      { date: '2026-12-14', avgRank: 3.1, impressions: 80 },
      { date: '2026-12-15', avgRank: null, impressions: 0 },
      { date: '2026-12-16', avgRank: 2.3, impressions: 120 },
    ]);
    expect(s.latest?.date).toBe('2026-12-16');
    expect(s.previous?.date).toBe('2026-12-14');
    expect(s.change).toBe(0.8);
    expect(s.weekAvg).toBe(2.7);
    expect(s.rankedDays).toBe(2);
  });

  it('순위가 하루뿐이거나 없으면 변화는 비웁니다', () => {
    expect(summarizeRankHistory([{ date: '2026-12-16', avgRank: 5, impressions: 1 }]).change).toBeNull();
    expect(summarizeRankHistory([]).latest).toBeNull();
  });
});
