import { describe, expect, it } from 'vitest';
import {
  parseAmount, parseVat, idOnly, scrubSecrets, normalizeRequestInput, planRequestApply, boardPostsToRequests, boardKind, requestExportTable,
} from '../../lib/adRequests.mjs';
import { normalizeBusinessNo, normalizeRate, normalizeEntryInput } from '../../lib/adLedger.mjs';
import { parseBoardArticle, parseBoardIndex, filterRequests, fundsTotals, emptyRequestFilters, type LedgerRequest } from '../control/adRequestsApi';

const radio = (label: string, opts: Array<[string, boolean]>) =>
  `<div><div><h4>${label}</h4></div><div><ul>${opts.map(([t, on]) => `<li><div><span><img class="_template-icon" src="https://x/template/editor/${on ? 'common_18_formradio_selected_fill' : 'common_18_checkbox_normal_fill'}.svg"></span><div>${t}</div></div></li>`).join('')}</ul></div></div>`;
const text = (label: string, ...values: string[]) => `<div><div><h4>${label}</h4></div><div>${values.map(v => `<div>${v}</div>`).join('')}</div></div>`;
const article = (inner: string, after = '') => `<html><body><div class='view'><p class='subject'>제목</p><div class='msg'><div><h2>템플릿</h2><div>템플릿수정</div>${inner}</div>${after}</div></div></body></html>`;

describe('게시판 백업 글 읽기(브라우저)', () => {
  it('서식 칸·고른 항목·안내 문구', () => {
    const html = article(text('상품명 : (ex. 네이버 , 구글 등)', '틱톡') + radio('신규 or 이관 신청', [['신규', true], ['이관', false]])
      + text('광고계정ID :', '집에서먹자0907 / 7140556217490997249') + radio('세금계산서 발급 여부', [['YES', false], ['NO', false], ['위임', true]]), '<div>추가로 메모</div>');
    const r = parseBoardArticle(html);
    expect(r.fields.map(f => f.label)).toEqual(['상품명 : (ex. 네이버 , 구글 등)', '신규 or 이관 신청', '광고계정ID :', '세금계산서 발급 여부']);
    expect(r.fields[1]).toMatchObject({ options: ['신규', '이관'], selected: ['신규'] });
    expect(r.fields[3].selected).toEqual(['위임']);
    // 서식 뒤에 붙은 글은 마지막 칸의 글로 읽혀요(원문에 남음).
    expect(r.fields[3].text).toContain('추가로 메모');
    expect(r.extra).not.toContain('템플릿');
  });
  it('서식이 없는 글은 줄 그대로', () => {
    expect(parseBoardArticle(article('<div>네이버 / A / 1 / yes / B / X</div><div>-&gt;</div><div>네이버 / A / 2 / yes / B / X</div>')).extra)
      .toEqual(['네이버 / A / 1 / yes / B / X', '->', '네이버 / A / 2 / yes / B / X']);
  });
  it('옛 아이콘(ico_radio_on)도 고른 것으로 읽음', () => {
    const html = article(`<h4>세금계산서 발급 여부</h4><ul><li><img src="/editor/ico_radio_on.svg"><div>YES</div></li><li><img src="/editor/ico_radio.svg"><div>NO</div></li></ul>`);
    expect(parseBoardArticle(html).fields[0].selected).toEqual(['YES']);
  });
  it('글 목록', () => {
    const list = parseBoardIndex(`<ul class='list'><li><p class='subject'><a href="4070000000217926837.html">[아토모스] 해담촌 구글 충전 요청</a></p><span class='date'>2026.12.21</span><p class='register'><span>이선훈</span> <span>HOWTOM</span></p></li></ul>`);
    expect(list).toEqual([{ postId: '4070000000217926837', title: '[아토모스] 해담촌 구글 충전 요청', date: '2026.12.21', author: '이선훈' }]);
  });
});

