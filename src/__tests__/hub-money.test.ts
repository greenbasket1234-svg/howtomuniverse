// 2-4 단계: 매출 시트 읽기, 원장 → 대시보드 돈 칸, 영업 실적, 원장 맞추기(중복 없음)
import { describe, expect, it } from 'vitest';
import { buildPnl, entriesFromSalesSheet, entriesFromSettlement, parseSalesSheet, planSync, settlementTotals, sheetWon } from '../../lib/hub/finance.mjs';
import { moneyValues } from '../../lib/hub/dashboard/moneyAdapter.mjs';
import { monthsOf, peopleRows } from '../../lib/hub/dashboard/adapters.mjs';
import { dashboardAccess, filterPeople } from '../../lib/hub/dashboard/cards.mjs';

// 실제 '그린바스켓_매출202612' 월매출내역 탭의 앞부분(보이는 값 그대로)
const SHEET = [[], [], ['▼ 매출', '', '', '', '▼  거래처별 매출 목록'], ['현금', '', '  - ', '', '1 *재님쓰의더소반'], ['카드', '', '  - '],
  ['네이버카드', '', '  2,646,700 '], ['네이버현금', '', '  838,300 '], ['네이버기타', '', '  - '], ['톡스토어현금', '', '  - '], ['월간 총 매출', '', '  3,485,000 ', '', '톡스토어현금', '  - '],
  ['', '', '', '', '총매출', '  - '], ['▼ 지출① (거래처원가)', '', '', '', '상품원가', '  - '], ['  1 ', '재님쓰의더소반', '  - '], ['  2 ', '진흥지업사', '  2,352,240 '],
  ['  5 ', '채운영농조합', '  696,000 '], ['합계', '', '  3,048,240 ', '', '톡스토어현금', '  - '], ['', '', '', '', '총매출', '  2,659,000 '], ['▼ 지출②', '', '', '', '상품원가', '  2,352,240 '],
  ['네이버페이결제수수료', '', '', '', '순수익', '  306,760 '], ['네이버쇼핑매출연동수수료'], ['카드PG사수수료', '', '  - '], ['네이버포인트지급'], ['합계', '', '  - ', '', '카드', '  - '],
  ['순매출', '', ' ₩ 436,760 ', '', '네이버카드', '  - '], ['* 모두 vat포함']];

