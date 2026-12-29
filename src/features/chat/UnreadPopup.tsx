/**
 * 안 읽은 알림·채팅 팝업(HOWTOM HQ 모든 화면의 오른쪽 아래).
 * 저절로 사라지지 않고, 눌러서 그 대화방을 열거나 다른 곳에서 읽으면 없어집니다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { chatApi, type ChatRoom } from './chatApi';
import { useChat } from './ChatProvider';
import { POPUP_MAX_ROOMS, popupRooms } from './unreadPopup';
import './chat.css';

const timeText = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

export function UnreadPopup() {
  const { me, total, subscribe } = useChat();
  const { pathname, search } = useLocation();
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [clicked, setClicked] = useState<Record<string, string | null>>({});
  const timer = useRef<number | null>(null);
  const seq = useRef(0);
  const allowed = Boolean(me?.enabled && me.allowed);
  const myKey = me?.userKey;

  // 몰아서 오는 메시지는 한 번만 읽어요. 늦게 온 옛 응답은 버려요.
  const reload = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const n = ++seq.current;
      chatApi.rooms().then(r => { if (n === seq.current) setRooms(r.items.filter(x => x.unread > 0)); }).catch(() => {});
    }, 300);
  }, []);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); seq.current += 1; }, []);
  useEffect(() => { if (allowed && total > 0) reload(); }, [allowed, total, reload]);
  useEffect(() => {
    if (!allowed) return undefined;
    return subscribe(ev => {
      if (ev.type === 'message' ? ev.message.senderKey !== myKey : ev.type === 'read' ? ev.userKey === myKey : ev.type === 'reconnected') reload();
    });
  }, [allowed, myKey, subscribe, reload]);

  const onChatPage = pathname.startsWith('/work/chat');
  const openRoom = onChatPage ? new URLSearchParams(search).get('room') || '' : '';
  const list = allowed && total > 0 ? popupRooms(rooms, openRoom, clicked) : [];
  if (!list.length) return null;
  const count = list.reduce((sum, r) => sum + r.unread, 0);
  const more = list.length - POPUP_MAX_ROOMS;

  return (
    <section className={`hchat-popup${onChatPage ? ' on-chat' : ''}`} role="status" aria-label={`확인하지 않은 알림 ${count}개`}>
      <header><Bell size={18} aria-hidden="true" /><strong>확인하지 않은 알림</strong><span className="hchat-count">{count > 99 ? '99+' : count}</span></header>
      <ul>
        {list.slice(0, POPUP_MAX_ROOMS).map(r => (
          <li key={r.id}>
            <Link to={`/work/chat?room=${encodeURIComponent(r.id)}`} onClick={() => setClicked(c => ({ ...c, [r.id]: r.lastMessageId }))}>
              <span className="hchat-popup-top"><b>{r.title}</b>{r.mentioned && <em>나를 부름</em>}<time>{timeText(r.lastMessageAt)}</time></span>
              <span className="hchat-popup-text">{r.kind !== 'dm' && r.systemKey !== 'alerts' && r.lastSender ? `${r.lastSender}: ` : ''}{r.lastPreview || '새 메시지'}</span>
              <span className="hchat-popup-go">{r.unread > 1 ? `${r.unread}개 확인하기` : '확인하기'}</span>
            </Link>
          </li>
        ))}
      </ul>
      {more > 0 && <Link to="/work/chat" className="hchat-popup-more">다른 대화방 {more}곳 더 보기</Link>}
    </section>
  );
}
