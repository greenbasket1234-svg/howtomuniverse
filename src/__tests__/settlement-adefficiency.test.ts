import { describe, expect, it } from 'vitest';
import { parseAdEfficiencyWorkbook, computeSettlement, parseWon } from '../../lib/settlement.mjs';

// 애드이피션시 통합 정산내역서를 브라우저가 sheet_to_json(raw:false)로 읽은 모양
const sheets = [
  { name: '정산서', rows: [[' '], ['', '', '', '', '', '', '', '', '2026년 11월', '', ' 정산내역서'], ['', '번호', '구분', '', '매체명', '선.후불 구분', '집행 기간', '', '공급가액', '세액', '합계'], ['', '8', '디스플레이', '', '구글', '선불', '2026.11.01-11.30', '', '250,218,538', '25,021,854', '275,240,392']] },
  { name: '계정상세', rows: [
    [' 매체 ', ' ID ', ' 광고주명 ', ' 광고비 ', ' 구글(KIP인정금액) ', ' 수수료율 ', ' 수수료 ', ' 비고 '],
    ['크리테오', 'Eurohomme KR', 'Eurohomme KR', ' 1,718,170 ', '', '7.0%', ' 120,272 ', ''],
    ['구글', '746-179-3994', 'HOW-돌쇠네농산물', ' 51,264,024 ', ' 48,905,268 ', '4.0%', ' 1,956,211 ', ''],
    ['구글', '810-956-7658', '대전사랑이사', ' 512,310 ', ' - ', '4.0%', ' - ', ''],
    ['구글', '755-781-5642', '리얼메타', ' (664)', ' (664)', '4.0%', ' (27)', ''],
    ['Total', '', '', ' 53,494,504 ', '', '', ' 2,076,456 ', ''],
  ] },
];

describe('애드이피션시 정산내역서', () => {
  it('계정상세 시트에서 계정별 광고비와 수수료 금액을 읽어요', () => {
    const p = parseAdEfficiencyWorkbook(sheets);
    expect(p.kind).toBe('adeff');
    expect(p.month).toBe('2026-11');
    expect(p.items.map(i => i.accountNo)).toEqual(['Eurohomme KR', '746-179-3994', '810-956-7658', '755-781-5642']);
    const dol = p.items[1];
    expect(dol).toMatchObject({ media: '구글', advertiserName: 'HOW-돌쇠네농산물', amount: 51264024, houseFee: 1956211, vat: 5126402 });
    expect(dol.memo).toContain('KIP 인정 48,905,268원');
    expect(p.items[2]).toMatchObject({ amount: 512310, houseFee: 0 });
    expect(p.items[3]).toMatchObject({ amount: -664, houseFee: -27 });
  });
  it('수수료 금액을 율 대신 그대로 써요(KIP 기준)', () => {
    const p = parseAdEfficiencyWorkbook(sheets);
    const items = p.items.map((it, i) => ({ ...it, id: String(i), source: 'adefficiency' }));
    const c = computeSettlement({ month: '2026-11', houseRates: {}, items }, [], []);
    expect(c.report.total.net).toBe(120272 + 1956211 - 27);
    expect(c.unmatched).toHaveLength(4);
    expect(c.warnings.some(w => w.includes('수수료율을 모르겠어요'))).toBe(false);
  });
  it('직접 입력과 겹치면 알려 줘요', () => {
    const items = [
      { id: 'a', source: 'adefficiency', media: '구글', product: '구글', accountNo: '746-179-3994', advertiserName: '돌쇠네', amount: 100, vat: 10, houseFee: 4 },
      { id: 'b', source: 'manual', media: '구글', product: '구글', accountNo: '7461793994', advertiserName: '돌쇠네', amount: 100, vat: 10, houseRate: 4 },
    ];
    const c = computeSettlement({ month: '2026-11', houseRates: {}, items }, [], []);
    expect(c.warnings.some(w => w.includes('애드이피션시 파일과 직접 입력'))).toBe(true);
  });
  it('회계 서식 음수를 읽어요', () => { expect(parseWon('(1,234)')).toBe(-1234); });
});
