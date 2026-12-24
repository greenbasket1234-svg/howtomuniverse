/** 플러스 서비스 > 렌트카 디비 시트의 자료형, 열, 붙여넣기 해석 (화면은 RentcarLeadsPage.tsx) */

export type LeadStatus = 'new' | 'valid' | 'invalid_number' | 'invalid_duplicate' | 'invalid_other';
export type LeadStage = 'todo' | 'absent' | 'talking' | 'quoted' | 'won' | 'lost';
export type Partner = { id: string; name: string; active: boolean };
/** 고객이 다른 업체에서 받은 견적을 점검한 결과. 금액은 원 단위, missing은 항목 키입니다. */
export type QuoteCheck = { car: string; monthly: number | null; months: number | null; prepay: number | null; deposit: number | null; missing: string[] };
export type Lead = {
  id: string; name: string; phone: string; customerType: string; term: string; km: string; timing: string;
  car: string; engine: string | null; trim: string | null; options: string[]; priceManwon: number | null; source: Record<string, string>;
  entry: 'quote' | 'ai' | 'check' | 'manual'; need: string | null; check: QuoteCheck | null;
  partners: Array<{ id: string; name: string }>; marketingAgreed: boolean; duplicate: boolean; status: LeadStatus; stage: LeadStage;
  owner: string | null; nextContact: string | null; dealCar: string | null; dealMonthly: number | null;
  partnerId: string | null; memo: string | null; handledBy: string | null; handledAt: string | null; createdAt: string; erased: boolean;
};
export type LeadPatch = Partial<Pick<Lead, 'name' | 'phone' | 'customerType' | 'term' | 'km' | 'timing' | 'status' | 'stage' | 'owner' | 'nextContact' | 'dealCar' | 'dealMonthly' | 'memo' | 'partnerId'>>;
export type Choices = { who: string[]; term: string[]; km: string[]; timing: string[] };
export type SheetContext = { staff: string[]; choices: Choices; today: string };
export type Option = { value: string; label: string };

export const STAGES: Array<{ value: LeadStage; label: string }> = [
  { value: 'todo', label: '상담 전' }, { value: 'absent', label: '부재' }, { value: 'talking', label: '상담 중' },
  { value: 'quoted', label: '견적 보냄' }, { value: 'won', label: '계약' }, { value: 'lost', label: '종료' },
];
export const STATUSES: Array<{ value: LeadStatus; label: string }> = [
  { value: 'new', label: '확인 전' }, { value: 'valid', label: '유효' }, { value: 'invalid_number', label: '무효 (결번·허위)' },
  { value: 'invalid_duplicate', label: '무효 (중복)' }, { value: 'invalid_other', label: '무효 (기타)' },
];
const ENTRY: Record<Lead['entry'], string> = { quote: '직접 고르기', ai: 'AI 견적', check: '견적서 점검', manual: '직원이 추가' };