describe('요청 값 읽기', () => {
  it('금액·VAT', () => {
    expect(parseAmount('847만원(VAT 포함)')).toBe(8_470_000);
    expect(parseAmount('330,000원(vat포함)')).toBe(330_000);
    expect(parseAmount('3,300만원')).toBe(33_000_000);
    expect(parseAmount('1억 2,000만원')).toBe(120_000_000);
    expect(parseAmount('5%')).toBeNull();
    expect(parseAmount('')).toBeNull();
    expect(parseVat('110만원 (vat 포함)')).toBe('included');
    expect(parseVat('100만원 VAT별도')).toBe('excluded');
  });
  it('비밀번호는 남기지 않음', () => {
    expect(idOnly('네이버 _fs6066 / secret!!')).toBe('네이버 _fs6066');
    expect(idOnly('abc pw:1234')).toBe('abc');
    expect(scrubSecrets('ID / PW : kookdae / secret1')).toBe('ID / PW : kookdae');
    expect(scrubSecrets('id : kookdaelife, pw : secret')).toBe('id : kookdaelife, pw : (지움)');
    expect(scrubSecrets('주민번호 900101-1234567')).toBe('주민번호 900101-1******');
  });
  it('사업자등록번호·수수료율', () => {
    expect(normalizeBusinessNo('1234567890')).toBe('123-45-67890');
    expect(normalizeBusinessNo('123-45-6789')).toBeNull();
    expect(normalizeBusinessNo('')).toBe('');
    expect(normalizeRate('5%')).toBe(5);
    expect(normalizeRate('2.5')).toBe(2.5);
    expect(normalizeRate('120')).toBeNull();
    expect(normalizeEntryInput({ media: '네이버', advertiserName: 'A', businessNo: '12-3', commissionMode: 'none' }).error).toContain('사업자등록번호');
    expect(normalizeEntryInput({ media: '네이버', advertiserName: 'A', businessNo: '123 45 67890', commissionMode: 'fee', commissionRate: '5%' }).value).toMatchObject({ businessNo: '123-45-67890', commissionRate: 5 });
    expect(normalizeEntryInput({ media: '네이버', advertiserName: 'A', commissionMode: 'none', commissionRate: '5' }).value!.commissionRate).toBeNull();
  });
});

describe('새 요청 확인', () => {
  it('입출금: 금액 필수, 비밀번호 버림', () => {
    expect(normalizeRequestInput({ kind: 'funds', payload: { advertiserName: '해담촌' } }).error).toContain('금액');
    const v = normalizeRequestInput({ kind: 'funds', payload: { type: 'charge', media: '구글', advertiserName: '해담촌', accountNo: '688 / pw', amountText: '847만원', vat: 'included' } }).value!;
    expect(v).toMatchObject({ kind: 'funds', amount: 8_470_000, title: '충전 · 구글 · 해담촌' });
    expect(v.payload.accountNo).toBe('688');
  });
  it('내용 변경: 계정과 바꿀 칸이 있어야 함', () => {
    expect(normalizeRequestInput({ kind: 'change', payload: { changes: { memo: 'x' } } }).error).toContain('계정');
    expect(normalizeRequestInput({ kind: 'change', entryId: '00000000-0000-0000-0000-000000000001', payload: { changes: {} } }).error).toContain('칸');
    expect(normalizeRequestInput({ kind: 'change', entryId: '00000000-0000-0000-0000-000000000001', payload: { changes: { accountNo: '2', hacked: 'x' } } }).value!.payload.changes).toEqual({ accountNo: '2' });
  });
});

