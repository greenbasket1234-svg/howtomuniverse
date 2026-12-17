/**
 * reportSheets.mjs – 광고주 데일리 보고 구글 시트와 유니버스 데이터를 맞추는 순수 함수 모음
 *
 * 광고주마다 이미 쓰고 있는 보고 시트(월별 탭, A열 = 항목 이름, 한 줄에 날짜, 날짜마다 한 열)를 그대로 씁니다.
 * - 유니버스가 매체 데이터(메타·구글·네이버 광고비·매출 등)로 '자동값'을 채웁니다.
 * - 마케터가 화면에서 고친 값은 '수정값'으로 따로 저장해서, 다음 수집이 와도 덮어쓰지 않습니다.
 *   보이는 값 = 수정값이 있으면 수정값, 없으면 자동값.
 * - 시트에 쓸 때는 입력 칸에만 씁니다. 수식이 들어 있는 칸(합계·ROAS 등)은 절대 건드리지 않고,
 *   유니버스에 값이 없는 칸(직접 입력 항목인데 아무도 안 고친 칸)도 건드리지 않습니다.
 */

/** 처리 기록(activity_logs.action) */
export const REPORT_SHEET_PUSH_ACTION = 'report_sheet_push';

/** 월별 탭 이름 기본 형식. {YYYY} 연도, {M} 월(앞 0 없음), {MM} 월(두 자리) */
export const DEFAULT_TAB_PATTERN = '{YYYY}년 {M}월';

/** 시트를 읽는 범위(이보다 큰 보고 시트는 아직 없음) */
export const SHEET_READ_RANGE = 'A1:BZ300';

/**
 * 시트 한 줄을 유니버스의 어떤 값으로 채울지.
 * manual = 유니버스가 자동으로 채우지 않음(마케터가 고친 값만 보냄), skip = 이 줄은 시트에 쓰지 않음.
 */
export const REPORT_SHEET_SOURCES = [
  { key: 'meta.revenue', label: '메타 구매 매출', channel: 'meta', metric: 'revenue' },
  { key: 'meta.spend', label: '메타 광고비', channel: 'meta', metric: 'spend' },
  { key: 'meta.purchases', label: '메타 구매 수', channel: 'meta', metric: 'purchases' },
  { key: 'meta.leads', label: '메타 DB 수', channel: 'meta', metric: 'dbCount' },
  { key: 'google.revenue', label: '구글 전환 매출', channel: 'google', metric: 'revenue' },
  { key: 'google.spend', label: '구글 광고비', channel: 'google', metric: 'spend' },
  { key: 'google.purchases', label: '구글 전환 수', channel: 'google', metric: 'purchases' },
  { key: 'naver.revenue', label: '네이버 검색광고 매출', channel: 'naver', metric: 'revenue' },
  { key: 'naver.spend', label: '네이버 검색광고 광고비', channel: 'naver', metric: 'spend' },
  { key: 'naver.purchases', label: '네이버 검색광고 전환 수', channel: 'naver', metric: 'purchases' },
  { key: 'ga4.revenue', label: '자사몰 매출 (GA4)', channel: 'ga4', metric: 'revenue' },
  { key: 'ga4.purchases', label: '자사몰 구매 수 (GA4)', channel: 'ga4', metric: 'purchases' },
  { key: 'manual', label: '직접 입력', channel: null, metric: null },
  { key: 'skip', label: '시트에 쓰지 않음', channel: null, metric: null },
];
const SOURCE_KEYS = new Set(REPORT_SHEET_SOURCES.map(s => s.key));
export const REPORT_SHEET_CHANNELS = ['meta', 'google', 'naver'];

export function isSourceKey(key) { return SOURCE_KEYS.has(String(key ?? '')); }
export function sourceInfo(key) { return REPORT_SHEET_SOURCES.find(s => s.key === key) || null; }

/** 항목 이름 비교용(띄어쓰기·대소문자 무시) */
export function normalizeLabel(label) {
  return String(label ?? '').replace(/\s+/g, '').toLowerCase().slice(0, 120);
}

