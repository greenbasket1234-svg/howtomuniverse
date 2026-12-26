// 2-5 단계: 매일 기록(스냅샷) 계획·줄 모양·중복 방지
import { describe, expect, it } from 'vitest';
import { kstDay, runSnapshot, snapshotPlan, snapshotRows } from '../../lib/hub/dashboard/snapshots.mjs';
import { CATALOG, assembleDashboard, dashboardRange, UNITS } from '../../lib/hub/dashboard/cards.mjs';

describe('매일 기록', () => {
  it('한국 시간 기준 어제', () => {
    expect(kstDay(new Date('2026-12-26T19:30:00Z'), -1)).toBe('2026-12-26'); // KST 12-27 04:30
    expect(kstDay(new Date('2026-12-31T20:00:00Z'), -1)).toBe('2026-12-31'); // KST 1월 1일 → 어제는 12월 31일
  });
  it('전날 하루 + 그 달 1일~전날', () => {
    const p = snapshotPlan('2026-12-26');
    expect(p.map(x => [x.kind, x.period, x.range.from, x.range.to])).toEqual([['day', '2026-12-26', '2026-12-26', '2026-12-26'], ['month', '2026-12', '2026-12-01', '2026-12-26']]);
  });
  it('모든 칸을 한 줄씩(돈 칸은 법인별), 이름은 남기지 않음', () => {
    const access = { canOpen: true, canSeeMoney: true, canSeeAllPeople: true, units: new Set(UNITS), selfKey: 'owner' };
    const body = assembleDashboard({ access, range: dashboardRange({ kind: 'month' }), values: { 'car.leads': { state: 'ok', value: 3 } }, people: { state: 'ok', rows: [{ key: 'x', name: '홍길동', counts: {} }] } })!;
    const rows = snapshotRows(body);
    const total = CATALOG.money.reduce((s, e) => s + e.cards.length, 0) + CATALOG.customers.length + UNITS.reduce((s, u) => s + CATALOG.units[u].cards.length, 0);
    expect(rows).toHaveLength(total);
    expect(rows.find(r => r.key === 'car.leads')).toMatchObject({ unit: 'car', value: 3, state: 'ok' });
    expect(rows.find(r => r.key === 'money.anna.revenue')).toMatchObject({ unit: 'entity:anna', value: null, state: 'not_connected' });
    expect(JSON.stringify(rows)).not.toContain('홍길동');
  });
  it('자동 실행은 같은 날 한 번만(날짜 키가 이미 있으면 건너뜀)', async () => {
    const keys = new Set<string>();
    const pool = { query: async (sql: string, params: unknown[]) => {
      if (/INSERT INTO hub\.job_runs/.test(sql)) { const k = String(params[3]); if (keys.has(k)) return { rows: [] }; keys.add(k); return { rows: [{ id: keys.size }] }; }
      return { rows: [] };
    }, connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) };
    const deps = { pool, adapters: () => [], getTenantId: async () => 't', log: { warn() {}, error() {} } };
    const a = await runSnapshot(deps as never, { date: '2026-12-26', trigger: 'auto' });
    const b = await runSnapshot(deps as never, { date: '2026-12-26', trigger: 'auto' });
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ skipped: true });
    const c = await runSnapshot(deps as never, { date: '2026-12-26', trigger: 'manual', actor: '대표' });
    expect(c.skipped).toBeUndefined();
  });
  it('원본 하나가 실패하면 나머지는 기록하고 실행 기록에 오류', async () => {
    const updates: unknown[][] = []; let inserted = 0;
    const pool = { query: async (sql: string, params: unknown[]) => {
      if (/INSERT INTO hub\.job_runs/.test(sql)) return { rows: [{ id: 1 }] };
      if (/UPDATE hub\.job_runs/.test(sql)) updates.push(params);
      return { rows: [] };
    }, connect: async () => ({ query: async (sql: string) => { if (/metric_snapshots/.test(sql)) inserted += 1; return { rows: [] }; }, release() {} }) };
    const adapters = [
      { key: 'car', name: '하우투카', unit: 'car', run: async () => ({ values: { 'car.leads': { state: 'ok', value: 2 } } }) },
      { key: 'gb_summary', name: '그린바스켓 자사몰 요약', unit: 'gb', run: async () => { throw new Error('응답 없음'); } },
    ];
    const r = await runSnapshot({ pool, adapters: () => adapters, getTenantId: async () => 't', log: { warn() {}, error() {} } } as never, { date: '2026-12-26', trigger: 'manual' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('그린바스켓 자사몰 요약');
    expect(inserted).toBeGreaterThan(20);
    expect(updates.at(-1)?.[1]).toBe(false);
  });
});
