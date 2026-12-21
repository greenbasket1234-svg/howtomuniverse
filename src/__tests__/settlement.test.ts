import { describe, expect, it } from 'vitest';
import {
  parseProtelcomTable, computeSettlement, allowanceFor, withholding, mediaKeyOf, matchEntry, houseRateFor, normalizePartnerRates, normalizeManualItem,
} from '../../lib/settlement.mjs';

const spendRows = [
  ['프로텔컴 정산'],
  ['매출일', '매체', '상품', '광고주', '계정', '광고금액', '부가세'],
  ['2026-11-30', '네이버', '사이트검색광고', '가나상회', '1000001', '1,000,000', '100,000'],
  ['2026-11-30', '네이버', '사이트검색광고', '다라식당', '1000002', '2,000,000', '200,000'],
  ['2026-11-30', '카카오', '카카오키워드광고', '마바치과', '2000003', '500,000', '50,000'],
  ['2026-11-30', '네이버', 'GFA', '모르는곳', '9999999', '300,000', '30,000'],
];
// 머리줄에는 수수료율 칸이 있지만 값 칸이 빠져서 한 칸씩 당겨진 모양
const rateRows = [
  ['매출월', '매체', '상품', '매출', '수수료율', '공급가액', '부가세', '합계'],
  ['2026-11', '네이버', '사이트검색광고', '3,000,000', '435,000', '43,500', '478,500'],
  ['2026-11', '카카오', '카카오키워드광고', '500,000', '72,500', '7,250', '79,750'],
  ['2026-11', '네이버', 'GFA', '300,000', '44,250', '4,425', '48,675'],
];
const taxRows = [['날짜\t매체명\t광고명\tID\t계정명\t공급가\t부가세\t합계\t비고'], ['2026-11-30\t네이버\t사이트검색광고\t1000001\t가나상회\t1000000\t100000\t1100000\t']];

const partners = [
  { id: 'p1', name: '에이전시A', kind: 'agency', rates: { 네이버: { rate: 7, feeRate: 5 } }, payMode: '' },
  { id: 'p2', name: '영업B', kind: 'internal', rates: {}, payMode: '' },
  { id: 'p3', name: '프리C', kind: 'freelancer', rates: { 카카오키워드: { rate: 6 } }, payMode: '' },
];
const entry = (o: Record<string, unknown>) => ({ id: '', media: '네이버', advertiserName: '', accountNo: '', partnerId: '', commissionMode: 'none', commissionRecipient: '', commissionRate: '', partnerRate: '', status: 'active', businessNo: '', ...o });
const entries = [
  entry({ id: 'e1', advertiserName: '가나상회', accountNo: '1000001', partnerId: 'p1', commissionMode: 'fee', commissionRecipient: '영업B', businessNo: '1234567890' }),
  entry({ id: 'e2', advertiserName: '다라식당', accountNo: '1000002', partnerId: 'p2' }),
  entry({ id: 'e3', media: '카카오키워드', advertiserName: '마바치과', accountNo: '2000003', partnerId: 'p3', commissionMode: 'personal', commissionRecipient: '마바치과 원장', commissionRate: '2' }),
];

describe('프로텔컴 파일 읽기', () => {
  it('정산(계정별 광고금액)', () => {
    const r = parseProtelcomTable(spendRows);
    expect(r.kind).toBe('spend');
    expect(r.month).toBe('2026-11');
    expect(r.items).toHaveLength(4);
    expect(r.items[0]).toMatchObject({ advertiserName: '가나상회', accountNo: '1000001', amount: 1_000_000, vat: 100_000 });
  });
  it('수수료정산: 칸이 당겨져도 공급가액(다음 숫자가 10%인 값)을 찾는다', () => {
    const r = parseProtelcomTable(rateRows);
    expect(r.kind).toBe('rates');
    expect(r.rates).toEqual({ 사이트검색광고: 14.5, 카카오키워드광고: 14.5, GFA: 14.75 });
  });
  it('세금계산서 위임(탭 글 한 칸)', () => {
    const r = parseProtelcomTable(taxRows);
    expect(r.kind).toBe('tax');
    expect(r.items[0]).toMatchObject({ accountNo: '1000001', supply: 1_000_000, vat: 100_000, total: 1_100_000 });
  });
  it('모르는 표', () => expect(parseProtelcomTable([['a', 'b']]).kind).toBe(''));
});

