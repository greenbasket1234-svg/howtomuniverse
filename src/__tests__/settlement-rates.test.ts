import { describe, expect, it } from 'vitest';
import { parsePercent, parsePayLabel, parseRemarkExceptions, nameAliases, parsePayoutWorkbook, planRateImport } from '../../lib/settlementRates.mjs';
import { computeSettlement } from '../../lib/settlement.mjs';

const routeSheet = {
  name: '에이전시',
  rows: [
    ['2026년 11월 정산내역서'],
    ['재대행사명', '지급내역'],
    ['', '지급구분', '기준매출', '지급기준', '지급액', '비 고'],
    ['㈜에이전시A', '네이버', '1000', '14%', '140'],
    ['', '네이버_수', '1000', '7%', '70'],
    ['', '네이버_가나', '1000', '10%', '100', '* 11월 30일자로 청구 세금계산서 발급 바랍니다.'],
    ['', 'GLAD', '0', '14.5%', '0'],
    ['', '카카오', '0', '0.13', '0', '* 네이버 다라, 마바 수수료up 15%'],
    ['▽ 상세내역'],
    ['구분', '팀', '담당자', 'Account', 'Account Name', 'Rev'],
    ['Naver', '재대행사', '에이전시A/수', '가나상회', '1000001', '1000'],
  ],
};
const payeeSheet = {
  name: '홍길동(길동)',
  rows: [
    ['성명', '지급내역'],
    ['', '지급내역', '지급구분', '기준매출', '지급기준', '지급액', '공제내역', '공제구분', '공제기준', '공제액'],
    ['홍길동 (길동상사)', '고정급', '기본급', '', '', '', '원천징수', '소득세', '3%', '30'],
    ['', '매출수당', '네이버', '1000', '8%', '80', '', '주민세', '0.3%', '3'],
    ['▽ 상세내역'],
    ['구분', '팀', '담당자', 'Account', 'Account Name', 'Rev'],
    ['Naver', '지원팀', '김영업/수', '사바식당', '2000002', '1000'],
  ],
};
const payList = { name: '지급list', rows: [['* 사업자 지급list'], ['no.', '성명'], ['1', '에이전시A'], ['* 개인 지급list'], ['no.', '성명'], ['1', '홍길동']] };
const sendList = { name: '송금list', rows: [['no.', '성명', '계좌번호'], ['1', '에이전시A', '000-000']] };

const partners = [
  { id: 'p1', name: '에이전시A', kind: 'unknown', rates: {}, payMode: '' },
  { id: 'p2', name: '김영업', kind: 'unknown', rates: {}, payMode: '' },
  { id: 'p3', name: '손댄곳', kind: 'agency', rates: { 네이버: { rate: 9 } }, payMode: 'business' },
];
const e = (o: Record<string, unknown>) => ({ id: '', media: '네이버', advertiserName: '', accountNo: '', partnerId: '', commissionMode: 'none', commissionRecipient: '', commissionRate: '', partnerRate: '', status: 'active', ...o });
const entries = [
  e({ id: 'e1', advertiserName: '가나상회', accountNo: '1000001', partnerId: 'p1', commissionMode: 'fee', commissionRecipient: '김영업' }),
  e({ id: 'e2', advertiserName: '다라식당', accountNo: '1000002', partnerId: 'p1' }),
  e({ id: 'e3', advertiserName: '사바식당', accountNo: '2000002', partnerId: 'p2' }),
  e({ id: 'e4', advertiserName: '마바', accountNo: '1000003', partnerId: 'p1', partnerRate: '12' }),
];

describe('수수료정산 파일 읽기', () => {
  it('율·지급구분', () => {
    expect(parsePercent('14.5%')).toBe(14.5);
    expect(parsePercent(0.07)).toBe(7);
    expect(parsePercent('-')).toBeNull();
    expect(parsePayLabel('네이버_수')).toMatchObject({ mediaKey: '네이버', fee: true });
    expect(parsePayLabel('카카오/수')).toMatchObject({ mediaKey: '카카오키워드', fee: true, kakaoAny: true });
    expect(parsePayLabel('네이버_돌쇠네')).toMatchObject({ mediaKey: '네이버', special: '돌쇠네' });
    expect(parsePayLabel('네이버up')).toMatchObject({ special: 'up' });
    expect(parsePayLabel('GLAD')).toMatchObject({ mediaKey: 'GFA' });
    expect(parsePayLabel('기본급')).toBeNull();
  });
  it('비고의 계정 예외', () => {
    expect(parseRemarkExceptions('* 네이버 유로옴므, 무병장수 수수료up 14%')).toEqual([{ mediaKey: '네이버', name: '유로옴므', rate: 14 }, { mediaKey: '네이버', name: '무병장수', rate: 14 }]);
    expect(parseRemarkExceptions('* 네이버 직접운영건 수수료 14%')).toEqual([]);
    expect(parseRemarkExceptions('* 입금일은 매 월 말일 입니다.')).toEqual([]);
  });
  it('이름 후보', () => expect(nameAliases('박윤선    (크레티즈)', '크레티즈')).toEqual(expect.arrayContaining(['박윤선', '크레티즈'])));
  it('시트 읽기, 송금list는 안 읽음', () => {
    const p = parsePayoutWorkbook([sendList, payList, routeSheet, payeeSheet]);
    expect(p.payModes).toEqual([{ name: '에이전시A', mode: 'business' }, { name: '홍길동', mode: 'personal' }]);
    expect(p.people).toHaveLength(2);
    expect(p.people[0].details[0]).toMatchObject({ accountNo: '1000001', accountName: '가나상회', ownerBase: '에이전시A', team: '재대행사' });
    expect(JSON.stringify(p)).not.toContain('000-000');
  });
});

