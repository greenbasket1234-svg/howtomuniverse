/**
 * lib/hub/dashboard/moneyAdapter.mjs – 2-4 단계: 매출·비용·이익 칸(법인별, 정산 담당과 대표만 봄)
 *
 * - 원본은 통합 원장(hub.finance_entries)입니다. 원장에는 업무 > 정산 마감(AD), 지출요청 완료, 스마트스토어 매출 시트, 직접 입력이 들어와요.
 * - 원장은 달 단위라, 고른 기간이 걸친 달 전체로 계산해요(칸 설명에 적음).
 * - 하우투엠과 안나앤컴퍼니는 따로 계산하고 합계를 만들지 않아요.
 * - 확정 전 초안이 섞이면 '일부'(partial)로 표시하고 초안 금액을 적어요.
 */
import { buildPnl, financeEntryFromRow } from '../finance.mjs';
import { monthsOf } from './adapters.mjs';

const MISSING = new Set(['42P01', '42703']);
const won = v => `${Math.round(Number(v) || 0).toLocaleString('ko-KR')}원`;

async function loadPnl(pool, months) {
  const u = await pool.query(`SELECT b.code, b.name, b.status, l.code AS entity FROM hub.business_units b LEFT JOIN hub.legal_entities l ON l.id = b.legal_entity_id ORDER BY b.sort_order, b.code`);
  const e = await pool.query(`SELECT code, name FROM hub.legal_entities`);
  const r = await pool.query(`SELECT * FROM hub.finance_entries WHERE period = ANY($1::text[]) AND status <> 'void'`, [months]);
  const rows = r.rows.map(financeEntryFromRow);
  const meta = { units: u.rows.map(x => ({ code: x.code, name: x.name, status: x.status, entity: x.entity || null })), entities: e.rows.map(x => ({ code: x.code, name: x.name })) };
  return { pnl: buildPnl(rows, meta), rows };
}

/** 법인 하나의 손익 → 칸 4개 */
export function moneyValues(entityCode, en, rows, { months, compareEn = null, partialRange = false } = {}) {
  const keys = ['revenue', 'cost', 'contribution', 'net'].map(k => `money.${entityCode}.${k}`);
  const mine = rows.filter(r => r.legalEntityCode === entityCode);
  if (!en || !mine.length) {
    const note = `원장에 ${months.join(', ')} 기록이 없어요. 정산 마감·지출요청 완료·매출 시트를 읽으면 들어와요.`;
    return Object.fromEntries(keys.map(k => [k, { state: 'not_connected', note }]));
  }
  const total = b => ({ revenue: b.revenue + b.draftRevenue, cost: b.cost + b.draftCost });
  const sumUnits = x => x.units.reduce((s, u) => s + (u.revenue + u.draftRevenue) - (u.cost + u.draftCost), 0);
  const t = total(en.total);
  const draft = en.total.draftRevenue + en.total.draftCost;
  const review = mine.filter(r => r.needsReview).length;
  const state = draft ? 'partial' : 'ok';
  const sources = [...new Set(mine.map(r => r.sourceSystem))];
  const vatMixed = sources.includes('sales_sheet');
  const notes = [
    `${months.length === 1 ? months[0] : `${months[0]}~${months[months.length - 1]}`} 원장 기준${partialRange ? '(달 전체)' : ''}`,
    draft ? `확정 전 초안 포함(매출 ${won(en.total.draftRevenue)}, 비용 ${won(en.total.draftCost)})` : '모두 확정',
    review ? `확인 필요 ${review}줄` : '',
    vatMixed ? '스마트스토어 시트 금액은 부가세 포함' : '',
  ].filter(Boolean).join(' · ');
  const cmp = compareEn ? { ...total(compareEn.total), contribution: sumUnits(compareEn), net: total(compareEn.total).revenue - total(compareEn.total).cost } : null;
  const v = { revenue: t.revenue, cost: t.cost, contribution: sumUnits(en), net: t.revenue - t.cost };
  const link = '/company/finance';
  const out = {};
  for (const k of ['revenue', 'cost', 'contribution', 'net']) {
    out[`money.${entityCode}.${k}`] = { state, value: v[k], compare: cmp ? cmp[k] : null, source: '통합 원장', note: notes, link };
  }
  out[`money.${entityCode}.net`].note = `${notes} · 공통비(사업에 배분하지 않은 비용) ${won(total(en.common).cost)} 포함`;
  return out;
}

export function createMoneyAdapter() {
  return {
    key: 'finance', name: '통합 원장(매출·비용)', money: true,
    async run({ range, pool }) {
      if (!pool) return { state: 'not_connected', values: {} };
      const months = monthsOf(range.from, range.to);
      const prevMonths = range.prev ? monthsOf(range.prev.from, range.prev.to).filter(m => !months.includes(m)) : [];
      let cur; let prev = null;
      try {
        cur = await loadPnl(pool, months);
        if (prevMonths.length) prev = await loadPnl(pool, prevMonths);
      } catch (e) {
        if (MISSING.has(e?.code)) return { state: 'not_connected', values: {}, note: '원장 표가 아직 없어요(마이그레이션 전).' };
        throw e;
      }
      const lastDay = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
      const partialRange = range.from !== `${months[0]}-01` || range.to !== lastDay(months[months.length - 1]);
      const values = {};
      for (const code of ['howtom', 'anna']) {
        const en = cur.pnl.entities.find(x => x.code === code);
        const cen = prev ? prev.pnl.entities.find(x => x.code === code) : null;
        const prevHas = prev ? prev.rows.some(r => r.legalEntityCode === code) : false;
        Object.assign(values, moneyValues(code, en, cur.rows, { months, compareEn: prevHas ? cen : null, partialRange }));
      }
      const un = cur.pnl.unclassified;
      return { values, note: un.count ? `법인을 정하지 않은 원장 줄 ${un.count}개(비용 ${won(un.cost)})는 어느 법인에도 넣지 않았어요.` : '' };
    },
  };
}