describe('정산 계산', () => {
  const spend = parseProtelcomTable(spendRows).items.map((it: object, i: number) => ({ ...it, id: `i${i}`, source: 'protelcom' }));
  const month = { month: '2026-11', houseRates: parseProtelcomTable(rateRows).rates, rules: {}, items: spend, taxItems: parseProtelcomTable(taxRows).items.map((t: object) => ({ ...t, id: 't1', status: 'pending' })) };
  const c = computeSettlement(month, entries, partners);

  it('장부와 맞추고 못 맞춘 계정을 따로', () => {
    expect(c.unmatched.map((r: { accountNo: string }) => r.accountNo)).toEqual(['9999999']);
    expect(c.rows[0]).toMatchObject({ owner: '에이전시A', team: '재대행사', isFee: true, partnerRate: 5, partnerPay: 50_000, houseRate: 14.5, net: 145_000 });
  });
  it('하우투엠 수수료 합계와 매체별', () => {
    expect(c.report.total.amount).toBe(3_800_000);
    expect(c.report.total.net).toBeCloseTo(145_000 + 290_000 + 72_500 + 44_250);
    expect(c.report.byMedia.map((m: { media: string }) => m.media)).toEqual(['네이버', 'GFA', '카카오키워드']);
  });
  it('수수료정산: 사업자는 부가세 더하고 개인은 3.3% 뗀다', () => {
    const a = c.payouts.find((p: { name: string }) => p.name === '에이전시A')!;
    expect(a).toMatchObject({ mode: 'business', supply: 50_000, vat: 5_000, transfer: 55_000 });
    const free = c.payouts.find((p: { name: string }) => p.name === '프리C')!;
    expect(free).toMatchObject({ mode: 'personal', gross: 30_000, incomeTax: 900, localTax: 90, transfer: 29_010 });
    const adv = c.payouts.find((p: { name: string }) => p.name === '마바치과 원장')!;
    expect(adv).toMatchObject({ mode: 'personal', gross: 10_000 });
  });
  it('영업수당: 내부 영업자 일반 매출 + 수수료지급 계정', () => {
    const b = c.allowances.find((a: { name: string }) => a.name === '영업B')!;
    expect(b).toMatchObject({ general: 2_000_000, fee: 1_000_000, total: 0 }); // 2천만 미만이라 없음
  });
  it('세금계산서 목록에 장부 사업자등록번호', () => {
    expect(c.tax[0]).toMatchObject({ advertiserName: '가나상회', businessNo: '1234567890', missing: '' });
  });
  it('장부 계정 예외 율이 표보다 먼저', () => {
    const c2 = computeSettlement(month, entries.map(e => (e.id === 'e1' ? { ...e, partnerRate: '8' } : e)), partners);
    expect(c2.rows[0].partnerRate).toBe(8);
  });
  it('구분 안 정한 영업 경로는 확인할 점에', () => {
    const c3 = computeSettlement(month, entries, partners.map(p => (p.id === 'p2' ? { ...p, kind: 'unknown' } : p)));
    expect(c3.warnings.some((w: string) => w.includes('영업B'))).toBe(true);
  });
});

describe('규칙', () => {
  it('영업수당 구간', () => {
    expect(allowanceFor(10_000_000, 5_000_000).total).toBe(0);
    expect(allowanceFor(30_000_000, 10_000_000).total).toBe(900_000 + 100_000);
    expect(allowanceFor(60_000_000, 0).total).toBe(600_000 + 1_600_000);
  });
  it('원천징수 10원 아래 버림', () => expect(withholding(123_456)).toEqual({ incomeTax: 3_700, localTax: 370, net: 119_386 }));
  it('매체 묶음', () => {
    expect(mediaKeyOf('네이버', 'GFA')).toBe('GFA');
    expect(mediaKeyOf('카카오', '카카오키워드광고')).toBe('카카오키워드');
  });
  it('계정 맞추기는 숫자만', () => expect(matchEntry({ accountNo: '1000-001', media: '네이버', product: '' }, entries)?.id).toBe('e1'));
  it('직접 입력 율이 먼저', () => expect(houseRateFor({ houseRate: 4, media: '구글', product: '' }, {})).toBe(4));
  it('수수료율·직접 입력 검사', () => {
    expect(normalizePartnerRates({ rates: { 네이버: { rate: '7', feeRate: '' } }, payMode: 'business' })).toMatchObject({ value: { rates: { 네이버: { rate: 7 } } } });
    expect(normalizeManualItem({ media: '구글', advertiserName: 'x', amount: 'abc', houseRate: '4' })).toHaveProperty('error');
  });
});