describe('처리 완료하면 장부에', () => {
  const entry = {
    id: 'e1', media: '네이버', advertiserName: 'A사', loginId: '', accountNo: '1', businessNo: '', taxMode: 'yes', partnerId: '', commissionMode: 'none',
    commissionRecipient: '', commissionRate: '', status: 'active', memo: '', registeredBy: '', registeredOn: '2026-01-01', advertiserId: '',
  };
  it('신규: 새 줄과 영업 경로 이름', () => {
    const plan = planRequestApply({ kind: 'new', payload: { media: '구글', advertiserName: 'B사', accountNo: '9', taxMode: 'delegated', partnerName: '아토모스', commissionMode: 'business', commissionRecipient: '이선훈', commissionRate: 5, transfer: 'transfer' }, requestedBy: '최시윤', requestedOn: '2026-12-21', memo: '' }, null);
    expect(plan.create).toMatchObject({ media: '구글', advertiserName: 'B사', taxMode: 'delegated', commissionMode: 'business', commissionRate: 5, registeredBy: '최시윤', memo: '이관 신청으로 등록' });
    expect(plan.partnerName).toBe('아토모스');
  });
  it('내용 변경: 바꾼 칸만', () => {
    const plan = planRequestApply({ kind: 'change', payload: { changes: { accountNo: '2', businessNo: '1234567890' } } }, entry);
    expect(plan.update).toMatchObject({ accountNo: '2', businessNo: '123-45-67890', advertiserName: 'A사' });
    expect(planRequestApply({ kind: 'change', payload: { changes: { accountNo: '2' } } }, null).error).toBeTruthy();
  });
  it('수수료: 고른 계정의 수수료 칸, 계정이 없으면 장부 그대로', () => {
    expect(planRequestApply({ kind: 'commission', payload: { recipient: '도반글로벌', rate: 6, payMode: 'business' } }, entry).update).toMatchObject({ commissionMode: 'business', commissionRecipient: '도반글로벌', commissionRate: 6 });
    expect(planRequestApply({ kind: 'commission', payload: { recipient: 'x', rate: 1 } }, null)).toEqual({ none: true });
    expect(planRequestApply({ kind: 'funds', payload: {} }, entry)).toEqual({ none: true });
  });
});

