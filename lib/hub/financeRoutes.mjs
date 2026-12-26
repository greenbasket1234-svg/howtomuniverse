/**
 * lib/hub/financeRoutes.mjs – 2단계 통합 원장·사업별 손익 API와 자동 기록
 *
 * 보는 사람: 대표(최고관리자)와 '정산 담당' 역할(settlement.manage) — 업무 > 정산과 같은 기준입니다.
 * 자동 기록(서버 안에서 부름, 실패해도 원래 작업은 그대로):
 *  - syncSettlementMonth: 업무 > 정산에서 달을 마감했을 때
 *  - settlementReopened: 정산 마감을 풀었을 때(초안만 무효, 확정 줄은 '확인 필요')
 *  - syncExpense: 지출요청을 완료·반려·되돌림·삭제했을 때
 * 주소: /api/hub/finance/{overview,pnl,entries,entries/:id,entries/:id/void,confirm,periods/:entity/:period/(close|reopen),sync,runs,export,sheets,sheets/:id(/read)}
 */
import XLSX from 'xlsx';
import {
  FINANCE_ACCOUNTS, FINANCE_SOURCE_LABEL, REVIEW_LABEL, buildPnl, entriesFromSettlement, entryFromExpense, financeEntryFromRow, financeSheets,
  normalizeManualEntry, periodsBetween, planSync, settlementTotals, validPeriod, kstPeriodOf, parseSalesSheet, entriesFromSalesSheet,
} from './finance.mjs';
import { parseSpreadsheetId } from '../metaLeadSheets.mjs';
import { writeAudit } from './audit.mjs';
import { expenseFromRow } from '../hr.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTRY_SELECT = `SELECT e.*, b.name AS unit_name FROM hub.finance_entries e LEFT JOIN hub.business_units b ON b.code = e.unit_code`;

