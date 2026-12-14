import { describe, expect, it } from 'vitest';
import { mergeCampaignAds, CAMPAIGN_ADS_SUM_SQL, CAMPAIGN_ADS_INFO_SQL } from '../../lib/campaignAds.mjs';
import { cpcOf, cpcText } from '../utils/cpc';

describe('CPC', () => {
  it('소진 ÷ 클릭', () => {
    expect(cpcOf(433003, 1476)).toBeCloseTo(293.36, 1);
    expect(cpcText(433003, 1476)).toBe('₩293');
  });
  it('클릭이 없으면 값이 없고, 돈만 썼으면 "클릭 없음"', () => {
    expect(cpcOf(1000, 0)).toBeNull();
    expect(cpcText(1000, 0)).toBe('클릭 없음');
    expect(cpcText(0, 0)).toBe('-');
  });
});

describe('세트 하위 소재 목록', () => {
  it('합계·최신 소재 정보·상태를 합치고 소진 큰 순서로 정렬한다', () => {
    const rows = mergeCampaignAds(
      [
        { ad_id: '1', impressions: '100', clicks: '10', spend: '5000', db_count: '0', purchases: '2', revenue: '20000', days: 3 },
        { ad_id: '2', impressions: 50, clicks: 0, spend: 9000, db_count: 0, purchases: 0, revenue: 0, days: 1 },
        { ad_id: '3', impressions: 0, clicks: 0, spend: 0, db_count: 0, purchases: 0, revenue: 0, days: 1 },
      ],
      [{ ad_id: '1', ad_name: '떡볶이 영상', adgroup_name: '8_AS_선매떡볶이_02', thumbnail_url: 'https://x/t.jpg', media_type: 'video', video_url: null, title: '제목', body: '본문', cta: '구매하기' }],
      [{ entity_id: '1', status: 'on', checked_at: '2026-12-14T00:00:00Z' }, { entity_id: '2', status: 'weird' }],
    );
    expect(rows.map(r => r.adId)).toEqual(['2', '1', '3']);
    const one = rows.find(r => r.adId === '1')!;
    expect(one.adName).toBe('떡볶이 영상');
    expect(one.adgroupName).toBe('8_AS_선매떡볶이_02');
    expect(one.status).toBe('on');
    expect(one.metrics).toEqual({ impressions: 100, clicks: 10, spend: 5000, dbCount: 0, purchases: 2, revenue: 20000 });
    expect(rows.find(r => r.adId === '2')!.status).toBe('unknown');
    expect(rows.find(r => r.adId === '3')!.adName).toBe('3');
  });

  it('쿼리는 세트·캠페인·기간으로 좁히고 소재별로만 합산한다', () => {
    for (const sql of [CAMPAIGN_ADS_SUM_SQL, CAMPAIGN_ADS_INFO_SQL]) {
      expect(sql).toContain('adgroup_id=$5');
      expect(sql).toContain('campaign_id=$4');
      expect(sql).toContain('date BETWEEN $6 AND $7');
    }
    expect(CAMPAIGN_ADS_SUM_SQL).toContain('GROUP BY ad_id');
  });
});
