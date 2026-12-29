import { describe, expect, it } from 'vitest';
import { classify, isOpenToggleOrSelfConfirmed } from '../components/GlobalActionModal';

describe('전역 확인 창: 화면을 보기만 하는 버튼에는 뜨지 않는다', () => {
  it('메뉴·보기 버튼은 창 없음', () => {
    for (const label of ['성과 보기', 'AI 추천 보기', '상세 보기', '미리보기', '처리 기록', '변경 이력']) {
      expect(classify(label), label).toBeNull();
    }
  });
  it('다운로드·연동·실행 버튼은 지금처럼 창 종류를 정한다', () => {
    expect(classify('CSV 저장')).toBe('download');
    expect(classify('지금 동기화')).toBe('connect');
    expect(classify('규칙 실행')).toBe('execute');
  });
});

describe('전역 확인 창: 펼치기 버튼과 AI 예약 패널에는 뜨지 않는다', () => {
  // DOM 없이 버튼 하나를 흉내 냅니다: attrs는 버튼 속성, inside는 감싸는 영역 선택자.
  const btn = (attrs: string[], inside: string[] = []) => ({
    hasAttribute: (a: string) => attrs.includes(a),
    closest: (sel: string) => sel.split(',').map(x => x.trim()).some(x => inside.includes(x)) ? {} : null,
  }) as unknown as Element;
  it('AI 예약 패널 머리말(ON/OFF 예약, 펼치기 버튼)은 제외', () => {
    expect(isOpenToggleOrSelfConfirmed(btn(['aria-expanded'], ['.ai-chat']))).toBe(true);
  });
  it('AI 예약 패널 안의 OFF 버튼은 자체 확인이 있어 제외', () => {
    expect(isOpenToggleOrSelfConfirmed(btn([], ['.ai-chat']))).toBe(true);
  });
  it('HOWTOM HQ 화면(메일 제목에 삭제·승인이 들어가도)은 제외', () => {
    expect(isOpenToggleOrSelfConfirmed(btn([], ['.is-company']))).toBe(true);
  });
  it('스마트폰 캠페인 카드처럼 펼치기만 하는 버튼은 제외', () => {
    expect(isOpenToggleOrSelfConfirmed(btn(['aria-expanded']))).toBe(true);
  });
  it('일반 실행 버튼은 그대로 확인 대상', () => {
    expect(isOpenToggleOrSelfConfirmed(btn([]))).toBe(false);
  });
});