describe('스마트스토어 매출 시트', () => {
  it('보이는 값(쉼표·₩·-)을 원 단위로', () => {
    expect(sheetWon('  2,646,700 ')).toBe(2646700);
    expect(sheetWon(' ₩ 436,760 ')).toBe(436760);
    expect(sheetWon('  - ')).toBe(0);
    expect(sheetWon(3485000)).toBe(3485000);
    expect(sheetWon('재님쓰')).toBeNull();
  });
  it('12월 시트: 매출 3,485,000 · 원가 3,048,240 · 수수료 0 · 순매출 436,760 (맞음)', () => {
    const p = parseSalesSheet(SHEET);
    expect(p).toMatchObject({ ok: true, revenue: 3485000, cogs: 3048240, fees: 0, net: 436760 });
  });
  it('오른쪽 거래처 표의 합계·총매출 칸은 읽지 않음', () => {
    const p = parseSalesSheet(SHEET);
    expect(p.cogs).not.toBe(2352240);
  });
  it('순매출이 안 맞으면 넣지 않음', () => {
    const bad = SHEET.map(r => (r[0] === '순매출' ? ['순매출', '', '500,000'] : r));
    const p = parseSalesSheet(bad);
    expect(p.ok).toBe(false);
    expect(p.problems[0]).toContain('순매출');
    expect(entriesFromSalesSheet('2026-12', p)).toEqual([]);
  });
  it('이름표가 없으면 넣지 않음', () => {
    const p = parseSalesSheet([['아무거나', '', '1']]);
    expect(p.ok).toBe(false);
    expect(p.problems).toHaveLength(3);
  });
  it('원장 줄: 안나앤컴퍼니·그린바스켓, 0원 줄은 만들지 않음', () => {
    const e = entriesFromSalesSheet('2026-12', parseSalesSheet(SHEET), { sheetName: '그린바스켓_매출202612' });
    expect(e.map(x => [x.sourceRef, x.direction, x.account, x.supply, x.legalEntityCode, x.unitCode])).toEqual([
      ['2026-12:gb:revenue', 'revenue', 'product_sales', 3485000, 'anna', 'gb'],
      ['2026-12:gb:cogs', 'cost', 'cost_of_goods', 3048240, 'anna', 'gb'],
    ]);
    expect(e[0].memo).toContain('부가세 포함');
  });
  it('같은 시트를 두 번 읽어도 줄은 그대로(바뀐 것만 고침)', () => {
    const want = entriesFromSalesSheet('2026-12', parseSalesSheet(SHEET));
    const first = planSync({ want, rows: [] });
    expect(first.filter(o => o.op === 'insert')).toHaveLength(2);
    const rows = first.map((o, i) => ({ ...o.entry, id: `id${i}`, status: 'draft', sourceHash: o.entry.hash, needsReview: null }));
    expect(planSync({ want, rows })).toEqual([]);
    const changed = entriesFromSalesSheet('2026-12', { ...parseSalesSheet(SHEET), revenue: 3500000, net: 451760 });
    expect(planSync({ want: changed, rows }).map(o => o.op)).toEqual(['update']);
  });
  it('확정한 뒤 시트 금액이 바뀌면 차이만큼 조정 줄', () => {
    const want = entriesFromSalesSheet('2026-12', parseSalesSheet(SHEET));
    const rows = planSync({ want, rows: [] }).map((o, i) => ({ ...o.entry, id: `id${i}`, status: 'confirmed', sourceHash: o.entry.hash, needsReview: null }));
    const changed = entriesFromSalesSheet('2026-12', { ...parseSalesSheet(SHEET), revenue: 3500000, net: 451760 });
    const ops = planSync({ want: changed, rows });
    const adj = ops.find(o => o.op === 'insert');
    expect(adj.entry).toMatchObject({ supply: 15000, sourceRef: '2026-12:gb:revenue~adj~2026-12' });
  });
});

describe('정산 → 원장 합계가 정산 엑셀과 원 단위로 같음', () => {
  const computed = {
    report: { byMedia: [{ media: '네이버', amount: 10000000, net: 1500000, vat: 150000 }, { media: '카카오', amount: 2000000, net: 300001, vat: 30000 }] },
    payouts: [{ mode: 'business', name: '아토모스', kindLabel: '영업 경로', supply: 400000, vat: 40000 }, { mode: 'personal', name: '홍길동', kindLabel: '광고주 지급', gross: 100000 }],
    allowances: [{ name: '이선훈', general: 5000000, fee: 1000000, total: 150000, bonus: 20000 }],
  };
  it('줄 합계 = settlementTotals', () => {
    const e = entriesFromSettlement('2026-11', computed);
    const t = settlementTotals(computed);
    const sum = (acc: string[]) => e.filter(x => acc.includes(x.account)).reduce((s, x) => s + x.supply, 0);
    expect(sum(['ad_agency_fee'])).toBe(t.revenue);
    expect(sum(['partner_commission', 'advertiser_commission'])).toBe(t.payouts);
    expect(sum(['sales_allowance'])).toBe(t.allowances);
    expect(e.every(x => x.legalEntityCode === 'howtom' && x.unitCode === 'ad')).toBe(true);
  });
});

