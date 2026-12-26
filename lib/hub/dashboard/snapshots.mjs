/**
 * lib/hub/dashboard/snapshots.mjs – 2-5 단계: 매일 기록(스냅샷)과 실행 기록
 *
 * - 매일 04:30 KST(DB 백업 04:00 뒤)에 전날 하루(day)와 그 달 1일~전날(month)의 칸 값을 hub.metric_snapshots 에 남깁니다.
 * - 같은 칸·같은 기간은 한 줄입니다(다시 돌리면 덮어씀). 자동 실행은 날짜 키로 하루 한 번만(hub.job_runs.idempotency_key).
 * - 관리자(대표·정산 담당)는 날짜를 골라 수동으로 다시 계산할 수 있어요. 수동 실행도 실행 기록에 남아요.
 * - 원본 하나가 실패해도 나머지 칸은 기록하고, 실패한 원본은 실행 기록의 오류로 남아 대시보드에 보여요.
 * - 숫자와 상태만 남깁니다(직원별 표의 이름은 남기지 않음).
 */
import { UNITS, assembleDashboard, dashboardRange } from './cards.mjs';
import { runAdapters } from './routes.mjs';

export const SNAPSHOT_JOB = 'dashboard_snapshot';
const FULL_ACCESS = { canOpen: true, isOwner: true, canSeeMoney: true, canSeeAllPeople: true, units: new Set(UNITS), selfKey: 'owner', selfName: '' };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 한국 시간 날짜 'YYYY-MM-DD'에서 n일 이동 */
export function kstDay(now = new Date(), addDays = 0) {
  const d = new Date(now.getTime() + 9 * 3600 * 1000);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString().slice(0, 10);
}

/** 조립한 대시보드 → 기록할 줄 [{ unit, key, value, state, source }] (이름 없는 칸만) */
export function snapshotRows(body) {
  const rows = [];
  const push = (unit, c) => rows.push({ unit, key: c.key, value: c.value === null || c.value === undefined ? null : Math.round(Number(c.value)), state: c.state, source: c.source || null });
  for (const en of body.sections.money || []) for (const c of en.cards) push(`entity:${en.entity}`, c);
  for (const c of body.sections.customers || []) push(c.unit || 'company', c);
  for (const u of body.sections.units || []) for (const c of u.cards) push(u.unit, c);
  return rows;
}

/** 날짜 하나 기록 계획: 전날 하루와 그 달 1일~그날 */
export function snapshotPlan(date) {
  return [
    { kind: 'day', period: date, range: dashboardRange({ kind: 'custom', from: date, to: date }) },
    { kind: 'month', period: date.slice(0, 7), range: dashboardRange({ kind: 'custom', from: `${date.slice(0, 7)}-01`, to: date }) },
  ];
}

/**
 * 스냅샷 실행. deps: { pool, adapters: () => [], getTenantId, beforeRun?(date) → 결과 요약, log }
 * opts: { date 'YYYY-MM-DD', trigger 'auto'|'manual', actor }
 * 반환: { ok, skipped?, runId, result, error }
 */
