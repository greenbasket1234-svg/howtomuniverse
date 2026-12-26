// 2-3 단계: 자사몰·제작소 요약 API를 서명해서 받는 칸
import { describe, expect, it } from 'vitest';
import { createServiceAdapters, gbValues, studioValues } from '../../lib/hub/dashboard/serviceAdapters.mjs';
import { verifySummaryRequest } from '../../lib/hub/summarySign.mjs';
import { runAdapters } from '../../lib/hub/dashboard/routes.mjs';
import { assembleDashboard, dashboardAccess, dashboardRange } from '../../lib/hub/dashboard/cards.mjs';

const SECRET = 'g'.repeat(40);
const range = dashboardRange({ kind: 'month' }, new Date('2026-12-26T08:00:00Z'));
const gbLive = { generatedAt: '2026-12-26T08:00:00Z', paymentMode: 'toss-live', liveOrders: true,
  orders: { count: 3, paidAmount: 45000, buyers: 2, buyersAllTime: 5 },
  fulfilment: { poPendingLines: 4, trackingPendingLines: 1 },
  products: { total: 105, published: 103, draft: 2, soldOutOptions: 6 } };

// 서비스 흉내: 서명을 실제로 검사하고, 맞을 때만 요약을 돌려줘요.
function fakeService(body: unknown, { secret = SECRET, down = false } = {}) {
  const calls: string[] = [];
  const impl = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push(url);
    if (down) throw new Error('connect ECONNREFUSED');
    const u = new URL(url);
    const v = verifySummaryRequest({ secret, headers: Object.fromEntries(Object.entries(init.headers).map(([k, x]) => [k.toLowerCase(), x])), method: 'GET', pathWithQuery: `${u.pathname}${u.search}` });
    if (!v.ok) return { ok: false, status: 401, json: async () => ({ error: '서명이 맞지 않아요.' }) };
    return { ok: true, status: 200, json: async () => body };
  };
  return { impl, calls };
}

describe('자사몰 요약 칸', () => {
  it('실결제 모드면 주문·결제·발주·주문자를 채움', () => {
    const v = gbValues(gbLive);
    expect(v['gb.orders']).toMatchObject({ state: 'ok', value: 3 });
    expect(v['gb.paid']).toMatchObject({ state: 'ok', value: 45000 });
    expect(v['gb.poPending']).toMatchObject({ state: 'ok', value: 4 });
    expect(v['gb.products']).toMatchObject({ state: 'ok', value: 103 });
    expect(v['customers.gb']).toMatchObject({ state: 'ok', value: 5, secondary: { value: 2 } });
  });
  it('테스트 결제 모드면 주문·매출은 실결제 전(숫자 없음), 상품만 보임', () => {
    const v = gbValues({ ...gbLive, paymentMode: 'toss-test', liveOrders: false });
    for (const k of ['gb.orders', 'gb.paid', 'gb.poPending', 'customers.gb']) {
      expect(v[k].state).toBe('not_connected');
      expect(v[k].note).toContain('실결제 전');
      expect(v[k]).not.toHaveProperty('value');
    }
    expect(v['gb.products']).toMatchObject({ state: 'ok', value: 103 });
  });
});

describe('제작소 요약 칸', () => {
  it('표가 없는 숫자는 연동 전', () => {
    const v = studioValues({ created: { total: null }, daily: { posts: null }, autopostSeats: null });
    expect(v['studio.created'].state).toBe('not_connected');
    expect(v['studio.dailyPosts'].state).toBe('not_connected');
    expect(v['studio.quota'].state).toBe('not_connected');
  });
  it('숫자가 있으면 채우고 내역을 설명에', () => {
    const v = studioValues({ created: { total: 7, blog: 5, ad: 2, video: null, document: 0 }, daily: { posts: 3, plansOn: 1, plansTotal: 2, failed: 1 }, autopostSeats: 4 });
    expect(v['studio.created']).toMatchObject({ state: 'ok', value: 7, note: '블로그 5 · 광고 2 · 문서 0' });
    expect(v['studio.dailyPosts']).toMatchObject({ value: 3, note: '켜진 계획 1/2 · 생성 실패 1건' });
    expect(v['studio.quota']).toMatchObject({ value: 4 });
  });
});

