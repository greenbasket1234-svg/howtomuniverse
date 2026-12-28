import { describe, expect, it } from 'vitest';
import { maskName, rentcarAlert, rentcarAlertMode, rentcarAlertText } from '../../lib/rentcarAlert.mjs';

describe('하우투카 새 상담 알림', () => {
  it('이름은 가리고 연락처는 넣지 않아요', () => {
    expect(maskName('홍길동')).toBe('홍*동');
    expect(maskName('김수')).toBe('김*');
    expect(maskName('남궁민수')).toBe('남**수');
    const a = rentcarAlert({ name: '홍길동', phone: '01012345678', car: '쏘렌토', trim: '노블레스', entry: 'ai', media: 'meta', duplicate: false }, 'https://app.howtom.co.kr/');
    expect(a.title).toBe('하우투카 새 상담 · 홍*동');
    expect(a.body).toBe('쏘렌토 노블레스 · AI 상담 · 유입 메타');
    expect(a.url).toBe('https://app.howtom.co.kr/howtocar/leads');
    expect(JSON.stringify(a)).not.toContain('0101234');
    expect(rentcarAlertText(a)).toBe('[하우투카] 새 상담 · 홍*동\n쏘렌토 노블레스 · AI 상담 · 유입 메타\nhttps://app.howtom.co.kr/howtocar/leads');
  });
  it('검색 유입과 차종 상담도 읽기 쉽게', () => {
    expect(rentcarAlert({ name: '이영', car: '', media: 'naver_organic', duplicate: true }).body).toBe('차종 상담 · 유입 네이버 검색 · 최근에 신청한 번호');
  });
  it('보낼 곳 설정', () => {
    expect(rentcarAlertMode({ RENTCAR_ALERT: 'works' })).toEqual({ works: true, push: false, chat: true });
    expect(rentcarAlertMode({ RENTCAR_ALERT: 'off' })).toEqual({ works: false, push: false, chat: false });
    expect(rentcarAlertMode({})).toEqual({ works: true, push: true, chat: true });
  });
});