describe('게시판 글 → 요청', () => {
  const f = (label: string, text: string[] = [], selected: string[] = []) => ({ label, text, options: selected, selected });
  const posts = [
    { boardId: 'B1', postId: '1', title: '[아토모스] 해담촌 구글 충전 요청', date: '2026.12.21', author: '이선훈', extra: [], fields: [
      f('매체사 :', ['구글_애드이피션시']), f('광고주명 :', ['해담촌']), f('ID / PW :', ['688-982-3246 / pw123']), f('금액 (vat포함/별도) :', ['847만원(VAT 포함)']), f('은행&계좌&예금주 :', ['매체사 계좌 입금 시 또는 환불요청시 입력해주세요.'])] },
    { boardId: 'B1', postId: '2', title: '[하우투엠]구글_돌쇠네 충전요청합니다.', date: '2021.05.14', author: '김나영', fields: [], extra: ['매체사 : 구글', '광고주명 : 돌쇠네농산물', '금액 : 220만원(vat포함)'] },
    { boardId: 'B2', postId: '3', title: '[집에서먹자] 틱톡 광고계정 신규신청서', date: '2026.10.07', author: '최시윤', extra: ['* 제목은 상품명_광고주명으로'], fields: [
      f('상품명 : (ex. 네이버 , 구글 등)', ['틱톡']), f('신규 or 이관 신청', [], ['이관']), f('광고주 계정명[사업자명] :', ['사업자명은 위임일 경우 실제 세금계산서', '집에서먹자']),
      f('광고계정ID :', ['집에서먹자0907 / 7140556217490997249']), f('담당자(영업자) :', ['재대행사, 프리랜서, 영업자 등', '집에서먹자']), f('세금계산서 발급 여부', [], ['위임']), f('광고주 서비스 :', [], ['사업자지급']), f('영업자 수수료지급', [], ['이선훈'])] },
    { boardId: 'B3', postId: '4', title: '[수수료지급 신청] 전라도청년 애드부스트', date: '2026.09.08', author: '이선훈', extra: [], fields: [
      f('담당자명 :', ['영업자명 or 프리랜서명 or 재대행사명 기재', '전라도청년']), f('매체사 :', ['advoost']), f('계정ID /PW :', ['1810223 / secret']), f('수수료율(%) :', ['9%']), f('수수료지급 방식 :', [], ['개인 지급 (신분증사본, 통장사본 제출)'])] },
    { boardId: 'B4', postId: '5', title: '[하우투엠] 전라도청년 광고계정 내용변경신청', date: '2026.12.02', author: '이선훈', fields: [], extra: ['네이버 / 전라도청년 / jeollayouth / 1810223 / yes / 이선훈 / X', '->', '네이버 / 전라도청년 / jeollayouth / 1810223 / yes / 이선훈 / 사업자 지급'] },
  ];
  it('종류별로 읽음', () => {
    const r = boardPostsToRequests(posts);
    expect(r.map(x => x.kind)).toEqual(['funds', 'funds', 'new', 'commission', 'change']);
    expect(r[0]).toMatchObject({ amount: 8_470_000, requestedOn: '2026-12-21', requestedBy: '이선훈', postId: '1' });
    expect(r[0].payload).toMatchObject({ type: 'charge', media: '구글', advertiserName: '해담촌', accountNo: '688-982-3246', vat: 'included', bank: '' });
    expect(r[1].payload).toMatchObject({ media: '구글', advertiserName: '돌쇠네농산물' });
    expect(r[1].amount).toBe(2_200_000);
    expect(r[2].payload).toMatchObject({ media: '틱톡', transfer: 'transfer', advertiserName: '집에서먹자', loginId: '집에서먹자0907', accountNo: '7140556217490997249', partnerName: '집에서먹자', taxMode: 'delegated', commissionMode: 'business', commissionRecipient: '이선훈' });
    expect(r[3].payload).toMatchObject({ recipient: '전라도청년', media: 'advoost', accountNo: '1810223', rate: 9, payMode: 'personal' });
    expect(r[4].payload.afterText).toContain('사업자 지급');
    expect(JSON.stringify(r)).not.toMatch(/secret|pw123/);
    expect(r[2].originalText).not.toContain('* 제목은');
  });
  it('서식 글이 절반도 안 되는 게시판은 내용 변경', () => {
    expect(boardKind([posts[4], posts[4], posts[2]])).toBe('change');
    expect(boardKind([posts[0], posts[1]])).toBe('funds');
  });
  it('같은 글 번호는 한 번만', () => {
    expect(boardPostsToRequests([posts[0], posts[0]])).toHaveLength(1);
  });
  it('엑셀 표는 수식이 생기지 않게', () => {
    const t = requestExportTable([{ kind: 'funds', status: 'done', title: '=1+1', payload: { type: 'charge' }, amount: 1000, requestedBy: '', requestedOn: '', handledBy: '', handledAt: null, memo: '' }]);
    expect(t[1][3]).toBe("'=1+1");
  });
});

describe('요청 화면 필터·합계', () => {
  const base: LedgerRequest = { id: '1', kind: 'funds', status: 'done', entryId: '', payload: { type: 'charge', media: '구글', advertiserName: '해담촌' }, title: '충전', memo: '', amount: 1000, requestedBy: '이선훈', requestedOn: '2026-12-21', handledBy: '', handledAt: null, rejectReason: '', source: 'import', entryLabel: '' };
  const list: LedgerRequest[] = [base, { ...base, id: '2', payload: { type: 'refund', advertiserName: 'B' }, amount: 300 }, { ...base, id: '3', status: 'rejected', amount: 5000 }, { ...base, id: '4', kind: 'new', status: 'pending', requestedOn: '2026-11-02', amount: null }];
  it('필터', () => {
    expect(filterRequests(list, { ...emptyRequestFilters, kind: 'new' }).map(r => r.id)).toEqual(['4']);
    expect(filterRequests(list, { ...emptyRequestFilters, status: 'pending' }).map(r => r.id)).toEqual(['4']);
    expect(filterRequests(list, { ...emptyRequestFilters, month: '2026-11' }).map(r => r.id)).toEqual(['4']);
    expect(filterRequests(list, { ...emptyRequestFilters, query: '해담' }).map(r => r.id)).toEqual(['1', '3', '4']);
  });
  it('입출금 합계는 반려 제외', () => {
    expect(fundsTotals(list)).toEqual({ charge: 1000, refund: 300 });
  });
});

