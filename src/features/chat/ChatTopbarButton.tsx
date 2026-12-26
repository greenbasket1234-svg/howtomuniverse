import { MessageCircle } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useChat } from './ChatProvider';
import './chat.css';

/** 상단 바의 사내 채팅 말풍선(안 읽은 메시지 수). 채팅을 쓸 수 있는 직원에게만 보입니다. */
export function ChatTopbarButton() {
  const { me, total } = useChat();
  const { pathname } = useLocation();
  if (!me?.enabled || !me.allowed) return null;
  const label = total > 0 ? `사내 채팅, 안 읽은 메시지 ${total}개` : '사내 채팅';
  return (
    <Link to="/work/chat" className="hchat-topbtn" aria-label={label} title="사내 채팅" aria-current={pathname.startsWith('/work/chat') ? 'page' : undefined}>
      <MessageCircle size={18} aria-hidden="true" />
      {total > 0 && <span className="hchat-count">{total > 99 ? '99+' : total}</span>}
    </Link>
  );
}
