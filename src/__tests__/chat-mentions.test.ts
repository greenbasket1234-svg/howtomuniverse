import { describe, expect, it } from 'vitest';
import { extractMentions, mentionsUser } from '../../lib/hub/chat.mjs';
import { mentionQueryAt } from '../pages/StaffChatPage';

const members = [{ key: 'u1', name: '조한나' }, { key: 'u2', name: '김' }, { key: 'u3', name: '김직원' }];
describe('@멘션 찾기', () => {
  it('이름과 @전체를 찾고 긴 이름을 먼저 봐요', () => {
    expect(extractMentions('@조한나 확인 부탁드려요', members)).toEqual(['u1']);
    expect(extractMentions('@김직원님 이거요', members)).toEqual(['u3']);
    expect(extractMentions('@김 @전체 공지', members).sort()).toEqual(['all', 'u2']);
  });
  it('메일 주소나 1:1의 @전체는 멘션이 아니에요', () => {
    expect(extractMentions('a@조한나.com', members)).toEqual([]);
    expect(extractMentions('@전체 봐 주세요', members, { allowAll: false })).toEqual([]);
    expect(extractMentions('(@조한나) 참고', members)).toEqual(['u1']);
  });
  it('나를 불렀는지', () => {
    expect(mentionsUser(['u1'], 'u1')).toBe(true);
    expect(mentionsUser(['all'], 'u9')).toBe(true);
    expect(mentionsUser([], 'u1')).toBe(false);
  });
  it('입력창에서 @ 뒤 글자 찾기', () => {
    expect(mentionQueryAt('안녕 @조', 5)).toEqual({ start: 3, query: '조' });
    expect(mentionQueryAt('@', 1)).toEqual({ start: 0, query: '' });
    expect(mentionQueryAt('a@b', 3)).toBeNull();
    expect(mentionQueryAt('@조한나 안녕', 8)).toBeNull();
  });
});
