// 회사 업무 화면 공통 모양: 설명 줄이기와 처리율 계산
import { describe, expect, it } from 'vitest';
import { handledPercent, splitDescription } from '../control/CompanyUi';

describe('splitDescription', () => {
  it('첫 문장과 나머지로 나눈다', () => {
    expect(splitDescription('요청을 처리해요. 기다리는 요청이 위에 와요.')).toEqual(['요청을 처리해요.', '기다리는 요청이 위에 와요.']);
  });
  it('한 문장이거나 숫자·IP의 점에서는 나누지 않는다', () => {
    expect(splitDescription('한 문장이에요.')).toEqual(['한 문장이에요.', '']);
    expect(splitDescription('지금 IP: 1.2.3.4 범위도 돼요.')).toEqual(['지금 IP: 1.2.3.4 범위도 돼요.', '']);
  });
});

describe('handledPercent', () => {
  it('남은 일이 있으면 100%로 올림하지 않는다', () => {
    expect(handledPercent(1000, 1)).toBe(99);
    expect(handledPercent(14, 4)).toBe(71);
    expect(handledPercent(5, 0)).toBe(100);
    expect(handledPercent(0, 0)).toBe(0);
  });
});
