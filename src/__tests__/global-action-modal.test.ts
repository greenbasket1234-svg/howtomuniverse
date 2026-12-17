import { describe, expect, it } from 'vitest';
import { classify } from '../components/GlobalActionModal';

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