export function createFinanceApi(deps) {
  const { canView, sendJson, readJson, getTenantId, log = console, securityHeaders = {} } = deps;
  const pool = () => deps.pool;
  const isReady = () => Boolean(deps.isReady?.());
  const actorOf = user => ({ actorKey: user?.isOwner ? 'owner' : String(user?.id || ''), actorName: String(user?.name || user?.email || '').slice(0, 100) || null });

  async function loadMeta(q = pool()) {
    const u = await q.query(`SELECT b.code, b.name, b.status, l.code AS entity FROM hub.business_units b LEFT JOIN hub.legal_entities l ON l.id = b.legal_entity_id ORDER BY b.sort_order, b.code`);
    const e = await q.query(`SELECT code, name FROM hub.legal_entities ORDER BY CASE code WHEN 'howtom' THEN 0 WHEN 'anna' THEN 1 ELSE 2 END, name`);
    const p = await q.query(`SELECT legal_entity_code, period, closed_at, closed_by FROM hub.finance_periods WHERE closed_at IS NOT NULL`);
    const closed = new Set(p.rows.map(r => `${r.legal_entity_code}|${r.period}`));
    return {
      units: u.rows.map(r => ({ code: r.code, name: r.name, status: r.status, entity: r.entity || null })),
      entities: e.rows.map(r => ({ code: r.code, name: r.name })),
      closedPeriods: p.rows.map(r => ({ entity: r.legal_entity_code, period: r.period, closedAt: r.closed_at, closedBy: r.closed_by || '' })),
      isClosed: (entity, period) => Boolean(entity) && closed.has(`${entity}|${period}`),
    };
  }

  /** 계획(ops)을 한 트랜잭션 안에서 적용합니다. 반환: 바꾼 수 */
  async function applyOps(client, ops, sourceSystem, actorName) {
    const counts = { inserted: 0, updated: 0, voided: 0, flagged: 0 };
    for (const o of ops) {
      if (o.op === 'insert') {
        const e = o.entry;
        await client.query(
          `INSERT INTO hub.finance_entries (legal_entity_code, unit_code, period, occurred_on, direction, account, supply, vat, total, counterparty, memo,
             source_system, source_ref, source_hash, status, needs_review, original_period, adjusts_entry_id, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'draft',$15,$16,$17,$18)
           ON CONFLICT (source_system, source_ref) WHERE source_ref IS NOT NULL DO NOTHING`,
          [e.legalEntityCode || null, e.unitCode || null, e.period, e.occurredOn || null, e.direction, e.account, e.supply, e.vat, e.total, e.counterparty || null, e.memo || null,
            sourceSystem, e.sourceRef, e.hash, e.needsReview || null, e.originalPeriod || null, e.adjustsEntryId || null, `자동(${actorName || '시스템'})`]);
        counts.inserted += 1;
      } else if (o.op === 'update') {
        const e = o.entry;
        await client.query(
          `UPDATE hub.finance_entries SET legal_entity_code=$2, unit_code=$3, period=$4, occurred_on=$5, direction=$6, account=$7, supply=$8, vat=$9, total=$10,
             counterparty=$11, memo=$12, source_hash=$13, needs_review=$14, status='draft', original_period=$15, voided_at=NULL, voided_by=NULL, void_reason=NULL
           WHERE id=$1 AND status IN ('draft','void')`,
          [o.id, e.legalEntityCode || null, e.unitCode || null, e.period, e.occurredOn || null, e.direction, e.account, e.supply, e.vat, e.total,
            e.counterparty || null, e.memo || null, e.hash, e.needsReview || null, e.originalPeriod || null]);
        counts.updated += 1;
      } else if (o.op === 'void') {
        await client.query(`UPDATE hub.finance_entries SET status='void', voided_at=now(), void_reason=$2 WHERE id=$1 AND status='draft'`, [o.id, o.reason]);
        counts.voided += 1;
      } else if (o.op === 'flag') {
        await client.query(`UPDATE hub.finance_entries SET needs_review=$2 WHERE id=$1`, [o.id, o.review]);
        counts.flagged += 1;
      } else if (o.op === 'unflag') {
        await client.query(`UPDATE hub.finance_entries SET needs_review=NULL WHERE id=$1`, [o.id]);
      }
    }
    return counts;
  }

  /** 원본 범위 하나를 맞춥니다(같은 범위는 동시에 한 번만: advisory lock). */
  async function syncScope({ sourceSystem, scope, want, scopeRefs, refPrefix, refs, mode = 'sync', trigger, actorName }) {
    const run = await pool().query(`INSERT INTO hub.finance_sync_runs (trigger, source, scope, actor_name) VALUES ($1,$2,$3,$4) RETURNING id`, [trigger, sourceSystem, scope, actorName || null]);
    const runId = run.rows[0].id;
    const client = await pool().connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`hub.finance:${sourceSystem}:${scope}`]);
      const meta = await loadMeta(client);
      const r = refPrefix
        ? await client.query(`SELECT * FROM hub.finance_entries WHERE source_system=$1 AND source_ref LIKE $2 FOR UPDATE`, [sourceSystem, `${refPrefix}%`])
        : await client.query(`SELECT * FROM hub.finance_entries WHERE source_system=$1 AND split_part(source_ref, '~adj~', 1) = ANY($2::text[]) FOR UPDATE`, [sourceSystem, refs]);
      const rows = r.rows.map(financeEntryFromRow);
      const ops = planSync({ want, rows, scopeRefs: scopeRefs ?? [...new Set(rows.map(x => x.sourceRef.split('~adj~')[0]))], isClosed: meta.isClosed, mode });
      const counts = await applyOps(client, ops, sourceSystem, actorName);
      await client.query('COMMIT');
      await pool().query(`UPDATE hub.finance_sync_runs SET finished_at=now(), result=$2 WHERE id=$1`, [runId, JSON.stringify(counts)]);
      return { ok: true, ...counts };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      const message = String(error?.message || error).slice(0, 500);
      await pool().query(`UPDATE hub.finance_sync_runs SET finished_at=now(), error=$2 WHERE id=$1`, [runId, message]).catch(() => {});
      log.error?.(`[원장] ${sourceSystem} ${scope} 가져오기 실패 -`, message);
      return { ok: false, error: message };
    } finally { client.release(); }
  }

  /** 정산 한 달(마감한 계산 결과) → 원장 */
  async function syncSettlementMonth(month, computed, { trigger = 'auto', actorName = '' } = {}) {
    if (!isReady() || !pool()) return { ok: false, skipped: true };
    const want = entriesFromSettlement(month, computed);
    return syncScope({ sourceSystem: 'ad_settlement', scope: month, want, refPrefix: `${month}:`, trigger, actorName });
  }
  async function settlementReopened(month, { actorName = '', trigger = 'auto' } = {}) {
    if (!isReady() || !pool()) return { ok: false, skipped: true };
    return syncScope({ sourceSystem: 'ad_settlement', scope: month, want: [], refPrefix: `${month}:`, mode: 'reopen', trigger, actorName });
  }
  /** 지출요청 한 건 → 원장. expense: expenseFromRow 모양, 또는 { id, deleted: true } */
  async function syncExpense(expense, { trigger = 'auto', actorName = '' } = {}) {
    if (!isReady() || !pool() || !expense?.id) return { ok: false, skipped: true };
    const { entry } = entryFromExpense(expense);
    return syncScope({ sourceSystem: 'expense_request', scope: String(expense.id), want: entry ? [entry] : [], refs: [String(expense.id)], scopeRefs: [String(expense.id)], trigger, actorName });
  }

  // ---- 화면 API ----
  const rangeOf = url => {
    const now = kstPeriodOf(new Date());
    const to = validPeriod(url.searchParams.get('to')) || now;
    const from = validPeriod(url.searchParams.get('from')) || to;
    return from <= to ? { from, to } : { from: to, to: from };
  };

  async function sources(tenantId, from, to) {
    const q = pool();
    const months = await q.query(`SELECT month, status, closed_at FROM settlement_months WHERE tenant_id=$1 ORDER BY month DESC LIMIT 24`, [tenantId]).catch(() => ({ rows: [] }));
    const exp = await q.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE amount IS NULL OR amount = 0)::int AS no_amount FROM expense_requests WHERE tenant_id=$1 AND status='done'`, [tenantId]).catch(() => ({ rows: [{ n: 0, no_amount: 0 }] }));
    const last = await q.query(`SELECT DISTINCT ON (source) source, started_at, finished_at, error, result, trigger FROM hub.finance_sync_runs ORDER BY source, started_at DESC`);
    const lastBy = Object.fromEntries(last.rows.map(r => [r.source, { at: r.finished_at || r.started_at, error: r.error || '', result: r.result || {}, trigger: r.trigger }]));
    const inRange = months.rows.filter(m => m.month >= from && m.month <= to);
    return [
      { key: 'ad_settlement', unit: 'ad', name: 'HOWTOM AD · 월 정산', state: 'connected', detail: `정산을 마감하면 매출(수수료)·지급 수수료·영업수당이 초안으로 들어와요. 이 기간 마감한 달: ${inRange.filter(m => m.status === 'closed').map(m => m.month).join(', ') || '없음'}${inRange.some(m => m.status !== 'closed') ? ` · 마감 전: ${inRange.filter(m => m.status !== 'closed').map(m => m.month).join(', ')}` : ''}`, last: lastBy.ad_settlement || null },
      { key: 'expense_request', unit: null, name: '지출요청(완료한 건)', state: 'connected', detail: `완료하면 비용 초안으로 들어와요. 하우투엠 → 하우투엠 공통비, 그린바스켓 → 안나앤컴퍼니·그린바스켓, 기타 → 법인을 골라야 확정할 수 있어요. 완료한 요청 ${exp.rows[0].n}건 중 금액 없는 ${exp.rows[0].no_amount}건은 넣지 않아요.`, last: lastBy.expense_request || null },
      { key: 'car_manual', unit: 'car', name: '하우투카 매출', state: 'manual', detail: '상담 업체가 보내는 정산 자료가 아직 없어서 직접 입력으로 넣어요(계정과목: 하우투카 상담 수수료).', last: null },
      { key: 'gb_orders', unit: 'gb', name: '그린바스켓 자사몰 주문', state: 'not_connected', detail: '연동 전: 자사몰 실결제가 아직 열리지 않았어요(실제 주문 0건). 실결제가 열린 뒤 결제·환불을 원장으로 보내도록 만들어요.', last: null },
      await smartstoreSource(from, to, lastBy.sales_sheet || null),
      { key: 'studio_cost', unit: 'studio', name: '콘텐츠제작소 AI 비용', state: 'not_connected', detail: '연동 전: AI 호출 비용 집계는 아직 원장으로 가져오지 않아요.', last: null },
    ];
  }

  async function smartstoreSource(from, to, last) {
    const r = await pool().query(`SELECT period, last_error, last_read_at FROM hub.finance_sheet_links WHERE unit_code='gb' ORDER BY period`).catch(() => ({ rows: [] }));
    const inRange = r.rows.filter(x => x.period >= from && x.period <= to);
    if (!r.rows.length) return { key: 'gb_smartstore', unit: 'gb', name: '그린바스켓 스마트스토어(매출 시트)', state: 'not_connected', detail: "연동 전: 아래 '스마트스토어 매출 시트'에 달마다 시트를 등록하면 매출·원가·수수료가 초안으로 들어와요.", last };
    const bad = inRange.filter(x => x.last_error);
    const unread = inRange.filter(x => !x.last_read_at);
    const missing = periodsBetween(from, to).filter(p => !r.rows.some(x => x.period === p));
    return { key: 'gb_smartstore', unit: 'gb', name: '그린바스켓 스마트스토어(매출 시트)', state: bad.length ? 'error' : 'connected',
      detail: `시트 금액(부가세 포함)을 그대로 넣어요. 이 기간 등록한 달: ${inRange.map(x => x.period).join(', ') || '없음'}${missing.length ? ` · 시트 없음: ${missing.join(', ')}` : ''}${unread.length ? ` · 아직 안 읽음: ${unread.map(x => x.period).join(', ')}` : ''}${bad.length ? ` · 읽기 실패: ${bad.map(x => x.period).join(', ')}` : ''}`, last };
  }

  const sheetView = r => ({ id: r.id, unitCode: r.unit_code, entity: r.legal_entity_code, period: r.period, spreadsheetId: r.spreadsheet_id, sheetName: r.sheet_name, title: r.title || '',
    url: `https://docs.google.com/spreadsheets/d/${r.spreadsheet_id}/edit`, lastReadAt: r.last_read_at, lastValues: r.last_values || null, lastError: r.last_error || '' });

  /** 시트 한 달을 읽어 원장 초안으로 맞춥니다. 읽기·이름표 확인에 실패하면 원장은 그대로 두고 오류만 남겨요. */
  async function readSheetLink(link, { trigger = 'manual', actorName = '' } = {}) {
    if (!deps.readSheet) return { ok: false, error: '시트 읽기 기능이 연결되지 않았어요.' };
    let parsed; let title = link.title || null;
    try {
      const got = await deps.readSheet(link.spreadsheet_id, link.sheet_name);
      title = got.title || title;
      parsed = parseSalesSheet(got.rows);
    } catch (error) {
      const message = String(error?.message || error).slice(0, 300);
      await pool().query(`UPDATE hub.finance_sheet_links SET last_error=$2, updated_at=now() WHERE id=$1`, [link.id, message]);
      await pool().query(`INSERT INTO hub.finance_sync_runs (trigger, source, scope, actor_name, finished_at, error) VALUES ($1,'sales_sheet',$2,$3,now(),$4)`, [trigger, `${link.unit_code}:${link.period}`, actorName || null, message]);
      return { ok: false, error: message };
    }
    const values = { revenue: parsed.revenue, cogs: parsed.cogs, fees: parsed.fees, net: parsed.net };
    if (!parsed.ok) {
      const message = parsed.problems.join(' ');
      await pool().query(`UPDATE hub.finance_sheet_links SET title=$2, last_values=$3, last_error=$4, updated_at=now() WHERE id=$1`, [link.id, title, JSON.stringify(values), message]);
      await pool().query(`INSERT INTO hub.finance_sync_runs (trigger, source, scope, actor_name, finished_at, error) VALUES ($1,'sales_sheet',$2,$3,now(),$4)`, [trigger, `${link.unit_code}:${link.period}`, actorName || null, message]);
      return { ok: false, error: message, values };
    }
    const want = entriesFromSalesSheet(link.period, parsed, { sheetName: title || '' });
    const r = await syncScope({ sourceSystem: 'sales_sheet', scope: `${link.unit_code}:${link.period}`, want, refPrefix: `${link.period}:${link.unit_code}:`, trigger, actorName });
    await pool().query(`UPDATE hub.finance_sheet_links SET title=$2, last_values=$3, last_error=$4, last_read_at=CASE WHEN $5 THEN now() ELSE last_read_at END, updated_at=now() WHERE id=$1`,
      [link.id, title, JSON.stringify(values), r.ok ? null : r.error, r.ok]);
    return { ...r, values };
  }

  async function loadRows({ from, to, entity, unit, status, source, review, limit = 2000 }) {
    const where = ['e.period BETWEEN $1 AND $2']; const params = [from, to];
    const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    if (entity === 'none') where.push('e.legal_entity_code IS NULL');
    else if (entity) add('e.legal_entity_code = ?', entity);
    if (unit === 'common') where.push('e.unit_code IS NULL');
    else if (unit) add('e.unit_code = ?', unit);
    if (status === 'all') { /* 무효 포함 */ } else if (status) add('e.status = ?', status); else where.push(`e.status <> 'void'`);
    if (source) add('e.source_system = ?', source);
    if (review === '1') where.push('e.needs_review IS NOT NULL');
    params.push(Math.min(Math.max(Number(limit) || 2000, 1), 5000));
    const r = await pool().query(`${ENTRY_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.period, e.legal_entity_code NULLS LAST, e.unit_code NULLS LAST, e.direction DESC, e.account, e.supply DESC, e.id LIMIT $${params.length}`, params);
    return r.rows.map(x => ({ ...financeEntryFromRow(x), unitName: x.unit_name || '' }));
  }

  async function handle(req, res, pathname, requester) {
    if (!pathname.startsWith('/api/hub/finance')) return false;
    const send = (status, body) => { sendJson(res, status, body); return true; };
    if (!pool()) return send(400, { error: 'DATABASE_URL이 설정되지 않았습니다.' });
    if (!requester) return send(401, { error: '인증이 필요합니다.' });
    if (!canView(requester)) return send(403, { error: '원장·손익은 대표님과 정산 담당 권한이 있는 사람만 볼 수 있어요.' });
    if (!isReady()) return send(503, { error: '허브가 아직 준비되지 않았어요(마이그레이션 확인 필요).' });
    const url = new URL(req.url, 'http://local');
    const actor = actorOf(requester);
    const audit = ev => writeAudit(pool(), { ...actor, ...ev }, log);
    const tenantId = await getTenantId();

    if (req.method === 'GET' && pathname === '/api/hub/finance/overview') {
      const { from, to } = rangeOf(url);
      const meta = await loadMeta();
      const rows = await loadRows({ from, to });
      const pnl = buildPnl(rows, meta);
      const counts = {
        draft: rows.filter(r => r.status === 'draft').length,
        review: rows.filter(r => r.needsReview).length,
        confirmed: rows.filter(r => r.status === 'confirmed').length,
      };
      // 정산 대조: 마감한 달의 정산 합계 vs 원장 AD 줄
      const recon = [];
      const sm = await pool().query(`SELECT month, result FROM settlement_months WHERE tenant_id=$1 AND status='closed' AND result IS NOT NULL AND month BETWEEN $2 AND $3 ORDER BY month`, [tenantId, from, to]).catch(() => ({ rows: [] }));
      for (const m of sm.rows) {
        const t = settlementTotals(m.result);
        const mine = rows.filter(r => r.sourceSystem === 'ad_settlement' && (r.originalPeriod || r.period) === m.month);
        const sum = acc => mine.filter(r => acc.includes(r.account)).reduce((s, r) => s + r.supply, 0);
        recon.push({ month: m.month, settlement: t, ledger: { revenue: sum(['ad_agency_fee']), payouts: sum(['partner_commission', 'advertiser_commission']), allowances: sum(['sales_allowance']) } });
      }
      const periods = periodsBetween(from, to).map(p => ({ period: p, closed: meta.entities.filter(e => meta.isClosed(e.code, p)).map(e => e.code) }));
      return send(200, { from, to, pnl, counts, recon, periods, units: meta.units, entities: meta.entities, sources: await sources(tenantId, from, to),
        accounts: FINANCE_ACCOUNTS, sourceLabels: FINANCE_SOURCE_LABEL, reviewLabels: REVIEW_LABEL });
    }
    if (req.method === 'GET' && pathname === '/api/hub/finance/entries') {
      const { from, to } = rangeOf(url);
      const rows = await loadRows({ from, to, entity: url.searchParams.get('entity') || '', unit: url.searchParams.get('unit') || '', status: url.searchParams.get('status') || '',
        source: url.searchParams.get('source') || '', review: url.searchParams.get('review') || '' });
      return send(200, { from, to, items: rows });
    }
    if (req.method === 'GET' && pathname === '/api/hub/finance/runs') {
      const r = await pool().query(`SELECT id::text, started_at, finished_at, trigger, source, scope, actor_name, result, error FROM hub.finance_sync_runs ORDER BY id DESC LIMIT 50`);
      return send(200, { items: r.rows.map(x => ({ id: x.id, startedAt: x.started_at, finishedAt: x.finished_at, trigger: x.trigger, source: x.source, scope: x.scope || '', actorName: x.actor_name || '', result: x.result || {}, error: x.error || '' })) });
    }
    if (req.method === 'GET' && pathname === '/api/hub/finance/export') {
      const { from, to } = rangeOf(url);
      const entity = url.searchParams.get('entity') || 'howtom';
      const meta = await loadMeta();
      const en = meta.entities.find(e => e.code === entity);
      if (!en) return send(400, { error: '법인을 골라 주세요.' });
      const rows = await loadRows({ from, to, entity, limit: 5000 });
      const pnl = buildPnl(rows, { units: meta.units, entities: [en] });
      const book = XLSX.utils.book_new();
      for (const [name, table] of financeSheets({ from, to, entityName: en.name, rows, pnl })) {
        const sheet = XLSX.utils.aoa_to_sheet(table);
        sheet['!cols'] = (table[2] || table[0] || []).map(() => ({ wch: 16 }));
        XLSX.utils.book_append_sheet(book, sheet, name);
      }
      const out = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
      const fileName = `원장_${en.name}_${from}${from === to ? '' : `_${to}`}.xlsx`;
      await audit({ action: 'finance_exported', targetType: 'finance', targetId: `${entity}:${from}:${to}`, meta: { rows: rows.length } });
      res.writeHead(200, { ...securityHeaders, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="ledger.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}` });
      res.end(out);
      return true;
    }

    // ---- 바꾸기 ----
    if (req.method === 'POST' && pathname === '/api/hub/finance/entries') {
      const meta = await loadMeta();
      const { value, error } = normalizeManualEntry(await readJson(req), { units: meta.units });
      if (error) return send(400, { error });
      if (meta.isClosed(value.legalEntityCode, value.period)) return send(409, { error: `${value.period}은(는) 마감한 달이에요. 다음 달에 넣거나 마감을 먼저 풀어 주세요.` });
      if (value.adjustsEntryId) {
        const t = await pool().query(`SELECT status, legal_entity_code FROM hub.finance_entries WHERE id=$1`, [value.adjustsEntryId]);
        if (!t.rows[0]) return send(400, { error: '조정할 원래 줄을 찾을 수 없어요.' });
        if (t.rows[0].legal_entity_code !== value.legalEntityCode) return send(400, { error: '조정 줄은 원래 줄과 같은 법인이어야 해요.' });
      }
      const r = await pool().query(
        `INSERT INTO hub.finance_entries (legal_entity_code, unit_code, period, occurred_on, direction, account, supply, vat, total, counterparty, memo, source_system, status, adjusts_entry_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual','draft',$12,$13) RETURNING *`,
        [value.legalEntityCode, value.unitCode, value.period, value.occurredOn, value.direction, value.account, value.supply, value.vat, value.total, value.counterparty, value.memo, value.adjustsEntryId, actor.actorName]);
      const item = financeEntryFromRow(r.rows[0]);
      await audit({ action: 'finance_entry_created', unitCode: item.unitCode, targetType: 'finance_entry', targetId: item.id, after: item });
      return send(200, { item });
    }
    const entryMatch = pathname.match(/^\/api\/hub\/finance\/entries\/([0-9a-f-]{36})(\/void)?$/i);
    if (entryMatch && (req.method === 'PATCH' || req.method === 'POST')) {
      const id = entryMatch[1];
      const cur = (await pool().query(`SELECT * FROM hub.finance_entries WHERE id=$1`, [id])).rows[0];
      if (!cur) return send(404, { error: '원장 줄을 찾을 수 없어요.' });
      const before = financeEntryFromRow(cur);
      if (before.status !== 'draft') return send(409, { error: before.status === 'confirmed' ? '확정한 줄은 바꿀 수 없어요. 조정 줄을 더해 주세요.' : '무효로 한 줄이에요.' });
      const meta = await loadMeta();
      if (before.legalEntityCode && meta.isClosed(before.legalEntityCode, before.period)) return send(409, { error: '마감한 달의 줄이에요.' });
      if (entryMatch[2] && req.method === 'POST') {
        const reason = String((await readJson(req))?.reason || '').trim().slice(0, 300);
        if (!reason) return send(400, { error: '빼는 이유를 적어 주세요.' });
        await pool().query(`UPDATE hub.finance_entries SET status='void', voided_at=now(), voided_by=$2, void_reason=$3 WHERE id=$1 AND status='draft'`, [id, actor.actorName || '담당자', reason]);
        await audit({ action: 'finance_entry_voided', unitCode: before.unitCode, targetType: 'finance_entry', targetId: id, before, meta: { reason } });
        return send(200, { ok: true });
      }
      if (req.method !== 'PATCH') return send(405, { error: '지원하지 않는 요청이에요.' });
      const body = await readJson(req);
      let next;
      if (before.sourceSystem === 'manual') {
        const { value, error } = normalizeManualEntry({ ...before, ...body, adjustsEntryId: before.adjustsEntryId }, { units: meta.units });
        if (error) return send(400, { error });
        if (meta.isClosed(value.legalEntityCode, value.period)) return send(409, { error: `${value.period}은(는) 마감한 달이에요.` });
        next = value;
        await pool().query(
          `UPDATE hub.finance_entries SET legal_entity_code=$2, unit_code=$3, period=$4, occurred_on=$5, direction=$6, account=$7, supply=$8, vat=$9, total=$10, counterparty=$11, memo=$12
           WHERE id=$1 AND status='draft'`,
          [id, value.legalEntityCode, value.unitCode, value.period, value.occurredOn, value.direction, value.account, value.supply, value.vat, value.total, value.counterparty, value.memo]);
      } else {
        // 자동으로 들어온 줄은 분류(법인·사업)만 고칩니다. 금액은 원본(정산·지출요청)에서 고쳐 주세요.
        const entity = String(body?.legalEntityCode || '');
        if (!['howtom', 'anna'].includes(entity)) return send(400, { error: '법인을 골라 주세요.' });
        const unitCode = body?.unitCode ? String(body.unitCode) : null;
        if (unitCode) {
          const u = meta.units.find(x => x.code === unitCode);
          if (!u || u.entity !== entity) return send(400, { error: '사업과 법인이 맞지 않아요.' });
        }
        if (before.sourceSystem === 'ad_settlement' && (entity !== 'howtom' || unitCode !== 'ad')) return send(400, { error: '정산에서 온 줄은 하우투엠 · HOWTOM AD로 고정이에요.' });
        if (meta.isClosed(entity, before.period)) return send(409, { error: `${before.period}은(는) 그 법인의 마감한 달이에요.` });
        next = { legalEntityCode: entity, unitCode };
        await pool().query(`UPDATE hub.finance_entries SET legal_entity_code=$2, unit_code=$3, classified_by=$4, needs_review=CASE WHEN needs_review='entity_missing' THEN NULL ELSE needs_review END WHERE id=$1 AND status='draft'`,
          [id, entity, unitCode, actor.actorName || '담당자']);
      }
      const after = financeEntryFromRow((await pool().query(`SELECT * FROM hub.finance_entries WHERE id=$1`, [id])).rows[0]);
      await audit({ action: 'finance_entry_updated', unitCode: after.unitCode, targetType: 'finance_entry', targetId: id, before, after: { ...after, input: next } });
      return send(200, { item: after });
    }
    if (req.method === 'POST' && pathname === '/api/hub/finance/confirm') {
      const body = await readJson(req);
      const ids = (Array.isArray(body?.ids) ? body.ids : []).filter(x => UUID_RE.test(String(x))).slice(0, 2000);
      if (!ids.length) return send(400, { error: '확정할 줄을 골라 주세요.' });
      const meta = await loadMeta();
      const r = await pool().query(`SELECT * FROM hub.finance_entries WHERE id = ANY($1::uuid[]) AND status='draft'`, [ids]);
      const ok = []; const skipped = [];
      for (const row of r.rows.map(financeEntryFromRow)) {
        if (!row.legalEntityCode) skipped.push({ id: row.id, reason: '법인 미정' });
        else if (meta.isClosed(row.legalEntityCode, row.period)) skipped.push({ id: row.id, reason: '마감한 달' });
        else ok.push(row.id);
      }
      if (ok.length) await pool().query(`UPDATE hub.finance_entries SET status='confirmed', confirmed_by=$2, confirmed_at=now(), needs_review=NULL WHERE id = ANY($1::uuid[]) AND status='draft'`, [ok, actor.actorName || '담당자']);
      await audit({ action: 'finance_entries_confirmed', targetType: 'finance', targetId: `${ok.length}`, meta: { ids: ok.slice(0, 500), skipped: skipped.length } });
      return send(200, { confirmed: ok.length, skipped });
    }
    const periodMatch = pathname.match(/^\/api\/hub\/finance\/periods\/(howtom|anna)\/(20\d{2}-\d{2})\/(close|reopen)$/);
    if (req.method === 'POST' && periodMatch) {
      const [, entity, period, action] = periodMatch;
      if (!validPeriod(period)) return send(400, { error: '달이 올바르지 않아요.' });
      if (action === 'close') {
        const d = await pool().query(`SELECT count(*)::int AS n FROM hub.finance_entries WHERE legal_entity_code=$1 AND period=$2 AND status='draft'`, [entity, period]);
        if (d.rows[0].n) return send(409, { error: `확정하지 않은 줄 ${d.rows[0].n}개가 있어요. 확정하거나 뺀 뒤 마감해 주세요.` });
        await pool().query(`INSERT INTO hub.finance_periods (legal_entity_code, period, closed_at, closed_by) VALUES ($1,$2,now(),$3)
          ON CONFLICT (legal_entity_code, period) DO UPDATE SET closed_at=now(), closed_by=$3, updated_at=now()`, [entity, period, actor.actorName || '담당자']);
      } else {
        await pool().query(`UPDATE hub.finance_periods SET closed_at=NULL, reopened_at=now(), reopened_by=$3, updated_at=now() WHERE legal_entity_code=$1 AND period=$2`, [entity, period, actor.actorName || '담당자']);
      }
      await audit({ action: action === 'close' ? 'finance_period_closed' : 'finance_period_reopened', targetType: 'finance_period', targetId: `${entity}:${period}` });
      return send(200, { ok: true });
    }
    // 스마트스토어 매출 시트(그린바스켓): 달마다 시트 하나를 등록하고, 읽으면 원장 초안으로 맞춰요.
    if (req.method === 'GET' && pathname === '/api/hub/finance/sheets') {
      const r = await pool().query(`SELECT * FROM hub.finance_sheet_links ORDER BY period DESC, unit_code`);
      const email = deps.serviceAccountEmail ? deps.serviceAccountEmail() : '';
      return send(200, { configured: Boolean(email), serviceAccountEmail: email, items: r.rows.map(sheetView) });
    }
    if (req.method === 'POST' && pathname === '/api/hub/finance/sheets') {
      const body = await readJson(req);
      const period = validPeriod(body?.period);
      const spreadsheetId = parseSpreadsheetId(body?.url);
      if (!period) return send(400, { error: '몇 월 시트인지 골라 주세요.' });
      if (!spreadsheetId) return send(400, { error: '구글 시트 주소를 확인해 주세요.' });
      const sheetName = String(body?.sheetName || '월매출내역').replace(/[\[\]*?:/\\]/g, '').trim().slice(0, 100) || '월매출내역';
      const dup = await pool().query(`SELECT 1 FROM hub.finance_sheet_links WHERE unit_code='gb' AND period=$1`, [period]);
      if (dup.rows.length) return send(409, { error: `${period} 시트는 이미 등록되어 있어요. 바꾸려면 먼저 지워 주세요.` });
      const ins = await pool().query(`INSERT INTO hub.finance_sheet_links (legal_entity_code, unit_code, period, spreadsheet_id, sheet_name, created_by) VALUES ('anna','gb',$1,$2,$3,$4) RETURNING *`,
        [period, spreadsheetId, sheetName, actor.actorName || null]);
      await audit({ action: 'finance_sheet_added', targetType: 'finance_sheet', targetId: `gb:${period}` });
      const read = await readSheetLink(ins.rows[0], { actorName: actor.actorName });
      const cur = await pool().query(`SELECT * FROM hub.finance_sheet_links WHERE id=$1`, [ins.rows[0].id]);
      return send(200, { item: sheetView(cur.rows[0]), read });
    }
    const sheetMatch = pathname.match(/^\/api\/hub\/finance\/sheets\/([0-9a-f-]{36})(\/read)?$/i);
    if (sheetMatch) {
      const cur = await pool().query(`SELECT * FROM hub.finance_sheet_links WHERE id=$1`, [sheetMatch[1]]);
      const link = cur.rows[0];
      if (!link) return send(404, { error: '등록된 시트가 없어요.' });
      if (req.method === 'POST' && sheetMatch[2]) {
        const read = await readSheetLink(link, { actorName: actor.actorName });
        const after = await pool().query(`SELECT * FROM hub.finance_sheet_links WHERE id=$1`, [link.id]);
        return send(read.ok ? 200 : 422, { item: sheetView(after.rows[0]), read, error: read.ok ? undefined : read.error });
      }
      if (req.method === 'DELETE' && !sheetMatch[2]) {
        // 연결을 지우면 그 달 시트에서 온 초안 줄은 무효가 되고, 확정한 줄은 되돌리는 조정 줄(초안)이 생겨요.
        const r = await syncScope({ sourceSystem: 'sales_sheet', scope: `${link.unit_code}:${link.period}`, want: [], refPrefix: `${link.period}:${link.unit_code}:`, trigger: 'manual', actorName: actor.actorName });
        if (!r.ok) return send(500, { error: `원장 정리에 실패해서 시트 연결을 그대로 두었어요: ${r.error}` });
        await pool().query(`DELETE FROM hub.finance_sheet_links WHERE id=$1`, [link.id]);
        await audit({ action: 'finance_sheet_removed', targetType: 'finance_sheet', targetId: `gb:${link.period}` });
        return send(200, { ok: true, ...r });
      }
      return send(405, { error: '지원하지 않는 요청이에요.' });
    }
    // 수동 실행: 마감한 정산 달과 완료한 지출요청을 다시 맞춥니다(같은 것을 여러 번 눌러도 줄은 하나).
    if (req.method === 'POST' && pathname === '/api/hub/finance/sync') {
      const body = await readJson(req);
      const from = validPeriod(body?.from);
      if (!from) return send(400, { error: '언제부터 가져올지 달을 골라 주세요.' });
      const what = Array.isArray(body?.sources) ? body.sources : ['ad_settlement', 'expense_request', 'sales_sheet'];
      const result = { months: [], expenses: { done: 0, removed: 0, errors: 0 }, errors: [] };
      if (what.includes('ad_settlement')) {
        const sm = await pool().query(`SELECT month, status, result FROM settlement_months WHERE tenant_id=$1 AND month >= $2 ORDER BY month`, [tenantId, from]);
        for (const m of sm.rows) {
          const r = m.status === 'closed' && m.result
            ? await syncSettlementMonth(m.month, m.result, { trigger: 'manual', actorName: actor.actorName })
            : await settlementReopened(m.month, { actorName: actor.actorName, trigger: 'manual' });
          result.months.push({ month: m.month, closed: m.status === 'closed', ...r });
          if (!r.ok) result.errors.push(`${m.month} 정산: ${r.error}`);
        }
      }
      if (what.includes('expense_request')) {
        // 완료한 요청 + 이미 원장에 있는 요청(취소·삭제된 것 정리)
        const ex = await pool().query(
          `SELECT * FROM expense_requests
            WHERE tenant_id=$1 AND status='done' AND to_char(COALESCE(handled_at AT TIME ZONE 'Asia/Seoul', due_on::timestamp, requested_on::timestamp, created_at AT TIME ZONE 'Asia/Seoul'), 'YYYY-MM') >= $2`, [tenantId, from]);
        const known = await pool().query(`SELECT DISTINCT split_part(source_ref, '~adj~', 1) AS ref FROM hub.finance_entries WHERE source_system='expense_request' AND status <> 'void'`);
        const seen = new Set();
        const toExpense = x => expenseFromRow(x);
        for (const x of ex.rows) {
          seen.add(String(x.id));
          const r = await syncExpense(toExpense(x), { trigger: 'manual', actorName: actor.actorName });
          if (r.ok) result.expenses.done += 1; else { result.expenses.errors += 1; result.errors.push(`지출 ${x.title}: ${r.error}`); }
        }
        const stale = known.rows.map(r => r.ref).filter(ref => !seen.has(ref) && UUID_RE.test(ref));
        if (stale.length) {
          const cur = await pool().query(`SELECT * FROM expense_requests WHERE tenant_id=$1 AND id = ANY($2::uuid[])`, [tenantId, stale]);
          const byId = new Map(cur.rows.map(x => [String(x.id), x]));
          for (const ref of stale) {
            const x = byId.get(ref);
            if (x && x.status === 'done') continue; // 기간 밖의 완료 건은 그대로
            const r = await syncExpense(x ? toExpense(x) : { id: ref, deleted: true }, { trigger: 'manual', actorName: actor.actorName });
            if (r.ok) result.expenses.removed += 1; else result.errors.push(`지출 ${ref}: ${r.error}`);
          }
        }
      }
      if (what.includes('sales_sheet')) {
        result.sheets = [];
        const links = await pool().query(`SELECT * FROM hub.finance_sheet_links WHERE period >= $1 ORDER BY period`, [from]);
        for (const l of links.rows) {
          const r = await readSheetLink(l, { actorName: actor.actorName });
          result.sheets.push({ period: l.period, ok: r.ok, error: r.error || '' });
          if (!r.ok) result.errors.push(`${l.period} 매출 시트: ${r.error}`);
        }
      }
      await audit({ action: 'finance_synced', targetType: 'finance', targetId: from, meta: { months: result.months.length, expenses: result.expenses, errors: result.errors.length } });
      return send(200, result);
    }
    return send(404, { error: '없는 주소예요.' });
  }

  /** 매일 기록 전에: 등록한 매출 시트 중 그 달·전달 시트를 다시 읽어요(자동). */
  async function readSheetsForDate(date) {
    if (!isReady() || !pool()) return { sheets: [], errors: [] };
    const month = String(date).slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const links = await pool().query(`SELECT * FROM hub.finance_sheet_links WHERE period = ANY($1::text[]) ORDER BY period`, [[prev, month]]);
    const out = { sheets: [], errors: [] };
    for (const l of links.rows) {
      const r = await readSheetLink(l, { trigger: 'auto', actorName: '매일 기록' });
      out.sheets.push({ period: l.period, ok: r.ok });
      if (!r.ok) out.errors.push(`${l.period} 매출 시트: ${r.error}`);
    }
    return out;
  }

  return { handle, syncSettlementMonth, settlementReopened, syncExpense, loadMeta, readSheetLink, readSheetsForDate };
}
