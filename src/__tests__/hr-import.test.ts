import { describe, expect, it } from 'vitest';
import { amountFromText, bareName, boardDate, boardPostsToHr, leaveEndFromText, parseWon, planHrImport } from '../../lib/hrImport.mjs';

const f = (label: string, text: string | string[], selected: string[] = []) => ({ label, text: Array.isArray(text) ? text : [text], options: [], selected });

describe('게시판 가져오기: 금액', () => {
  it('여러 모양의 금액을 원으로 읽어요', () => {
    expect(parseWon('69,300원 (vat포함)')).toBe(69300);
    expect(parseWon('1.427.000원')).toBe(1427000);
    expect(parseWon('50만원')).toBe(500000);
    expect(parseWon('￦971,750')).toBe(971750);
    expect(parseWon('없음')).toBeNull();
  });
  it('총금액 줄이 있으면 그것을, 없으면 거래처 줄을 더해요', () => {
    expect(amountFromText(['채운영농조합 11월 발주금액 입금요청', '총금액 : 1,218,000', '9,000'])).toEqual({ amount: 1218000, payees: [] });
    expect(amountFromText(['채운 81,000원', '더소반 600,000원', '수한농원 130,000원'])).toEqual({ amount: 811000, payees: ['채운', '더소반', '수한농원'] });
    expect(amountFromText(['바다수산- 788,000', '채운- 17,000']).amount).toBe(805000);
    expect(amountFromText(['더소반 환불건으로 스토어팜 충전금', '43,385 충전 부탁드립니다']).amount).toBe(43385);
  });
});

describe('게시판 가져오기: 날짜', () => {
  it('신청날짜와 끝나는 날', () => {
    expect(boardDate('2026.1.5 (월)')).toBe('2026-01-05');
    expect(leaveEndFromText('2025-08-12', '8월 12일 ~ 8월14일')).toBe('2025-08-14');
    expect(leaveEndFromText('2026-06-09', '26.06.09(화) ~ 26.06.11(목) 휴가 신청')).toBe('2026-06-11');
    expect(leaveEndFromText('2023-08-23', '23, 24, 25 휴가')).toBe('2023-08-25');
    expect(leaveEndFromText('2024-06-10', '6/10 - 6/14 휴가 신청드립니다.')).toBe('2024-06-14');
    expect(leaveEndFromText('2025-12-30', '12/30 ~ 1/2')).toBe('2026-01-02');
    expect(leaveEndFromText('2025-08-12', '하계 휴가')).toBe('');
  });
});

describe('게시판 가져오기: 글 바꾸기', () => {
  const posts = [
    { boardId: '100001', postId: '9000001', title: '[하우투엠] 알리고 결제 요청', date: '2026.12.01', author: '이선훈',
      fields: [f('내용 :', '알리고 자동입찰'), f('금액 :', '88,000원'), f('은행&계좌&예금주(or카드결제) :', '하나은행 보라웨어'), f('증빙서류공유 :', [], ['세금계산서 발급예정'])],
      extra: ['* 이 게시판의 처리 담당자는 조한나 팀장, 이상근 대표 입니다.'] },
    { boardId: '100001', postId: '9000002', title: '[아토모스] 구글 환불', date: '2026.11.01', author: '최시윤', fields: [f('내용 :', '환불'), f('금액 :', '4,240,600원')], extra: [] },
    { boardId: '100002', postId: '9000003', title: '[그린바스켓] 거래처 입금요청입니다', date: '2026.12.04', author: '이상근', fields: [], extra: ['채운 119,000원'] },
    { boardId: '100002', postId: '9000004', title: '거래처 발주 금액(대성과수산업)', date: '2026.12.05', author: '이상근', fields: [], extra: ['490,000원'] },
    { boardId: '100003', postId: '9000005', title: '휴가 신청드립니다.', date: '2025.08.04', author: '이선훈',
      fields: [f('이름 :', '이선훈'), f('신청날짜 :', '2025.8.12 (화)'), f('휴가/연차/반차 선택 :', [], ['휴가']), f('사유 :', '하계 휴가 8/12~8/14'), f('업무대리인 :', '최시윤 대리')], extra: [] },
    { boardId: '100003', postId: '9000006', title: '반차 신청', date: '2025.09.01', author: '최시윤',
      fields: [f('이름 :', '최시윤'), f('신청날짜 :', '2025.9.2 (화)'), f('휴가/연차/반차 선택 :', [], ['오후반차']), f('사유 :', '병원')], extra: [] },
  ];
  const r = boardPostsToHr(posts);
  it('회사·금액·받는 곳을 정해요', () => {
    expect(r.expenses).toHaveLength(4);
    const [a, b, c, d] = r.expenses;
    expect(a).toMatchObject({ company: 'howtom', amount: 88000, payee: '하나은행 보라웨어', requestedOn: '2026-12-01', requestedBy: '이선훈' });
    expect(a.detail).toContain('증빙: 세금계산서 발급예정');
    expect(a.detail).not.toContain('처리 담당자');
    expect(b.company).toBe('howtom'); // 머리말이 없거나 다른 글은 그 게시판의 회사
    expect(c).toMatchObject({ company: 'greenbasket', amount: 119000, payee: '채운' });
    expect(d).toMatchObject({ company: 'greenbasket', amount: 490000 });
  });
  it('연차 종류와 날짜를 정해요', () => {
    expect(r.leaves).toHaveLength(2);
    expect(r.leaves[0]).toMatchObject({ userName: '이선훈', kind: 'full', startOn: '2025-08-12', endOn: '2025-08-14', days: 3 });
    expect(r.leaves[0].reason).toContain('업무대리인: 최시윤 대리');
    expect(r.leaves[1]).toMatchObject({ kind: 'pm', startOn: '2025-09-02', days: 0.5 });
  });
  it('이미 있는 글은 빼고, 최근 글은 요청됨, 이름은 팀원과 맞춰요', () => {
    const plan = planHrImport(r, { existing: new Set(['9000002']), staff: [{ key: 'u1', name: '이선훈' }, { key: 'u2', name: '최시윤' }], today: '2026-12-10', recentDays: 7 });
    expect(plan.already).toBe(1);
    expect(plan.expenses.map(e => e.status)).toEqual(['done', 'requested', 'requested']);
    expect(plan.expenses[0].requestedByKey).toBe('u1');
    expect(plan.leaves.map(l => [l.userKey, l.status])).toEqual([['u1', 'approved'], ['u2', 'approved']]);
    expect(plan.unmatched).toEqual(['이상근']);
    expect(planHrImport(r, { today: '2026-12-06', recentDays: 0 }).expenses.every(e => e.status === 'done')).toBe(true);
  });
  it('직함을 떼어요', () => {
    expect(bareName('설수빈 사원')).toBe('설수빈');
    expect(bareName('이선훈팀장님')).toBe('이선훈');
  });
});
