import { describe, expect, it } from 'vitest';
import { parseServiceInquiry } from '../../lib/serviceInquiries.mjs';
import { universeMenuGroups } from '../data/universeMenu';
import { advertiserGroupsFromKeys } from '../data/advertiserMenu';

describe('AI 생성형 홈페이지 만들기', () => {
  it('플러스 서비스에서 부정클릭차단 바로 아래에 있다(2027-01-01 백링크 자동화 삭제)', () => {
    const keys = universeMenuGroups.find(g => g.key === 'plus')!.items.map(i => i.key);
    expect(keys).not.toContain('backlinks');
    expect(keys.indexOf('ai-homepage')).toBe(keys.indexOf('click-guard') + 1);
  });
  it('광고주 계정에도 항상 보인다', () => {
    expect(advertiserGroupsFromKeys([]).flatMap(g => g.items).some(i => i.path === '/ai-homepage')).toBe(true);
  });
  it('문의 입력을 검사한다', () => {
    const ok = { service: 'ai-homepage', advertiserId: 'a1', phone: '010-1234-5678', message: ' 첫 줄\n둘째 줄 ' };
    expect(parseServiceInquiry(ok).value).toMatchObject({ advertiserId: 'a1', phone: '010-1234-5678', message: '첫 줄\n둘째 줄' });
    expect(parseServiceInquiry({ ...ok, service: 'constructor' }).error).toBeTruthy();
    expect(parseServiceInquiry({ ...ok, advertiserId: '' }).error).toBeTruthy();
    expect(parseServiceInquiry({ ...ok, phone: '--------' }).error).toBeTruthy();
    expect(parseServiceInquiry(null).error).toBeTruthy();
  });
});
