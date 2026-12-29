import type { ChatRoom } from './chatApi';

export const POPUP_MAX_ROOMS = 3;

/**
 * 안 읽음 팝업에 띄울 대화방(최근 순).
 * - 알림을 끈 방은 나를 부른 메시지가 있을 때만 띄워요(메뉴의 안 읽은 수와 같은 기준).
 * - 지금 열어 둔 방(openRoomId)과, 팝업에서 이미 누른 방(clicked: 방 → 누를 때의 마지막 메시지)은 빼요. 새 메시지가 오면 다시 떠요.
 */
export function popupRooms(rooms: ChatRoom[], openRoomId: string, clicked: Record<string, string | null>): ChatRoom[] {
  return rooms
    .filter(r => r.unread > 0 && (!r.muted || r.mentioned) && r.id !== openRoomId)
    .filter(r => !(r.id in clicked) || clicked[r.id] !== r.lastMessageId)
    .sort((a, b) => String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')));
}
