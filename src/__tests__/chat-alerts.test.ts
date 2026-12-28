import { describe, expect, it } from 'vitest';
import { requestChatAlert, expenseChatAlert, expenseResultChatAlert, leaveChatAlert, rentcarChatAlert } from '../../lib/hub/chatAlerts.mjs';
import { alertBody, canDeleteMessage, canEditMessage, messageFromRow, normalizeAlertLink } from '../../lib/hub/chat.mjs';

describe('사내 채팅 업무 알림 글', () => {
  it('업무요청·세금계산서는 종류와 자세히 보기 주소', () => {
    const a = requestChatAlert({ id: 'abc-1', kind: 'tax', title: '12월 세금계산서' }, '이상근');
    expect(a.title).toBe('새 업무요청 · 세금계산서 · 12월 세금계산서');
    expect(a.lines).toEqual(['올린 사람: 이상근']);
    expect(a.link).toBe('/work/requests/tax?open=abc-1');
    expect(requestChatAlert({ id: '1', kind: 'zzz', title: 'x' }, '').link).toBe('/work/requests?open=1');
  });
  it('지출요청은 회사·금액·지급일', () => {
    const a = expenseChatAlert({ id: 'e1', company: 'howtom', title: '사무용품', amount: 32000, dueOn: '2026-12-31' }, '김직원');
    expect(a.title).toBe('새 지출요청 · 하우투엠 · 사무용품 · 32,000원');
    expect(a.lines).toEqual(['지급일: 2026-12-31', '올린 사람: 김직원']);
    expect(a.link).toBe('/work/expenses?open=e1');
  });
  it('지출요청 결과는 완료·반려와 메모', () => {
    expect(expenseResultChatAlert({ id: 'e1', title: '사무용품' }, 'done', '입금함').title).toBe('지출요청 완료 · 사무용품');
    const r = expenseResultChatAlert({ id: 'e1', title: '사무용품' }, 'rejected', '영수증 필요');
    expect(r.title).toBe('지출요청 반려 · 사무용품');
    expect(r.lines).toEqual(['반려 사유: 영수증 필요']);
  });
  it('연차 요청은 종류·날짜·일수·사유와 연차 화면 주소', () => {
    const a = leaveChatAlert({ id: 'l1', kind: 'full', startOn: '2027-01-05', endOn: '2027-01-06', days: 2, reason: '개인 사정' }, '김직원');
    expect(a.title).toBe('연차 요청 · 김직원');
    expect(a.lines).toEqual(['2027-01-05 ~ 2027-01-06 · 2일', '사유: 개인 사정']);
    expect(a.link).toBe('/work/attendance/leave?open=l1');
    expect(leaveChatAlert({ id: 'l2', kind: 'am', startOn: '2027-01-05', endOn: '2027-01-05', days: 0.5 }, '박영업').lines).toEqual(['2027-01-05 · 0.5일', '']);
  });
  it('하우투카는 사이트 안 주소로', () => {
    expect(rentcarChatAlert({ title: '하우투카 새 상담 · 홍*동', body: '쏘렌토', url: 'https://app.howtom.co.kr/howtocar/leads' })).toEqual({ title: '하우투카 새 상담 · 홍*동', lines: ['쏘렌토'], link: '/howtocar/leads' });
  });
  it('자세히 보기 주소는 사이트 안 주소만', () => {
    expect(normalizeAlertLink('/work/expenses?open=1')).toBe('/work/expenses?open=1');
    expect(normalizeAlertLink('https://evil.example')).toBeNull();
    expect(normalizeAlertLink('//evil.example')).toBeNull();
    expect(normalizeAlertLink('/a b')).toBeNull();
    expect(alertBody('제목', ['', '한 줄'])).toBe('제목\n한 줄');
  });
  it('알림 메시지는 고치거나 지울 수 없고 주소를 실어요', () => {
    const row = { id: 1, room_id: 'r', sender_key: 'owner', kind: 'alert', body: 'x', link: '/work', created_at: new Date().toISOString() };
    expect(canEditMessage(row, 'owner')).toBe(false);
    expect(canDeleteMessage(row, 'owner')).toBe(false);
    expect(messageFromRow(row).link).toBe('/work');
  });
});