const labelOf = (list: Option[], value: string) => list.find(o => o.value === value)?.label ?? value;
const plain = (list: string[]): Option[] => list.map(value => ({ value, label: value }));
export const phoneText = (p: string) => p.replace(/^(02|\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
const timeText = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '');
export const carText = (l: Lead) => [l.car, l.engine, l.trim].filter(Boolean).join(' ');
export const checkText = (c: QuoteCheck) => [
  c.car, c.monthly && `월 ${c.monthly.toLocaleString('ko-KR')}원`, c.months && `${c.months}개월`, c.prepay && `선납금 ${c.prepay.toLocaleString('ko-KR')}원`, c.deposit && `보증금 ${c.deposit.toLocaleString('ko-KR')}원`,
].filter(Boolean).join(', ');
const sourceText = (s: Record<string, string>) => [s.utm_source || (s.n_media ? '네이버' : s.gclid ? '구글' : s.fbclid ? '메타' : ''), s.utm_campaign].filter(Boolean).join(' / ');

export const isInvalid = (l: Lead) => l.status.startsWith('invalid');
const isOpen = (l: Lead) => !isInvalid(l) && l.stage !== 'won' && l.stage !== 'lost';
/** 다음 연락일이 오늘이거나 지난 신청 */
export const isDue = (l: Lead, today: string) => isOpen(l) && Boolean(l.nextContact) && l.nextContact! <= today;

/** 붙여 넣거나 적은 글을 금액(원)으로. '65만', '650,000원' */
export function parseMoney(input: string): number | null | undefined {
  const s = input.replace(/[,\s원]/g, '');
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)(만)?$/);
  if (!m) return undefined;
  const won = Math.round(Number(m[1]) * (m[2] ? 10_000 : 1));
  return won > 0 ? won : undefined;
}
/** 적은 글을 날짜로. '12/26'처럼 연도가 없으면 오늘과 가장 가까운 앞날로 봅니다. */
export function parseDay(input: string, today: string): string | null | undefined {
  const s = input.trim().replace(/\s/g, '').replace(/\.$/, '');
  if (!s) return null;
  if (s === '오늘') return today;
  const m = s.match(/^(?:(\d{4})[-./년])?(\d{1,2})[-./월](\d{1,2})일?$/);
  if (!m) return undefined;
  const make = (year: number) => `${year}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const thisYear = Number(today.slice(0, 4));
  let day = make(m[1] ? Number(m[1]) : thisYear);
  // 연말에 적은 1월 날짜는 내년입니다. 며칠 지난 날짜는 그대로 둡니다.
  if (!m[1] && Date.parse(today) - Date.parse(day) > 180 * 86_400_000) day = make(thisYear + 1);
  const t = new Date(day);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== day ? undefined : day;
}

export type Column = {
  key: string; label: string; width: number;
  /** 칸에 보이고 복사되는 글 */
  text: (l: Lead) => string;
  /** 정렬 기준. 없으면 보이는 글로 정렬합니다. */
  sort?: (l: Lead) => number | string;
  kind?: 'text' | 'date' | 'select';
  options?: (l: Lead, ctx: SheetContext) => Option[];
  /** 적은 글을 저장할 값으로 바꿉니다. undefined면 넣을 수 없는 값입니다. 없으면 고칠 수 없는 칸입니다. */
  parse?: (input: string, l: Lead, ctx: SheetContext) => LeadPatch | undefined;
};

/** 목록에서 고르는 칸: 보이는 이름이나 값을 받습니다. */
function pick(key: keyof LeadPatch, options: NonNullable<Column['options']>, empty?: null | ''): Pick<Column, 'kind' | 'options' | 'parse'> {
  return {
    kind: 'select',
    options: (l, ctx) => (empty === undefined ? options(l, ctx) : [{ value: '', label: '' }, ...options(l, ctx)]),
    parse: (input, l, ctx) => {
      const s = input.trim();
      if (!s) return empty === undefined ? undefined : { [key]: empty };
      const found = options(l, ctx).find(o => o.label === s || o.value === s);
      return found && { [key]: found.value };
    },
  };
}
const free = (key: keyof LeadPatch, max: number): Pick<Column, 'kind' | 'parse'> => ({ kind: 'text', parse: input => ({ [key]: input.trim().slice(0, max) || null }) });
const order = (list: Option[], value: string) => list.findIndex(o => o.value === value);

export const COLUMNS: Column[] = [
  { key: 'name', label: '이름', width: 96, text: l => (l.erased ? '(삭제됨)' : l.name), kind: 'text', parse: s => (s.trim() ? { name: s.trim().slice(0, 20) } : undefined) },
  { key: 'createdAt', label: '신청일', width: 116, text: l => timeText(l.createdAt), sort: l => Date.parse(l.createdAt) },
  { key: 'phone', label: '연락처', width: 132, text: l => phoneText(l.phone), kind: 'text', parse: s => { const d = s.replace(/\D/g, ''); return /^0\d{8,10}$/.test(d) ? { phone: d } : undefined; } },
  { key: 'stage', label: '진행', width: 96, text: l => labelOf(STAGES, l.stage), sort: l => order(STAGES, l.stage), ...pick('stage', () => STAGES) },
  { key: 'owner', label: '담당자', width: 96, text: l => l.owner || '', ...pick('owner', (l, ctx) => plain([...new Set([...ctx.staff, ...(l.owner ? [l.owner] : [])])]), null) },
  { key: 'nextContact', label: '다음 연락일', width: 112, text: l => l.nextContact || '', kind: 'date', parse: (s, _l, ctx) => { const day = parseDay(s, ctx.today); return day === undefined ? undefined : { nextContact: day }; } },
  { key: 'memo', label: '메모', width: 240, text: l => l.memo || '', ...free('memo', 2000) },
  { key: 'car', label: '신청한 차량', width: 250, text: carText },
  { key: 'price', label: '차량 가격(만 원)', width: 118, text: l => (l.priceManwon ? l.priceManwon.toLocaleString('ko-KR') : ''), sort: l => l.priceManwon || 0 },
  { key: 'options', label: '옵션', width: 170, text: l => l.options.join(', ') },
  { key: 'dealCar', label: '상담한 차량', width: 190, text: l => l.dealCar || '', ...free('dealCar', 100) },
  { key: 'dealMonthly', label: '월 납입금(원)', width: 116, text: l => (l.dealMonthly ? l.dealMonthly.toLocaleString('ko-KR') : ''), sort: l => l.dealMonthly || 0, kind: 'text', parse: s => { const won = parseMoney(s); return won === undefined ? undefined : { dealMonthly: won }; } },
  { key: 'customerType', label: '명의', width: 104, text: l => l.customerType, ...pick('customerType', (_l, ctx) => plain(ctx.choices.who), '') },
  { key: 'term', label: '계약 기간', width: 112, text: l => l.term, ...pick('term', (_l, ctx) => plain(ctx.choices.term), '') },
  { key: 'km', label: '연간 주행', width: 104, text: l => l.km, ...pick('km', (_l, ctx) => plain(ctx.choices.km), '') },
  { key: 'timing', label: '필요한 시기', width: 134, text: l => l.timing, ...pick('timing', (_l, ctx) => plain(ctx.choices.timing), '') },
  { key: 'need', label: '고객이 적은 내용', width: 240, text: l => [l.need, l.check && `받은 견적: ${checkText(l.check) || '금액을 찾지 못함'}`].filter(Boolean).join(' / ') },
  { key: 'status', label: '디비 상태', width: 128, text: l => labelOf(STATUSES, l.status), sort: l => order(STATUSES, l.status), ...pick('status', () => STATUSES) },
  { key: 'partnerId', label: '배정 업체', width: 140, text: l => (l.partners.length ? l.partners.find(p => p.id === l.partnerId)?.name || '' : '직접 상담'), ...pick('partnerId', l => l.partners.map(p => ({ value: p.id, label: p.name })), null) },
  { key: 'entry', label: '들어온 길', width: 104, text: l => ENTRY[l.entry] },
  { key: 'source', label: '광고 유입', width: 140, text: l => sourceText(l.source) },
  { key: 'marketing', label: '문자 수신', width: 84, text: l => (l.marketingAgreed ? '동의' : '') },
  { key: 'handled', label: '마지막 수정', width: 150, text: l => [l.handledBy, timeText(l.handledAt)].filter(Boolean).join(' '), sort: l => (l.handledAt ? Date.parse(l.handledAt) : 0) },
];

/** 이 줄의 이 칸을 고칠 수 있는지 */
export function isEditable(c: Column, l: Lead) {
  if (!c.parse) return false;
  if (c.key === 'partnerId') return l.partners.length > 0 && !l.erased;
  return !(l.erased && ['name', 'phone', 'memo'].includes(c.key));
}

const cell = (s: string) => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** 고객이 적은 글이 엑셀에서 수식으로 실행되지 않게 앞에 '를 붙입니다. */
const safe = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s);
export const toTsv = (rows: string[][]) => rows.map(r => r.map(s => cell(safe(s))).join('\t')).join('\n');
export const toCsv = (rows: string[][]) => `\uFEFF${rows.map(r => r.map(s => `"${safe(s).replace(/"/g, '""')}"`).join(',')).join('\r\n')}`;

/** 엑셀·구글 시트에서 복사한 글을 줄과 칸으로 나눕니다. 따옴표로 감싼 칸 안의 줄바꿈을 지킵니다. */
export function fromTsv(input: string): string[][] {
  const rows: string[][] = [[]]; let value = ''; let quoted = false;
  const s = input.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch !== '"') value += ch; else if (s[i + 1] === '"') { value += '"'; i++; } else quoted = false; }
    else if (ch === '"' && value === '') quoted = true;
    else if (ch === '\t' || ch === '\n') { rows[rows.length - 1].push(value); value = ''; if (ch === '\n') rows.push([]); }
    else value += ch;
  }
  rows[rows.length - 1].push(value);
  return rows;
}

export type Range = { r1: number; r2: number; c1: number; c2: number };
export type Update = { id: string; patch: LeadPatch };

/** 붙여 넣은 표를 칸에 맞춰 바꿀 내용으로 만듭니다. 한 칸만 복사했으면 고른 범위를 모두 채웁니다. */
export function planPaste(table: string[][], range: Range, leads: Lead[], columns: Column[], ctx: SheetContext) {
  const single = table.length === 1 && table[0].length === 1;
  const rows = single ? range.r2 - range.r1 + 1 : table.length;
  const cols = single ? range.c2 - range.c1 + 1 : Math.max(...table.map(r => r.length));
  const updates: Update[] = []; let skipped = 0;
  for (let i = 0; i < rows; i++) {
    const lead = leads[range.r1 + i];
    const patch: LeadPatch = {};
    for (let j = 0; j < cols; j++) {
      const input = (single ? table[0][0] : table[i][j])?.replace(/^'(?=[=+\-@])/, ''); // 복사할 때 붙인 '를 뗍니다
      const column = columns[range.c1 + j];
      if (input === undefined) continue;
      if (!lead || !column) { skipped++; continue; }
      if (input === column.text(lead)) continue;
      const next = isEditable(column, lead) ? column.parse!(input, lead, ctx) : undefined;
      if (next) Object.assign(patch, next); else skipped++;
    }
    if (lead && Object.keys(patch).length) updates.push({ id: lead.id, patch });
  }
  return { updates, skipped };
}
/** 되돌리기에 쓸 바꾸기 전 값 */
export const inverse = (updates: Update[], leads: Map<string, Lead>): Update[] => updates.flatMap(u => {
  const lead = leads.get(u.id);
  return lead ? [{ id: u.id, patch: Object.fromEntries(Object.keys(u.patch).map(k => [k, lead[k as keyof LeadPatch]])) as LeadPatch }] : [];
});