/**
 * 항목 이름만 보고 처음 고를 값. 확실한 것만 자동으로 잇고, 나머지는 직접 입력으로 둡니다.
 * (예: GFA·카카오 매출은 유니버스에 연동이 없어 직접 입력, 자사몰 매출은 GA4)
 */
export function guessSource(label) {
  const s = normalizeLabel(label);
  if (!s) return 'skip';
  // 자사몰(플렉스지·카페24·아임웹 등) 전체 매출은 GA4 구매 매출로 채웁니다.
  if (/자사몰|플[랙렉]스지|flexg|카페24|cafe24|아임웹|imweb|ga4/.test(s) && !/roas|광고비|비용|률|율/.test(s)) {
    if (/매출|revenue/.test(s)) return 'ga4.revenue';
    if (/구매|주문/.test(s)) return 'ga4.purchases';
  }
  const ch = /^(메타|meta|페이스북|facebook)/.test(s) ? 'meta'
    : /^(구글|google)/.test(s) ? 'google'
    : /^(네이버|naver)(검색|sa|파워링크)?/.test(s) && !/gfa/.test(s) ? 'naver'
    : null;
  if (!ch) return 'manual';
  if (/roas|cpc|cpa|ctr|률|율|단가/.test(s)) return 'manual';
  if (/광고비|비용|소진|spend/.test(s)) return `${ch}.spend`;
  if (/매출|revenue|전환값/.test(s)) return `${ch}.revenue`;
  if (ch === 'meta' && /db|리드|잠재/.test(s)) return 'meta.leads';
  if (/구매|전환/.test(s)) return `${ch}.purchases`;
  return 'manual';
}

/** 'YYYY-MM' 형식인지 */
export function isMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** 월별 탭 이름 */
export function tabNameFor(pattern, month) {
  const [y, m] = String(month).split('-');
  const p = String(pattern || DEFAULT_TAB_PATTERN);
  return p.replace(/\{YYYY\}/g, y).replace(/\{MM\}/g, m).replace(/\{M\}/g, String(Number(m)));
}

/** 탭 이름 형식 정리. {YYYY}와 {M}/{MM}이 없으면 기본 형식. */
export function normalizeTabPattern(pattern) {
  const s = String(pattern ?? '').replace(/[[\]*?:/\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!s.includes('{YYYY}') || !/\{MM?\}/.test(s)) return DEFAULT_TAB_PATTERN;
  return s;
}

export function daysOfMonth(month) {
  const [y, m] = String(month).split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
}

/** 구글 시트 날짜(일련번호, 1899-12-30 기준) 또는 글자 날짜를 'YYYY-MM-DD'로. 날짜가 아니면 null. */
export function parseSheetDate(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 30000 && value < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})\s*일?\.?$/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : null;
}

/** 0부터 센 열 번호 → 'A', 'B', … 'AA' */
export function colLetter(index) {
  let n = index + 1;
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** 시트 칸 값을 숫자로. '₩1,234', '12%', '' 등. 숫자가 아니면 null. */
export function cellNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const s = String(value ?? '').replace(/[₩,\s원]/g, '');
  if (!s) return null;
  const n = Number(s.replace(/%$/, ''));
  if (!Number.isFinite(n)) return null;
  return s.endsWith('%') ? n / 100 : n;
}

const isFormula = (v) => typeof v === 'string' && v.trim().startsWith('=');

/**
 * 시트 탭을 읽어 구조를 찾습니다.
 * @param {any[][]} values 값(UNFORMATTED_VALUE)
 * @param {any[][]} formulas 같은 범위의 수식(FORMULA)
 * @param {string} month 'YYYY-MM'
 * @returns {{ found: boolean, reason?: string, headerRow?: number, labelCol?: number,
 *   dateCols?: Record<string, number>, rows?: { row: number, label: string, key: string, formulaRow: boolean, cells: Record<string, { value: number|null, formula: boolean }> }[] }}
 *   row/col은 0부터 센 번호입니다.
 */