export async function runSnapshot(deps, { date, trigger = 'auto', actor = '' } = {}) {
  const { pool, log = console } = deps;
  if (!pool) return { ok: false, error: 'DB 없음' };
  if (!DAY_RE.test(String(date || ''))) return { ok: false, error: '날짜를 확인해 주세요.' };
  const key = trigger === 'auto' ? `${SNAPSHOT_JOB}:${date}` : `${SNAPSHOT_JOB}:${date}:manual:${Date.now()}`;
  const ins = await pool.query(`INSERT INTO hub.job_runs (job, trigger, actor, idempotency_key) VALUES ($1,$2,$3,$4) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
    [SNAPSHOT_JOB, trigger, actor || null, key]);
  if (!ins.rows.length) return { ok: true, skipped: true };
  const runId = ins.rows[0].id;
  const result = { date, day: 0, month: 0, errors: [] };
  try {
    if (deps.beforeRun) {
      try {
        result.before = await deps.beforeRun(date);
        for (const e of result.before?.errors || []) result.errors.push(e);
      } catch (e) { result.errors.push(`매출 시트 다시 읽기: ${String(e?.message || e).slice(0, 200)}`); }
    }
    const tenantId = await deps.getTenantId();
    for (const step of snapshotPlan(date)) {
      const data = await runAdapters(deps.adapters(), { range: step.range, pool, tenantId });
      for (const s of data.sources) if (s.state === 'error') result.errors.push(`${s.name}(${step.kind === 'day' ? '하루' : '이달'}): ${s.error || s.note || '오류'}`.slice(0, 300));
      const rows = snapshotRows(assembleDashboard({ access: FULL_ACCESS, range: step.range, ...data }));
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const r of rows) {
          await client.query(
            `INSERT INTO hub.metric_snapshots (unit_code, metric_key, period_kind, period, value, state, source, captured_at, job_run_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,now(),$8)
             ON CONFLICT (unit_code, metric_key, period_kind, period) DO UPDATE SET value=EXCLUDED.value, state=EXCLUDED.state, source=EXCLUDED.source, captured_at=now(), job_run_id=EXCLUDED.job_run_id`,
            [r.unit, r.key, step.kind, step.period, r.value, r.state, r.source, runId]);
        }
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
      result[step.kind] = rows.length;
    }
    const error = result.errors.length ? `원본 ${result.errors.length}곳 실패: ${result.errors.join(' / ')}`.slice(0, 1000) : null;
    await pool.query(`UPDATE hub.job_runs SET finished_at=now(), ok=$2, result=$3, error=$4 WHERE id=$1`, [runId, !error, JSON.stringify(result), error]);
    if (error) log.warn?.(`[대시보드 기록] ${date} 일부 실패 -`, error);
    return { ok: !error, runId, result, error };
  } catch (e) {
    const message = String(e?.message || e).slice(0, 500);
    await pool.query(`UPDATE hub.job_runs SET finished_at=now(), ok=false, result=$2, error=$3 WHERE id=$1`, [runId, JSON.stringify(result), message]).catch(() => {});
    log.error?.(`[대시보드 기록] ${date} 실패 -`, message);
    return { ok: false, runId, result, error: message };
  }
}

/** 최근 n일 하루 기록(보이는 칸만). 반환: { days: [...], series: { key: [value|null...] } } */
export async function loadTrend(pool, keys, { endDate, days = 14 } = {}) {
  const list = [];
  for (let i = days - 1; i >= 0; i -= 1) { const d = new Date(`${endDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - i); list.push(d.toISOString().slice(0, 10)); }
  if (!keys.length) return { days: list, series: {} };
  const r = await pool.query(`SELECT metric_key, period, value, state FROM hub.metric_snapshots WHERE period_kind='day' AND period BETWEEN $1 AND $2 AND metric_key = ANY($3::text[])`, [list[0], list[list.length - 1], keys]);
  const series = {};
  for (const row of r.rows) {
    if (!series[row.metric_key]) series[row.metric_key] = list.map(() => null);
    const i = list.indexOf(row.period);
    if (i >= 0 && row.value !== null && ['ok', 'partial', 'stale'].includes(row.state)) series[row.metric_key][i] = Number(row.value);
  }
  return { days: list, series };
}

export async function lastRuns(pool, limit = 20) {
  const r = await pool.query(`SELECT id, job, trigger, actor, started_at, finished_at, ok, result, error FROM hub.job_runs WHERE job=$1 ORDER BY started_at DESC LIMIT $2`, [SNAPSHOT_JOB, limit]);
  return r.rows.map(x => ({ id: String(x.id), trigger: x.trigger, actor: x.actor || '', startedAt: x.started_at, finishedAt: x.finished_at, ok: x.ok, date: x.result?.date || '', error: x.error || '', counts: { day: x.result?.day || 0, month: x.result?.month || 0 } }));
}
