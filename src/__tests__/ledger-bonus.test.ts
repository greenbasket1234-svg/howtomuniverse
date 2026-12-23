import { describe, expect, it } from 'vitest';
import { normalizeEntryInput, planBonusMigration } from '../../lib/adLedger.mjs';
import { computeSettlement } from '../../lib/settlement.mjs';
import { normalizeRequestInput, planRequestApply, planRequestRates, normalizePartnerSetup } from '../../lib/adRequests.mjs';

const partners = [
  { id: '00000000-0000-0000-0000-0000000000a1', name: '아토모스', kind: 'agency', rates: { 네이버: { rate: 10, feeRate: 7 } }, payMode: 'business' },
  { id: '00000000-0000-0000-0000-0000000000a2', name: '이선훈', kind: 'internal', rates: {}, payMode: '' },
  { id: '00000000-0000-0000-0000-0000000000a3', name: '고재현', kind: 'freelancer', rates: { 네이버: { rate: 12, feeRate: 2 } }, payMode: 'personal' },
  { id: '00000000-0000-0000-0000-0000000000a4', name: '김민영', kind: 'freelancer', rates: {}, payMode: '' },
];
const entry = (over: Record<string, unknown> = {}) => ({
  id: 'e1', media: '네이버', advertiserName: '수림굴비', accountNo: '1234567', partnerId: '00000000-0000-0000-0000-0000000000a1', partnerName: '아토모스', commissionMode: 'none',
  commissionRecipient: '', commissionRate: '', partnerRate: '', bonusRecipient: '', bonusRate: '', status: 'active', taxMode: 'yes', ...over,
});

describe('추가 수당(함께 관리)', () => {
  it('장부 입력: 받는 사람이 있으면 율 기본 1%, 없으면 비워요', () => {
    expect(normalizeEntryInput({ media: '네이버', advertiserName: '가', bonusRecipient: '이선훈' }).value).toMatchObject({ bonusRecipient: '이선훈', bonusRate: 1 });
    expect(normalizeEntryInput({ media: '네이버', advertiserName: '가', bonusRecipient: '이선훈', bonusRate: '1.5' }).value?.bonusRate).toBe(1.5);
    expect(normalizeEntryInput({ media: '네이버', advertiserName: '가', bonusRate: '3' }).value).toMatchObject({ bonusRecipient: null, bonusRate: null });
  });
  it('정산: 영업 경로 수수료 계정 율 + 추가 수당 1%, 영업수당 기준과 상관없이', () => {
    const c = computeSettlement({ month: '2026-11', houseRates: { 네이버: 15 }, items: [{ media: '네이버', product: '파워링크', accountNo: '1234567', advertiserName: '수림굴비', amount: 1_000_000 }] },
      [entry({ bonusRecipient: '이선훈', bonusRate: '1' })] as never, partners as never);
    const r = c.rows[0];
    expect(r.isFee).toBe(true);
    expect(r.partnerRate).toBe(7);
    expect(r.partnerPay).toBe(70_000);
    expect(r.bonus).toEqual({ name: '이선훈', rate: 1, pay: 10_000 });
    const a = c.allowances.find((x: { name: string }) => x.name === '이선훈');
    expect(a.total).toBe(10_000);
    expect(a.lines.at(-1)).toMatchObject({ label: '함께 관리 수당', base: 1_000_000, rate: 1, pay: 10_000 });
    expect(c.report.total.paid).toBe(80_000);
  });
  it('옮기기 계획: 수수료 칸의 내부 영업자만', () => {
    const plan = planBonusMigration([
      entry({ commissionMode: 'fee', commissionRecipient: '이선훈', commissionRate: '' }),
      entry({ id: 'e2', commissionMode: 'fee', commissionRecipient: '김민영', commissionRate: '8' }),
      entry({ id: 'e3', commissionMode: 'fee', commissionRecipient: '이선훈', bonusRecipient: '이선훈' }),
    ] as never, partners);
    expect(plan).toEqual([expect.objectContaining({ id: 'e1', recipient: '이선훈', rate: 1, partnerName: '아토모스' })]);
  });
  it('요청: 수수료지급의 추가 수당은 추가 수당 칸에만', () => {
    const req = normalizeRequestInput({ kind: 'commission', entryId: '00000000-0000-0000-0000-000000000001', payload: { recipient: '이선훈', rate: '1', target: 'bonus' } }).value;
    expect(req.title).toContain('추가 수당');
    const plan = planRequestApply(req, entry({ commissionMode: 'business', commissionRecipient: '광고주', commissionRate: '5' }), partners);
    expect(plan.update).toMatchObject({ bonusRecipient: '이선훈', bonusRate: 1, commissionRecipient: '광고주', commissionRate: 5 });
    const nw = normalizeRequestInput({ kind: 'new', payload: { media: '네이버', advertiserName: '가', partnerName: '아토모스', bonusRecipient: '이선훈' } }).value;
    expect(planRequestApply(nw, null, partners).create).toMatchObject({ bonusRecipient: '이선훈', bonusRate: 1 });
  });
});

describe('처리 완료 때 수수료율 카드', () => {
  it('받는 사람이 프리랜서 카드면 빈 칸 채우기 또는 계정 예외', () => {
    const req = { kind: 'commission', payload: { recipient: '고재현', rate: 12, payMode: 'personal' } };
    expect(planRequestRates(req, entry({ partnerId: '' }), partners).card).toMatchObject({ partnerName: '고재현', mediaKey: '네이버', field: 'rate', current: 12, fill: false, exception: false, otherRoute: false });
    expect(planRequestRates({ ...req, payload: { ...req.payload, rate: 9 } }, entry({ partnerId: '', commissionMode: 'business' }), partners).card).toMatchObject({ field: 'feeRate', current: 2, exception: true });
    expect(planRequestRates({ kind: 'commission', payload: { recipient: '김민영', rate: 8, payMode: 'personal' } }, entry({ partnerId: '' }), partners).card).toMatchObject({ fill: true, payMode: 'personal' });
    expect(planRequestRates(req, entry(), partners).card?.otherRoute).toBe(true);
    expect(planRequestRates({ kind: 'commission', payload: { recipient: '이선훈', rate: 1 } }, entry(), partners).card).toBeNull();
    expect(planRequestRates({ kind: 'commission', payload: { recipient: '고재현', rate: 12, target: 'bonus' } }, entry({ partnerId: '' }), partners).card).toBeNull();
  });
  it('신규 요청의 처음 보는 영업 경로', () => {
    expect(planRequestRates({ kind: 'new', payload: { partnerName: '새대행사', media: '구글' } }, null, partners).newPartner).toEqual({ name: '새대행사', exists: false, mediaKey: '구글' });
    expect(planRequestRates({ kind: 'new', payload: { partnerName: '아토모스', media: '네이버' } }, null, partners).newPartner).toBeNull();
    expect(normalizePartnerSetup({ kind: 'agency', payMode: 'business', rate: '7', feeRate: '' }).value).toEqual({ kind: 'agency', payMode: 'business', rate: 7, feeRate: null });
    expect(normalizePartnerSetup({ kind: 'agency', rate: '200' })).toHaveProperty('error');
  });
});
