/**
 * lib/hub/dashboard/routes.mjs – 통합 대시보드 API (GET /api/hub/dashboard)
 *
 * 어댑터(사업마다 하나)가 원본을 읽어 칸 값을 돌려주고, 여기서 권한대로 걸러 보냅니다.
 * - 어댑터 하나가 실패하거나 느려도(시간 초과) 다른 칸은 그대로 나가고, 실패한 원본은 sources 에 오류로 남아요.
 * - 같은 기간 값은 5분 동안 다시 계산하지 않아요(대표·정산 담당은 '지금 다시 계산'으로 새로 읽기).
 * 어댑터 모양: { key, name, unit?, money?, run({ range, pool, tenantId }) → { values?, people?, note? } }
 */
import { assembleDashboard, dashboardAccess, dashboardRange } from './cards.mjs';
import { kstDay, lastRuns, loadTrend, runSnapshot } from './snapshots.mjs';

const CACHE_MS = 5 * 60 * 1000;
const ADAPTER_TIMEOUT_MS = 8000;
const AUDIT_EVERY_MS = 60 * 60 * 1000;

export function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([promise, new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label} 응답이 ${Math.round(ms / 1000)}초 안에 오지 않았어요.`)), ms); })])
    .finally(() => clearTimeout(t));
}

/** 어댑터들을 함께 돌려 값·원본 상태를 모읍니다(실패는 원본 상태에만). */
export async function runAdapters(adapters, ctx, { timeoutMs = ADAPTER_TIMEOUT_MS, now = () => new Date().toISOString() } = {}) {
  const values = {}; let people = null; const sources = [];
  const results = await Promise.allSettled(adapters.map(a => withTimeout(Promise.resolve().then(() => a.run(ctx)), timeoutMs, a.name)));
  results.forEach((r, i) => {
    const a = adapters[i];
    if (r.status === 'fulfilled') {
      Object.assign(values, r.value?.values || {});
      if (r.value?.people) people = r.value.people;
      sources.push({ key: a.key, name: a.name, unit: a.unit || null, money: Boolean(a.money), state: r.value?.state || 'connected', note: r.value?.note || a.note || '', at: now(), error: '' });
    } else {
      sources.push({ key: a.key, name: a.name, unit: a.unit || null, money: Boolean(a.money), state: 'error', note: a.note || '', at: now(), error: String(r.reason?.message || r.reason).slice(0, 300) });
    }
  });
  return { values, people, sources };
}

export function createDashboardApi(deps) {
  const { hubApi, hasPermission, sendJson, getTenantId, audit = async () => {}, log = console } = deps;
  const adapters = () => (typeof deps.adapters === 'function' ? deps.adapters() : deps.adapters || []);
  const cache = new Map();
  const lastAudit = new Map();

  async function compute(range, { refresh = false } = {}) {
    const key = `${range.from}|${range.to}`;
    const hit = cache.get(key);
    if (!refresh && hit && Date.now() - hit.at < CACHE_MS) return hit.data;
    const data = await runAdapters(adapters(), { range, pool: deps.pool, tenantId: await getTenantId() });
    cache.set(key, { at: Date.now(), data });
    for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS * 3) cache.delete(k);
    return data;
  }

  const snapshotDeps = () => ({ pool: deps.pool, adapters, getTenantId, beforeRun: deps.beforeSnapshot, log });
  /** 매일 기록(자동). 날짜 키로 하루 한 번만 돌아요. */
  async function runDailySnapshot(now = new Date()) {
    if (!deps.pool || !hubApi.state.ready) return { ok: false, skipped: true };
    return runSnapshot(snapshotDeps(), { date: kstDay(now, -1), trigger: 'auto', actor: '자동(04:30)' });
  }

  async function handle(req, res, pathname, user) {
    if (pathname !== '/api/hub/dashboard' && !pathname.startsWith('/api/hub/dashboard/')) return false;
    const send = (status, body) => { sendJson(res, status, body); return true; };
    if (!user) return send(401, { error: '로그인이 필요합니다.' });
    if (!hubApi.state.ready) return send(503, { error: '허브가 아직 준비되지 않았어요.' });
    const units = (await hubApi.unitsFor(user)).filter(u => u.status === 'active').map(u => u.code);
    const access = dashboardAccess(user, hasPermission, units);
    if (!access.canOpen) return send(403, { error: "통합 대시보드는 대표님, 정산 담당, '통합 대시보드' 권한을 받은 직원만 볼 수 있어요." });
    // 매일 기록: 실행 기록 보기·수동 실행은 대표·정산 담당만
    if (pathname === '/api/hub/dashboard/runs' && req.method === 'GET') {
      if (!access.canSeeMoney) return send(403, { error: '실행 기록은 대표님과 정산 담당만 볼 수 있어요.' });
      return send(200, { items: await lastRuns(deps.pool, 30) });
    }
    if (pathname === '/api/hub/dashboard/snapshot' && req.method === 'POST') {
      if (!access.canSeeMoney) return send(403, { error: '다시 계산은 대표님과 정산 담당만 할 수 있어요.' });
      const body = deps.readJson ? await deps.readJson(req) : {};
      const yesterday = kstDay(new Date(), -1);
      const date = String(body?.date || yesterday);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > yesterday || date < kstDay(new Date(), -400)) return send(400, { error: '어제까지의 날짜(최근 400일)만 다시 계산할 수 있어요.' });
      const r = await runSnapshot(snapshotDeps(), { date, trigger: 'manual', actor: user.name || user.email || '담당자' });
      audit({ action: 'dashboard_snapshot_run', actorKey: access.selfKey, actorName: user.name || user.email || null, targetType: 'dashboard', targetId: date, meta: { ok: r.ok, error: r.error || null } })
        .catch(err => log.warn?.('[대시보드] 감사 기록 실패:', err?.message || err));
      cache.clear();
      return send(r.ok ? 200 : 207, r);
    }
    if (pathname !== '/api/hub/dashboard') return send(404, { error: '없는 주소예요.' });
    if (req.method !== 'GET') return send(405, { error: '지원하지 않는 요청이에요.' });
    const url = new URL(req.url, 'http://local');
    const range = dashboardRange({ kind: url.searchParams.get('range') || 'month', from: url.searchParams.get('from') || '', to: url.searchParams.get('to') || '' });
    const refresh = url.searchParams.get('refresh') === '1' && access.canSeeMoney;
    const data = await compute(range, { refresh });
    const body = assembleDashboard({ access, range, ...data });
    // 최근 14일 하루 기록(보이는 칸만) + 마지막 매일 기록 결과(대표·정산 담당)
    try {
      const keys = [...(body.sections.money || []).flatMap(e => e.cards), ...body.sections.customers, ...body.sections.units.flatMap(u => u.cards)].map(c => c.key);
      body.trend = await loadTrend(deps.pool, keys, { endDate: kstDay(new Date(), -1), days: 14 });
      if (access.canSeeMoney) body.lastSnapshot = (await lastRuns(deps.pool, 1))[0] || null;
    } catch (err) {
      body.trend = null;
      if (!/hub\.(metric_snapshots|job_runs)/.test(String(err?.message || ''))) log.warn?.('[대시보드] 기록 읽기 실패:', err?.message || err);
    }
    const auditKey = `${access.selfKey}|${refresh ? 'r' : 'v'}`;
    if (refresh || !lastAudit.has(auditKey) || Date.now() - lastAudit.get(auditKey) > AUDIT_EVERY_MS) {
      lastAudit.set(auditKey, Date.now());
      audit({ action: refresh ? 'dashboard_refreshed' : 'dashboard_viewed', actorKey: access.selfKey, actorName: user.name || user.email || null, targetType: 'dashboard', targetId: `${range.from}:${range.to}` })
        .catch(err => log.warn?.('[대시보드] 감사 기록 실패:', err?.message || err));
    }
    return send(200, body);
  }

  return { handle, compute, runDailySnapshot, clearCache: () => cache.clear() };
}
