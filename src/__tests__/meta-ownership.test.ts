import { describe, expect, it, vi } from 'vitest';
import { normalizeMetaAccountId, ownershipDeniedMessage, verifyMetaTargetOwnership } from '../../lib/metaOwnership.mjs';

const TENANT = 'tenant-1';
const ADV_A = 'adv-a';
const ADV_B = 'adv-b';

type Row = Record<string, string | string[]>;

/** 실제 DB 표 구조를 흉내 내는 아주 작은 가짜 DB. SQL 문장에 들어 있는 표 이름으로 고릅니다. */
function fakeDb(tables: Record<string, Row[]>, failing: string[] = []) {
  return vi.fn(async (sql: string, params: unknown[]) => {
    const table = ['ad_entity_status', 'creative_daily_metrics', 'campaign_daily_metrics', 'media_accounts'].find(t => sql.includes(`FROM ${t}`))!;
    if (failing.includes(table)) throw new Error(`relation "${table}" does not exist`);
    const rows = tables[table] || [];
    const [tenantId, second] = params as string[];
    if (table === 'media_accounts') {
      return { rows: rows.filter(r => r.tenant_id === tenantId && r.advertiser_id === second && r.channel === 'meta' && r.status === 'connected') };
    }
    const id = second;
    const match = (r: Row) => {
      if (r.tenant_id !== tenantId || r.channel !== 'meta') return false;
      if (table === 'ad_entity_status') return r.entity_id === id;
      if (table === 'campaign_daily_metrics') return r.campaign_id === id;
      return r.campaign_id === id || r.adgroup_id === id || r.ad_id === id;
    };
    return { rows: rows.filter(match).map(r => ({ advertiser_id: r.advertiser_id })) };
  });
}

const base = { tenant_id: TENANT, channel: 'meta' };
const db = {
  ad_entity_status: [
    { ...base, advertiser_id: ADV_A, entity_id: 'adset-A1' },
    { ...base, advertiser_id: ADV_A, entity_id: 'campaign-A1' },
    { ...base, advertiser_id: ADV_B, entity_id: 'campaign-B1' },
  ],
  creative_daily_metrics: [
    { ...base, advertiser_id: ADV_A, campaign_id: 'campaign-A1', adgroup_id: 'adset-A2', ad_id: 'ad-A1' },
  ],
  campaign_daily_metrics: [],
  media_accounts: [
    { ...base, advertiser_id: ADV_A, status: 'connected', account_id: '406545493512006' },
    { ...base, advertiser_id: ADV_B, status: 'connected', account_id: '1631249772063056' },
  ],
};

describe('Meta 대상 소속 확인', () => {
  it('광고 세트가 ad_entity_status에 이 광고주로 있으면 허용한다 (12/13 막혔던 경우)', async () => {
    const graphGet = vi.fn();
    const r = await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'adset-A1', query: fakeDb(db), graphGet });
    expect(r.owned).toBe(true);
    expect(r.via).toBe('db');
    expect(graphGet).not.toHaveBeenCalled();
  });

  it('성과 데이터의 광고 세트·소재 ID로도 확인한다', async () => {
    const q = fakeDb(db);
    expect((await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'adset-A2', query: q })).owned).toBe(true);
    expect((await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'ad-A1', query: q })).owned).toBe(true);
  });

  it('다른 광고주의 대상은 막고, Meta에 묻지도 않는다', async () => {
    const graphGet = vi.fn();
    const r = await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'campaign-B1', query: fakeDb(db), graphGet });
    expect(r.owned).toBe(false);
    expect(r.reason).toBe('other_advertiser');
    expect(graphGet).not.toHaveBeenCalled();
  });

  it('DB에 아직 없는 새 대상은 Meta 소속 계정이 연결 계정과 같을 때만 허용한다', async () => {
    const graphGet = vi.fn(async () => ({ account_id: '406545493512006', id: 'new-adset' }));
    const r = await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'new-adset', query: fakeDb(db), graphGet });
    expect(r.owned).toBe(true);
    expect(r.via).toBe('meta');
    expect(graphGet).toHaveBeenCalledWith('/new-adset', { fields: 'account_id' });
  });

  it('act_ 접두사가 붙어 와도 같은 계정으로 본다', async () => {
    const q = fakeDb({ ...db, media_accounts: [{ ...base, advertiser_id: ADV_A, status: 'connected', account_id: 'act_406545493512006' }] });
    const graphGet = vi.fn(async () => ({ account_id: '406545493512006' }));
    expect((await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'x', query: q, graphGet })).owned).toBe(true);
  });

  it('광고계정이 여러 개인 광고주는 두 번째 계정 소속 대상도 허용한다', async () => {
    const q = fakeDb({ ...db, media_accounts: [{ ...base, advertiser_id: ADV_A, status: 'connected', account_id: '406545493512006', extra_account_ids: ['777000111222'] }] });
    const graphGet = vi.fn(async () => ({ account_id: '777000111222' }));
    expect((await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'new-second', query: q, graphGet })).owned).toBe(true);
  });

  it('Meta 기준으로 다른 광고 계정 소속이면 막는다', async () => {
    const graphGet = vi.fn(async () => ({ account_id: '1631249772063056' }));
    const r = await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'new-B', query: fakeDb(db), graphGet });
    expect(r.owned).toBe(false);
    expect(r.reason).toBe('other_account');
  });

  it('없는 표·칸 조회 오류를 "소속 아님"으로 숨기지 않고 사유로 남긴다', async () => {
    const graphGet = vi.fn(async () => { throw new Error('Unsupported get request'); });
    const r = await verifyMetaTargetOwnership({
      tenantId: TENANT, advertiserId: ADV_A, targetId: 'adset-A1',
      query: fakeDb(db, ['ad_entity_status', 'creative_daily_metrics', 'campaign_daily_metrics']), graphGet,
    });
    expect(r.owned).toBe(false);
    expect(r.reason).toBe('lookup_error');
    expect(r.errors.join(' ')).toContain('does not exist');
    expect(ownershipDeniedMessage(r, 'adset-A1', ADV_A)).toContain('소속 확인 중 오류');
  });

  it('표 하나가 실패해도 다른 표에서 확인되면 허용한다', async () => {
    const r = await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: 'adset-A1', query: fakeDb(db, ['creative_daily_metrics']) });
    expect(r.owned).toBe(true);
  });

  it('연결된 Meta 계정이 없는 광고주는 막는다', async () => {
    const graphGet = vi.fn(async () => ({ account_id: '406545493512006' }));
    const r = await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: 'adv-none', targetId: 'new-x', query: fakeDb(db), graphGet });
    expect(r.owned).toBe(false);
    expect(r.reason).toBe('no_connected_account');
    expect(graphGet).not.toHaveBeenCalled();
  });

  it('입력이 비어 있으면 막는다', async () => {
    expect((await verifyMetaTargetOwnership({ tenantId: TENANT, advertiserId: ADV_A, targetId: '', query: fakeDb(db) })).owned).toBe(false);
    expect((await verifyMetaTargetOwnership({ tenantId: null, advertiserId: ADV_A, targetId: 'adset-A1', query: fakeDb(db) } as any)).owned).toBe(false);
  });

  it('계정 ID 정규화', () => {
    expect(normalizeMetaAccountId('act_123')).toBe('123');
    expect(normalizeMetaAccountId(' 123 ')).toBe('123');
    expect(normalizeMetaAccountId(null)).toBe('');
  });
});