export function parseSheetLayout(values, formulas, month) {
  const vals = Array.isArray(values) ? values : [];
  const fms = Array.isArray(formulas) ? formulas : [];
  const monthDays = new Set(daysOfMonth(month));
  let headerRow = -1;
  let dateCols = {};
  for (let r = 0; r < Math.min(vals.length, 15); r++) {
    const found = {};
    (vals[r] || []).forEach((v, c) => {
      const iso = parseSheetDate(v);
      if (iso && monthDays.has(iso) && found[iso] === undefined) found[iso] = c;
    });
    if (Object.keys(found).length >= 3) { headerRow = r; dateCols = found; break; }
  }
  if (headerRow < 0) return { found: false, reason: `${month} 날짜가 한 줄에 나란히 있는 줄을 찾지 못했어요.` };
  const firstDateCol = Math.min(...Object.values(dateCols));
  // 항목 이름 열: 날짜 열보다 왼쪽에서, 아래 줄에 글자가 가장 많은 열
  let labelCol = 0;
  let best = -1;
  for (let c = 0; c < firstDateCol; c++) {
    let count = 0;
    for (let r = headerRow + 1; r < vals.length; r++) {
      const v = vals[r]?.[c];
      if (typeof v === 'string' && v.trim() && cellNumber(v) === null) count++;
    }
    if (count > best) { best = count; labelCol = c; }
  }
  const rows = [];
  const seen = new Set();
  for (let r = headerRow + 1; r < vals.length; r++) {
    const label = String(vals[r]?.[labelCol] ?? '').trim();
    if (!label) continue;
    const key = normalizeLabel(label);
    if (seen.has(key)) continue; // 같은 이름이 두 번 나오면 위쪽 줄만 씁니다.
    seen.add(key);
    const cells = {};
    let formulaCount = 0;
    for (const [iso, c] of Object.entries(dateCols)) {
      const f = isFormula(fms[r]?.[c]);
      if (f) formulaCount++;
      cells[iso] = { value: cellNumber(vals[r]?.[c]), formula: f };
    }
    rows.push({ row: r, label, key, formulaRow: formulaCount > 0 && formulaCount >= Object.keys(dateCols).length / 2, cells });
  }
  return { found: true, headerRow, labelCol, dateCols, rows };
}

/**
 * daily_metrics 줄들 → { 'meta.spend': { '2026-12-01': 123 }, ... }
 * 데이터 줄이 있는 날만 들어갑니다(줄이 없는 날은 '아직 모름'이라 시트에 쓰지 않음).
 */
export function autoValuesFromMetrics(metricRows) {
  const out = {};
  for (const src of REPORT_SHEET_SOURCES) if (src.channel) out[src.key] = {};
  for (const r of Array.isArray(metricRows) ? metricRows : []) {
    const date = String(r?.date ?? '').slice(0, 10);
    for (const src of REPORT_SHEET_SOURCES) {
      if (!src.channel || src.channel !== r?.channel) continue;
      const n = Number(r?.[src.metric] ?? 0);
      out[src.key][date] = (out[src.key][date] || 0) + (Number.isFinite(n) ? n : 0);
    }
  }
  return out;
}

/** 원 단위 값은 정수로, 수는 그대로(소수 둘째 자리) */
export function roundForSheet(sourceKey, value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  const n = Number(value);
  return String(sourceKey).endsWith('.spend') || String(sourceKey).endsWith('.revenue') ? Math.round(n) : Math.round(n * 100) / 100;
}

/**
 * 화면에 보여줄 표.
 * @param {ReturnType<typeof parseSheetLayout>|null} layout 시트가 없으면 null(유니버스 항목만)
 * @param {Record<string,string>} rowMap 항목 이름(normalizeLabel) → 출처 key. 없으면 guessSource.
 * @param {Record<string, Record<string, number>>} auto autoValuesFromMetrics 결과
 * @param {{ rowKey: string, date: string, value: number }[]} edits 수정값
 * @param {string} month
 */
