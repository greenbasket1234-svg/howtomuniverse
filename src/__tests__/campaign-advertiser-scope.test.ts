import { describe, expect, it } from 'vitest';
import { dedupeCampaignsAcrossAdvertisers, campaignLoadFailure, explainEmptyCampaignAdvertisers } from '../../lib/campaignList.mjs';
import { scopeCampaignsToAdvertiserFilter, campaignAdvertiserIds } from '../utils/campaignAdvertiser';
import type { Campaign } from '../types/operations';

const cap = { upload: false, toggle: true, schedule: true, budgetEdit: true };
const camp = (id: string, advertiserId: string, accountName: string, platform: Campaign['platform'] = 'meta'): Campaign =>
  ({ id, advertiserId, platform, name: `캠페인 ${id}`, accountName, budget: 0, budgetType: 'daily', startAt: '', status: 'on', capability: cap });

const names = new Map([['old', '기존광고주'], ['new', '리얼메타'], ['other', '신차레시피']]);
const nameOf = (id: string) => names.get(id);

describe('같은 광고계정이 광고주 두 곳에 연결된 경우', () => {
  // 기존 광고주에 먼저 연결된 Meta 계정을, 어제 만든 리얼메타에도 연결한 상황
  const fromServer = dedupeCampaignsAcrossAdvertisers([
    camp('c1', 'old', '기존광고주 Meta'),
    camp('c2', 'old', '기존광고주 Meta'),
    camp('c1', 'new', '리얼메타 Meta'),
    camp('c2', 'new', '리얼메타 Meta'),
    camp('n1', 'other', '신차레시피 네이버', 'naver'),
  ]);

  it('서버는 캠페인을 한 번만 남기고 다른 광고주를 sharedAdvertiserIds에 담는다', () => {
    expect(fromServer.map(c => c.id)).toEqual(['c1', 'c2', 'n1']);
    expect(fromServer[0].advertiserId).toBe('old');
    expect(fromServer[0].sharedAdvertiserIds).toEqual(['new']);
    expect(fromServer[2].sharedAdvertiserIds).toBeUndefined();
    expect(campaignAdvertiserIds(fromServer[0])).toEqual(['old', 'new']);
  });

  it('리얼메타로 검색하면 그 캠페인이 리얼메타 쪽으로 보인다 (예전엔 0개)', () => {
    const scoped = scopeCampaignsToAdvertiserFilter(fromServer, nameOf, '리얼메타');
    expect(scoped.map(c => c.id)).toEqual(['c1', 'c2']);
    expect(scoped.every(c => c.advertiserId === 'new')).toBe(true);
    expect(scoped[0].accountName).toBe('리얼메타 Meta');
  });

  it('기존 광고주로 검색하면 기존 광고주 그대로 보인다', () => {
    const scoped = scopeCampaignsToAdvertiserFilter(fromServer, nameOf, '기존광고주');
    expect(scoped.map(c => [c.id, c.advertiserId])).toEqual([['c1', 'old'], ['c2', 'old']]);
  });

  it('검색이 비어 있으면 목록을 바꾸지 않는다', () => {
    expect(scopeCampaignsToAdvertiserFilter(fromServer, nameOf, '')).toBe(fromServer);
  });

  it('같은 광고주에 두 번 나온 캠페인은 공유 목록에 넣지 않는다', () => {
    const rows = dedupeCampaignsAcrossAdvertisers([camp('x', 'old', 'a'), camp('x', 'old', 'a')]);
    expect(rows).toHaveLength(1);
    expect(rows[0].sharedAdvertiserIds).toBeUndefined();
  });
});

describe('매체 조회 실패 기록', () => {
  it('실패 사유를 계정 이름과 함께 남기고 너무 긴 메시지는 자른다', () => {
    expect(campaignLoadFailure('리얼메타 Meta', new Error('권한 없음'))).toEqual({ label: '리얼메타 Meta', error: '권한 없음' });
    expect(campaignLoadFailure('x', 'a'.repeat(300)).error.length).toBe(201);
  });
});

describe('캠페인이 0개인 광고주 이유 안내', () => {
  const advs = [{ id: 'tyf', name: '땡큐파머스' }, { id: 'rm', name: '리얼메타' }, { id: 'sc', name: '신차레시피' }, { id: 'none', name: '빈광고주' }, { id: 'zero', name: '영개' }];
  const notices = explainEmptyCampaignAdvertisers({
    attempted: [{ advertiserId: 'tyf', channel: 'meta', ok: true, count: 4 }, { advertiserId: 'zero', channel: 'meta', ok: true, count: 0 }],
    scopedAdvertisers: advs,
    campaignAdvertiserIds: ['tyf'],
    accountRows: [
      { advertiser_id: 'rm', channel: 'meta', status: 'connected', same_tenant: false, has_account_id: true },
      { advertiser_id: 'sc', channel: 'naver', status: 'disconnected', same_tenant: true, has_account_id: true },
      { advertiser_id: 'sc', channel: 'kakao', status: 'connected', same_tenant: true, has_account_id: true },
    ],
  });
  const byLabel = Object.fromEntries(notices.map(n => [n.label, n.message]));

  it('캠페인이 보이는 광고주는 안내하지 않는다', () => {
    expect(notices.some(n => n.label.startsWith('땡큐파머스'))).toBe(false);
  });
  it('다른 작업공간에 저장된 연결을 알려준다', () => {
    expect(byLabel['리얼메타']).toContain('다른 작업공간');
  });
  it('연결 상태와 미지원 매체를 알려준다', () => {
    expect(byLabel['신차레시피']).toContain("네이버: 연결 상태가 'disconnected'");
    expect(byLabel['신차레시피']).toContain('카카오: 캠페인 관리가 지원하지 않는 매체');
  });
  it('연결이 하나도 없으면 그렇게 알려준다', () => {
    expect(byLabel['빈광고주']).toContain('연결된 매체 계정이 없습니다');
  });
  it('매체가 캠페인을 0개 돌려주면 알려준다', () => {
    expect(byLabel['영개 Meta']).toContain('0개');
  });
});
