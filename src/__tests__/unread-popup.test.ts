import { describe, expect, it } from 'vitest';
import { popupRooms } from '../features/chat/unreadPopup';
import type { ChatRoom } from '../features/chat/chatApi';

const room = (id: string, over: Partial<ChatRoom> = {}): ChatRoom => ({
  id, kind: 'group', systemKey: null, title: id, name: id, departmentId: null, myRole: 'member', muted: false, mutedUntil: null, unread: 1, mentioned: false,
  lastReadId: '0', lastMessageId: '10', lastMessageAt: '2026-12-29T01:00:00.000Z', lastPreview: '', lastSender: '', readOnly: false, members: [], ...over,
});
const ids = (rooms: ChatRoom[], open = '', clicked: Record<string, string | null> = {}) => popupRooms(rooms, open, clicked).map(r => r.id);

describe('안 읽은 알림 팝업', () => {
  it('안 읽은 방만 최근 순으로', () => {
    expect(ids([room('a'), room('b', { unread: 0 }), room('c', { lastMessageAt: '2026-12-29T02:00:00.000Z' })])).toEqual(['c', 'a']);
  });
  it('알림을 끈 방은 나를 불렀을 때만', () => {
    expect(ids([room('a', { muted: true }), room('b', { muted: true, mentioned: true })])).toEqual(['b']);
  });
  it('지금 연 방은 빼요', () => { expect(ids([room('a'), room('b')], 'a')).toEqual(['b']); });
  it('누른 방은 없어지고 새 메시지가 오면 다시 떠요', () => {
    expect(ids([room('a')], '', { a: '10' })).toEqual([]);
    expect(ids([room('a', { lastMessageId: '11' })], '', { a: '10' })).toEqual(['a']);
  });
});