export function buildReportGrid(layout, rowMap, auto, edits, month) {
  const dates = daysOfMonth(month);
  const editMap = new Map();
  for (const e of Array.isArray(edits) ? edits : []) editMap.set(`${e.rowKey}|${e.date}`, Number(e.value));
  const map = rowMap && typeof rowMap === 'object' ? rowMap : {};
  const baseRows = layout?.found
    ? layout.rows.map(r => ({ label: r.label, key: r.key, sheetRow: r.row, formulaRow: r.formulaRow, sheetCells: r.cells }))
    : REPORT_SHEET_SOURCES.filter(s => s.channel).map(s => ({ label: s.label, key: normalizeLabel(s.label), sheetRow: null, formulaRow: false, sheetCells: null, fixedSource: s.key }));
  const rows = baseRows.map(r => {
    const source = r.formulaRow ? 'formula' : (r.fixedSource || (isSourceKey(map[r.key]) ? map[r.key] : guessSource(r.label)));
    const autoByDate = source !== 'formula' && sourceInfo(source)?.channel ? (auto?.[source] || {}) : {};
    const cells = dates.map(date => {
      const sheetCell = r.sheetCells?.[date];
      const autoValue = autoByDate[date] !== undefined ? roundForSheet(source, autoByDate[date]) : null;
      const editKey = `${r.key}|${date}`;
      const edit = editMap.has(editKey) ? editMap.get(editKey) : null;
      const value = r.formulaRow ? null : (edit ?? autoValue);
      return {
        date,
        auto: autoValue,
        edit,
        value,
        sheet: sheetCell ? sheetCell.value : null,
        formula: Boolean(sheetCell?.formula) || r.formulaRow,
        inSheet: Boolean(sheetCell),
      };
    });
    return { label: r.label, key: r.key, source, formulaRow: r.formulaRow, sheetRow: r.sheetRow, cells };
  });
  return { dates, rows };
}

/**
 * 시트에 쓸 칸. 수식 칸·시트에 없는 날짜·값이 없는 칸·'쓰지 않음' 줄은 빼고, 시트 값과 다른 칸만.
 * @param {ReturnType<typeof buildReportGrid>} grid
 * @param {ReturnType<typeof parseSheetLayout>} layout
 * @param {string} tabName
 * @param {{ from?: string, to?: string }} range 이 날짜 사이만(둘 다 포함)
 */
export function planSheetWrites(grid, layout, tabName, range = {}) {
  if (!layout?.found) return [];
  const out = [];
  for (const row of grid.rows) {
    if (row.formulaRow || row.source === 'skip' || row.source === 'formula' || row.sheetRow === null) continue;
    for (const cell of row.cells) {
      if (range.from && cell.date < range.from) continue;
      if (range.to && cell.date > range.to) continue;
      if (!cell.inSheet || cell.formula || cell.value === null || cell.value === undefined) continue;
      const before = cell.sheet;
      // 원 단위 금액은 1원 미만 차이(시트에 소수로 적힌 값 등)는 같은 값으로 봅니다.
      const tolerance = Math.abs(Number(cell.value)) >= 100 ? 1 : 0.005;
      if (before !== null && Math.abs(Number(before) - Number(cell.value)) < tolerance) continue;
      const col = layout.dateCols[cell.date];
      if (col === undefined) continue;
      out.push({
        range: `'${String(tabName).replace(/'/g, "''")}'!${colLetter(col)}${row.sheetRow + 1}`,
        label: row.label, rowKey: row.key, date: cell.date, before, after: cell.value, edited: cell.edit !== null,
      });
    }
  }
  return out;
}

/** 수정값 입력 정리. 숫자가 아니면 null(= 수정값 지우기) */
export function normalizeEditValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = cellNumber(value);
  return n === null || Math.abs(n) > 1e13 ? null : Math.round(n * 100) / 100;
}