describe('요약 API 연결', () => {
  const gbAdapter = (env: Record<string, string>, impl: any) => createServiceAdapters({ env, fetchImpl: impl })[0];

  it('비밀값이 없으면 부르지 않고 연동 전', async () => {
    const svc = fakeService(gbLive);
    const r = await gbAdapter({ HUB_SUMMARY_URL_GB: 'http://shop.internal' }, svc.impl).run({ range });
    expect(r.state).toBe('not_connected');
    expect(svc.calls).toHaveLength(0);
  });
  it('주소가 없으면 business_units 주소를 씀', async () => {
    const svc = fakeService(gbLive);
    const a = createServiceAdapters({ env: { HUB_CLIENT_GB_SECRET: SECRET }, fetchImpl: svc.impl as any, serviceUrl: async (c: string) => (c === 'gb' ? 'https://shop.example/' : null) })[0];
    await a.run({ range });
    expect(svc.calls[0]).toBe(`https://shop.example/api/hub-summary?from=${range.from}&to=${range.to}`);
  });
  it('맞는 서명이면 값이 들어옴', async () => {
    const svc = fakeService(gbLive);
    const r = await gbAdapter({ HUB_CLIENT_GB_SECRET: SECRET, HUB_SUMMARY_URL_GB: 'http://shop.internal' }, svc.impl).run({ range });
    expect(r.values['gb.orders'].value).toBe(3);
  });
  it('비밀값이 다르면 서비스가 401, 칸은 숫자 없이 오류로 남음', async () => {
    const svc = fakeService(gbLive, { secret: 'x'.repeat(40) });
    const out = await runAdapters([gbAdapter({ HUB_CLIENT_GB_SECRET: SECRET, HUB_SUMMARY_URL_GB: 'http://shop.internal' }, svc.impl)], { range });
    expect(out.sources[0].state).toBe('error');
    expect(out.sources[0].error).toContain('401');
    expect(out.values).toEqual({});
  });
  it('한 번 받은 뒤 서비스가 멈추면 마지막 값을 회색(stale)으로', async () => {
    let down = false;
    const impl = async (url: string, init: any) => fakeService(gbLive, { down }).impl(url, init);
    const a = gbAdapter({ HUB_CLIENT_GB_SECRET: SECRET, HUB_SUMMARY_URL_GB: 'http://shop.internal' }, impl);
    await a.run({ range });
    down = true;
    const r = await a.run({ range });
    expect(r.state).toBe('error');
    expect(r.values['gb.orders']).toMatchObject({ state: 'stale', value: 3 });
    expect(r.values['gb.orders'].note).toContain('지금 응답 없음');
  });
  it('처음부터 멈춰 있으면 오류(지어낸 숫자 없음)', async () => {
    const svc = fakeService(gbLive, { down: true });
    const out = await runAdapters([gbAdapter({ HUB_CLIENT_GB_SECRET: SECRET, HUB_SUMMARY_URL_GB: 'http://shop.internal' }, svc.impl)], { range });
    expect(out.sources[0].state).toBe('error');
    expect(out.values).toEqual({});
  });
  it('응답이 늦으면 5초 제한', async () => {
    const slow = (_u: string, init: any) => new Promise((_r, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const { fetchSummary } = await import('../../lib/hub/dashboard/serviceAdapters.mjs');
    await expect(fetchSummary({ baseUrl: 'http://x', secret: SECRET, range, fetchImpl: slow as any, timeoutMs: 30 })).rejects.toThrow('응답이 없어요');
  });
  it('그린바스켓 칸은 gb 권한이 없는 사람에게 안 보임', async () => {
    const svc = fakeService(gbLive);
    const data = await runAdapters([gbAdapter({ HUB_CLIENT_GB_SECRET: SECRET, HUB_SUMMARY_URL_GB: 'http://shop.internal' }, svc.impl)], { range });
    const viewer = { id: 's1', isOwner: false, isAdvertiserAccount: false, advertiserIds: null, name: 's1' };
    const access = dashboardAccess(viewer, (_u: unknown, k: string) => k === 'hub.dashboard.view', ['car']);
    const body = assembleDashboard({ access, range, ...data })!;
    expect(JSON.stringify(body)).not.toContain('45000');
    expect(body.sections.units.map((u: any) => u.unit)).toEqual(['car']);
  });
});