describe('세금계산서 게시판', () => {
  const post = (i: number, title: string, extra: string[] = []) => ({ postId: `t${i}`, boardId: 'tax', title, date: '2026. 11. 5. 10:00', author: '이선훈', fields: [], extra });
  it('제목에 세금계산서가 많으면 세금계산서 게시판으로 읽고 제목에서 칸을 꺼내요', () => {
    const list = [
      post(1, '[하우투엠] 아토모스 10월 모비온 수수료 세금계산서 발행요청', ['사업자등록번호 : 123-45-67890', '금액 : 330,000원(VAT 포함)']),
      post(2, '[하우투엠] 주식회사 리얼메타(알에스컴퍼니) 세금계산서 발행요청'),
      post(3, '[하우투엠] 대전사랑이사 구글 세금계산서 발행'),
    ];
    expect(boardKind(list)).toBe('tax');
    const [a, b, c] = boardPostsToRequests(list);
    expect(a).toMatchObject({ kind: 'tax', amount: 330000, payload: { company: 'howtom', billFor: 'fee', media: '모비온', advertiserName: '아토모스', businessNo: '123-45-67890', month: '2026-10', vat: 'included' } });
    expect(b.payload).toMatchObject({ billFor: 'ad', media: '', advertiserName: '주식회사 리얼메타(알에스컴퍼니)' });
    expect(c.payload).toMatchObject({ media: '구글', advertiserName: '대전사랑이사' });
    expect(planRequestApply({ kind: 'tax', payload: a.payload } as never, null, [])).toEqual({ none: true });
  });
  it('새 세금계산서 요청은 받는 곳이 있어야 하고 금액은 비워도 돼요', () => {
    expect(normalizeRequestInput({ kind: 'tax', payload: {} }).error).toBeTruthy();
    const ok = normalizeRequestInput({ kind: 'tax', payload: { advertiserName: '다방이사', media: '구글', month: '2026-11', billFor: 'ad' } });
    expect(ok.value).toMatchObject({ kind: 'tax', amount: null, title: '세금계산서 · 다방이사 · 구글 · 11월분' });
    expect(normalizeRequestInput({ kind: 'tax', payload: { advertiserName: 'x', amountText: '330,000원' } }).value?.amount).toBe(330000);
  });
  it('게시판 서식(사업자명·작성일자·품목·금액·추가내용)을 읽고 안내 문구는 버려요', () => {
    const f = (label: string, ...text: string[]) => ({ label, text, options: [], selected: [] });
    const list = [{ postId: 'q1', boardId: 'tx', title: '[하우투엠] 1월 페이스북 세금계산서 발행요청', date: '2026.02.04', author: '이선훈', extra: [], fields: [
      f('사업자명 :', '가나치과, 다라수산'), f('작성일자 :', '세금계산서 발행일 지정', '2026.2.4 (수)'), f('품목 :', '블로그 / 홈페이지제작 / 페이스북 대행수수료 등', '페이스북 대행수수료'),
      f('금액 :', 'VAT포함 / 별도 여부 구분해서 작성해주시기 바랍니다.', '가나치과 : 430,545원(VAT포함)', '다라수산 : 74,185원(VAT포함)'),
      f('추가내용 :', '기타 요청 사항이 있을 경우 입력해주시기 바랍니다.', '다라수산 계산서는 tax@example.com 으로 보내주세요'),
    ] }];
    const [r] = boardPostsToRequests(list);
    expect(r).toMatchObject({ kind: 'tax', amount: 504730, payload: { advertiserName: '가나치과, 다라수산', issueDate: '2026-02-04', item: '페이스북 대행수수료', media: 'Meta', billFor: 'ad', month: '2026-01', email: 'tax@example.com', vat: 'included' } });
    expect(JSON.stringify(r.payload)).not.toMatch(/발행일 지정|기타 요청 사항/);
  });
});