describe('빈 칸만 채우는 계획', () => {
  const plan = planRateImport(parsePayoutWorkbook([payList, routeSheet, payeeSheet]), partners, entries);
  it('영업 경로: 구분·지급 방식·율', () => {
    const a = plan.partners.find(p => p.id === 'p1')!;
    expect(a.set).toMatchObject({ kind: 'agency', payMode: 'business', rates: { 네이버: { rate: 14, feeRate: 7 }, GFA: { rate: 14.5 }, 카카오키워드: { rate: 13 }, 카카오모먼트: { rate: 13 } } });
    expect(plan.partners.find(p => p.id === 'p2')!.set).toEqual({ kind: 'internal' });
    expect(plan.partners.some(p => p.id === 'p3')).toBe(false);
  });
  it('계정 예외: 지급구분 이름과 비고, 이미 있는 값은 그대로', () => {
    expect(plan.entries.find(x => x.id === 'e1')!.set).toEqual({ partnerRate: 10 }); // 가나상회
    expect(plan.entries.find(x => x.id === 'e2')!.set).toEqual({ partnerRate: 15 }); // 다라
    const kept = plan.entries.find(x => x.id === 'e4')!;
    expect(kept.set).toEqual({});
    expect(kept.kept[0]).toContain('12%');
  });
  it('광고주 지급: 계정 아이디로 찾아 받는 사람·율', () => {
    expect(plan.entries.find(x => x.id === 'e3')!.set).toEqual({ commissionRecipient: '홍길동', commissionMode: 'personal', commissionRate: 8 });
  });
});

describe('수수료지급(fee) 받는 사람', () => {
  const month = { month: '2026-11', houseRates: { 사이트검색광고: 14.5 }, items: [{ id: 'i1', source: 'protelcom', media: '네이버', product: '사이트검색광고', advertiserName: 'x', accountNo: '1', amount: 1_000_000, vat: 0 }] };
  const ps = [{ id: 'p', name: '경로', kind: 'agency', rates: { 네이버: { rate: 10, feeRate: 2 } }, payMode: 'business' }, { id: 'i', name: '영업', kind: 'internal', rates: {}, payMode: '' }];
  it('내부 영업자면 영업수당', () => {
    const c = computeSettlement(month, [e({ id: 'a', accountNo: '1', partnerId: 'p', commissionMode: 'fee', commissionRecipient: '영업', commissionRate: '1' })], ps);
    expect(c.rows[0]).toMatchObject({ salesPerson: '영업', salesType: 'fee', payee: null, partnerRate: 2 });
  });
  it('율이 있는 다른 사람이면 지급', () => {
    const c = computeSettlement(month, [e({ id: 'a', accountNo: '1', partnerId: 'p', commissionMode: 'fee', commissionRecipient: '프리', commissionRate: '8' })], ps);
    expect(c.rows[0]).toMatchObject({ salesPerson: '', payee: { name: '프리', mode: 'personal', rate: 8, pay: 80_000 } });
  });
});

import { canViewSettlement } from '../../lib/adLedger.mjs';
import { canSeeSettlement } from '../utils/staffAccess';
describe('정산 볼 수 있는 사람', () => {
  const hp = (u: { isOwner?: boolean; permissionKeys?: string[] }, k: string) => Boolean(u.isOwner || u.permissionKeys?.includes(k));
  const staff = { isAdvertiserAccount: false, advertiserIds: null, permissionKeys: ['advertisers.view', 'advertisers.manage', 'admin.system.manage'] };
  it('서버: 대표·정산 담당만', () => {
    expect(canViewSettlement({ isOwner: true }, hp)).toBe(true);
    expect(canViewSettlement(staff, hp)).toBe(false); // 관리자 역할이어도
    expect(canViewSettlement({ ...staff, permissionKeys: [...staff.permissionKeys, 'settlement.manage'] }, hp)).toBe(true);
    expect(canViewSettlement({ ...staff, advertiserIds: ['a'], permissionKeys: ['advertisers.view', 'settlement.manage'] }, hp)).toBe(false);
    expect(canViewSettlement({ isAdvertiserAccount: true, advertiserIds: ['a'], permissionKeys: ['settlement.manage'] }, hp)).toBe(false);
  });
  it('화면: 같은 기준', () => {
    expect(canSeeSettlement({ isOwner: true, isAdvertiserAccount: false, advertiserIds: null })).toBe(true);
    expect(canSeeSettlement(staff)).toBe(false);
    expect(canSeeSettlement({ ...staff, permissionKeys: ['settlement.manage'] })).toBe(true);
    expect(canSeeSettlement({ ...staff, advertiserIds: ['a'], permissionKeys: ['settlement.manage'] })).toBe(false);
  });
});