describe('대시보드 돈 칸(원장에서)', () => {
  const units = [{ code: 'ad', name: 'AD', entity: 'howtom' }, { code: 'car', name: 'CAR', entity: 'howtom' }, { code: 'gb', name: 'GB', entity: 'anna' }];
  const entities = [{ code: 'howtom', name: '하우투엠' }, { code: 'anna', name: '안나앤컴퍼니' }];
  const row = (f: Record<string, unknown>) => ({ status: 'confirmed', needsReview: null, sourceSystem: 'ad_settlement', ...f });
  const rows = [
    row({ legalEntityCode: 'howtom', unitCode: 'ad', direction: 'revenue', account: 'ad_agency_fee', supply: 1000000 }),
    row({ legalEntityCode: 'howtom', unitCode: 'ad', direction: 'cost', account: 'sales_allowance', supply: 200000 }),
    row({ legalEntityCode: 'howtom', unitCode: null, direction: 'cost', account: 'expense', supply: 50000, sourceSystem: 'expense_request', status: 'draft' }),
    row({ legalEntityCode: 'anna', unitCode: 'gb', direction: 'revenue', account: 'product_sales', supply: 3485000, sourceSystem: 'sales_sheet', status: 'draft' }),
    row({ legalEntityCode: 'anna', unitCode: 'gb', direction: 'cost', account: 'cost_of_goods', supply: 3048240, sourceSystem: 'sales_sheet', status: 'draft' }),
  ];
  const pnl = buildPnl(rows, { units, entities });
  it('하우투엠: 매출 100만, 비용 25만(공통비 초안 포함), 공헌이익 80만, 이익 75만 · 일부(초안)', () => {
    const v = moneyValues('howtom', pnl.entities[0], rows, { months: ['2026-12'] });
    expect(v['money.howtom.revenue']).toMatchObject({ state: 'partial', value: 1000000 });
    expect(v['money.howtom.cost'].value).toBe(250000);
    expect(v['money.howtom.contribution'].value).toBe(800000);
    expect(v['money.howtom.net'].value).toBe(750000);
    expect(v['money.howtom.net'].note).toContain('공통비');
  });
  it('안나앤컴퍼니는 따로: 매출 3,485,000 · 이익 436,760 · 부가세 포함 안내', () => {
    const v = moneyValues('anna', pnl.entities[1], rows, { months: ['2026-12'] });
    expect(v['money.anna.revenue'].value).toBe(3485000);
    expect(v['money.anna.net'].value).toBe(436760);
    expect(v['money.anna.revenue'].note).toContain('부가세 포함');
  });
  it('원장에 기록이 없으면 숫자 없이 연동 전', () => {
    const v = moneyValues('anna', undefined, [], { months: ['2026-10'] });
    expect(v['money.anna.revenue'].state).toBe('not_connected');
    expect(v['money.anna.revenue']).not.toHaveProperty('value');
  });
  it('기간이 걸친 달', () => {
    expect(monthsOf('2026-11-15', '2027-01-03')).toEqual(['2026-11', '2026-12', '2027-01']);
  });
});

describe('직원별 영업 실적', () => {
  const staff = [{ key: 'u1', name: '이선훈' }, { key: 'u2', name: '조한나' }];
  const cols = [{ key: 'requests', label: '업무요청' }];
  const rows = peopleRows({ requests: [{ name: '조한나', count: 2 }] }, staff, cols, [{ name: '이선훈', amount: 6000000 }, { name: '외부영업', amount: 1000000 }]);
  it('정산 영업수당 표의 일반+수수료 매출을 이름에 붙임', () => {
    expect(rows.find(r => r.name === '이선훈')?.sales).toBe(6000000);
    expect(rows.find(r => r.name === '조한나')?.sales).toBeNull();
  });
  it('직원이 아닌 영업 이름은 돈을 볼 수 있는 사람에게만', () => {
    const money = dashboardAccess({ id: 'owner', isOwner: true }, () => false, []);
    const viewer = dashboardAccess({ id: 'v', isOwner: false, isAdvertiserAccount: false, advertiserIds: null, name: 'v' }, (_u: unknown, k: string) => k === 'hub.dashboard.view', []);
    const people = { state: 'ok', columns: cols, rows };
    expect(filterPeople(people, money).rows.map((r: { name: string }) => r.name)).toContain('외부영업');
    const v = filterPeople(people, viewer);
    expect(v.rows.map((r: { name: string }) => r.name)).not.toContain('외부영업');
    expect(v.rows.every((r: { sales?: number }) => r.sales === undefined)).toBe(true);
  });
});
