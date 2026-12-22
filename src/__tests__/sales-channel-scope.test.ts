import { describe, expect, it } from 'vitest';
import { salesRuleAdvertisersInScope } from '../utils/salesChannel';

const advs = [
  { id: 'a1', name: '땡큐파머스' },
  { id: 'a2', name: '리얼메타' },
  { id: 'a3', name: '서울우리아이치과' },
];

describe('대시보드 판매처 선택 범위', () => {
  it('전체를 보면 규칙 있는 광고주(땡큐파머스)가 잡힌다', () => {
    expect(salesRuleAdvertisersInScope(advs, {}).map(a => a.name)).toEqual(['땡큐파머스']);
  });
  it('상단 검색으로 리얼메타만 보면 판매처 선택이 없다', () => {
    expect(salesRuleAdvertisersInScope(advs, { filterValue: '리얼메타' })).toEqual([]);
  });
  it('주소로 리얼메타를 고르면 검색어와 상관없이 판매처 선택이 없다', () => {
    expect(salesRuleAdvertisersInScope(advs, { brandId: 'a2', filterValue: '땡큐' })).toEqual([]);
  });
  it('땡큐파머스를 고르면 다시 잡힌다', () => {
    expect(salesRuleAdvertisersInScope(advs, { filterValue: '땡큐' }).map(a => a.id)).toEqual(['a1']);
    expect(salesRuleAdvertisersInScope(advs, { brandId: 'a1' }).map(a => a.id)).toEqual(['a1']);
  });
});

describe('땡큐파머스 카카오 판매처', () => {
  it('카카오는 이름과 상관없이 자사몰', async () => {
    const { salesChannelOf } = await import('../utils/salesChannel');
    expect(salesChannelOf('카카오 메시지: 돼지국밥', '땡큐파머스', 'kakao')).toBe('own');
    expect(salesChannelOf('SS_테스트', '땡큐파머스', 'kakao')).toBe('own');
  });
});
