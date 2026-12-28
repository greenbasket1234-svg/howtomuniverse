import { describe, expect, it } from 'vitest';
import { titleWithBadge } from '../layouts/useTitleBadge';

describe('탭 제목 확인할 일 수', () => {
  it('앞에 숫자를 붙이고 다시 붙여도 겹치지 않아요', () => {
    expect(titleWithBadge('HOWTOM HQ', 3)).toBe('(3) HOWTOM HQ');
    expect(titleWithBadge('(3) HOWTOM HQ', 5)).toBe('(5) HOWTOM HQ');
    expect(titleWithBadge('(99+) HOWTOM HQ', 0)).toBe('HOWTOM HQ');
    expect(titleWithBadge('HOWTOM', 120)).toBe('(99+) HOWTOM');
  });
});
