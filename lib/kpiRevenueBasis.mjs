/**
 * kpiRevenueBasis.mjs – KPI(매출성장 ROAS) 매출 기준을 광고주마다 고르는 순수 함수 모음
 *
 * - media(기본): 매체가 알려 준 전환 매출(메타·구글·네이버 구매 매출 합계) ÷ 광고비
 * - store: 자사몰 매출 ÷ 전체 광고비. 자사몰만 운영하는 퍼포먼스 광고주(예: 땡큐파머스)용.
 *
 * 자사몰 매출은 날짜마다 아래 순서로 첫 번째 값을 씁니다.
 *   1) 자사몰 API(예정: FLEXG 등. 연동되면 apiByDate로 넘겨 주면 됩니다)
 *   2) 시트 데일리 보고에서 마케터가 입력·수정한 값
 *   3) GA4 구매 매출(광고주에 GA4가 연결돼 있을 때만)
 *   4) 연결된 보고 시트의 자사몰 매출 칸에 이미 적힌 값
 * 아무 값도 없는 날은 '미입력'으로 두고, ROAS·달성률 계산에서 그날 광고비도 함께 뺍니다.
 */
import { guessSource } from './reportSheets.mjs';

export const KPI_REVENUE_BASES = ['media', 'store'];
export const KPI_REVENUE_BASIS_LABEL = { media: '매체 전환 매출', store: '자사몰 매출' };
export const STORE_REVENUE_SOURCE_LABEL = { api: '자사몰 연동', edit: '직접 입력', ga4: 'GA4', sheet: '보고 시트' };
/** 한 번에 물을 수 있는 최대 기간(KPI 화면은 90일) */
export const STORE_REVENUE_MAX_DAYS = 92;
/** 같은 광고주·월 자사몰 매출을 다시 읽기 전 기다리는 시간 */
export const STORE_REVENUE_CACHE_MS = 10 * 60 * 1000;

export function normalizeRevenueBasis(value) {
  return KPI_REVENUE_BASES.includes(String(value ?? '')) ? String(value) : 'media';
}

function isIsoDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')); }

/** from~to(둘 다 포함, YYYY-MM-DD)가 걸친 달 목록. 잘못됐거나 너무 길면 null. */
export function monthsBetween(from, to) {
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) return null;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if ((b - a) / 86400000 + 1 > STORE_REVENUE_MAX_DAYS) return null;
  const out = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endKey = to.slice(0, 7);
  for (let guard = 0; guard < 24; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(key);
    if (key === endKey) break;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/**
 * 시트 데일리 보고 표(buildReportGrid 결과)에서 자사몰 매출 줄을 고릅니다.
 * GA4 매출로 이어진 줄이 먼저, 없으면 이름이 자사몰 매출로 보이는 줄(직접 입력으로 바꾼 경우).
 */
export function pickStoreRevenueRow(grid) {
  const rows = Array.isArray(grid?.rows) ? grid.rows.filter(r => r && !r.formulaRow && r.source !== 'formula' && r.source !== 'skip') : [];
  return rows.find(r => r.source === 'ga4.revenue') || rows.find(r => guessSource(r.label) === 'ga4.revenue') || null;
}

/**
 * 표의 자사몰 매출 줄 → { 'YYYY-MM-DD': { value, source } }. 값이 없는 날은 넣지 않습니다.
 * @param {any} grid buildReportGrid 결과
 * @param {Record<string, number>} [apiByDate] 자사몰 API 값(있으면 가장 먼저)
 */
export function storeRevenueFromGrid(grid, apiByDate = {}) {
  const out = {};
  const row = pickStoreRevenueRow(grid);
  const fromGa4 = row?.source === 'ga4.revenue';
  for (const cell of Array.isArray(row?.cells) ? row.cells : []) {
    const date = String(cell?.date ?? '');
    if (!isIsoDate(date)) continue;
    const pick = [
      ['edit', cell.edit],
      ['ga4', fromGa4 ? cell.auto : null],
      ['sheet', cell.sheet],
    ].find(([, v]) => v !== null && v !== undefined && Number.isFinite(Number(v)));
    if (pick) out[date] = { value: Math.round(Number(pick[1])), source: pick[0] };
  }
  for (const [date, v] of Object.entries(apiByDate || {})) {
    if (isIsoDate(date) && v !== null && v !== undefined && Number.isFinite(Number(v))) out[date] = { value: Math.round(Number(v)), source: 'api' };
  }
  return out;
}

/** 여러 달 결과를 합치고 from~to 밖은 뺍니다. */
export function mergeStoreRevenue(parts, from, to) {
  const out = {};
  for (const part of Array.isArray(parts) ? parts : []) {
    for (const [date, v] of Object.entries(part || {})) {
      if (date >= from && date <= to) out[date] = v;
    }
  }
  return out;
}

/**
 * 자사몰 기준 ROAS 요약. 매출이 입력된 날만 셉니다(그날 광고비만 분모에).
 * @param {{ date: string, spend: number }[]} rows 날짜별 전체 광고비
 * @param {Record<string, { value: number }>} store 날짜별 자사몰 매출
 */
export function storeRoasSummary(rows, store) {
  let spend = 0;
  let revenue = 0;
  let entered = 0;
  const list = Array.isArray(rows) ? rows : [];
  for (const r of list) {
    const s = store?.[r.date];
    if (!s) continue;
    entered += 1;
    revenue += Number(s.value) || 0;
    spend += Number(r.spend) || 0;
  }
  return { spend, revenue, entered, total: list.length, roas: spend > 0 ? (revenue / spend) * 100 : 0 };
}
