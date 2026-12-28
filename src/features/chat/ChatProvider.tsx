/**
 * 사내 채팅 실시간 연결(탭마다 하나). 앱 화면 전체를 감싸서 상단 말풍선·메뉴 숫자·채팅 화면이 같이 씁니다.
 * - 서버가 보내는 이벤트(SSE)를 fetch로 받습니다(로그인 헤더를 보내야 해서 EventSource 대신).
 * - 끊기면 다시 붙고, 붙지 못하는 동안은 20초마다 새 메시지를 확인합니다.
 * - 이 연결은 '화면을 쓰는 중'으로 치지 않아서, 30분 자동 로그아웃은 그대로입니다.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { API_BASE } from '../../config/runtime';
import { useAuth } from '../../context/AuthContext';
import { chatApi, type ChatMe, type ChatMessage } from './chatApi';
import { LEDGER_REQUESTS_CHANGED } from '../../control/adRequestsApi';
import { HR_CHANGED } from '../../control/hrApi';

export type ChatEvent =
  | { type: 'message' | 'update'; roomId: string; message: ChatMessage }
  | { type: 'read'; roomId: string; userKey: string; lastReadId: string }
  | { type: 'room'; roomId: string }
  | { type: 'poll' }
  | { type: 'reconnected' };

type ChatCtx = {
  me: ChatMe | null;
  total: number;
  connected: boolean;
  subscribe: (fn: (ev: ChatEvent) => void) => () => void;
  setFocus: (roomId: string | null) => void;
  refreshTotal: () => void;
  refreshMe: () => void;
};

const Ctx = createContext<ChatCtx>({ me: null, total: 0, connected: false, subscribe: () => () => {}, setFocus: () => {}, refreshTotal: () => {}, refreshMe: () => {} });
export const useChat = () => useContext(Ctx);

export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const eligible = Boolean(user && !user.isAdvertiserAccount);
  const [me, setMe] = useState<ChatMe | null>(null);
  const [total, setTotal] = useState(0);
  const [connected, setConnected] = useState(false);
  const subs = useRef(new Set<(ev: ChatEvent) => void>());
  const connId = useRef('');
  const focus = useRef<string | null>(null);
  const totalTimer = useRef<number | null>(null);

  const emit = useCallback((ev: ChatEvent) => { for (const fn of [...subs.current]) { try { fn(ev); } catch { /* 화면 하나의 오류가 다른 화면을 막지 않게 */ } } }, []);
  const subscribe = useCallback((fn: (ev: ChatEvent) => void) => { subs.current.add(fn); return () => { subs.current.delete(fn); }; }, []);
  const refreshTotal = useCallback(() => {
    if (totalTimer.current) window.clearTimeout(totalTimer.current);
    totalTimer.current = window.setTimeout(() => { chatApi.unread().then(r => setTotal(r.total)).catch(() => {}); }, 400);
  }, []);
  const sendPresence = useCallback(() => {
    if (!connId.current) return;
    chatApi.presence(connId.current, focus.current, document.visibilityState === 'visible').catch(() => {});
  }, []);
  const setFocus = useCallback((roomId: string | null) => { focus.current = roomId; sendPresence(); }, [sendPresence]);
  const refreshMe = useCallback(() => { chatApi.me().then(setMe).catch(() => setMe({ enabled: false })); }, []);

  useEffect(() => { if (eligible) refreshMe(); else setMe(null); }, [eligible, user?.id, refreshMe]);

  const allowed = Boolean(me?.enabled && me.allowed);
  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    let ctrl: AbortController | null = null;
    let retry = 0;
    let retryTimer: number | null = null;
    let pollTimer: number | null = null;
    let first = true;

    const startPolling = () => {
      if (pollTimer) return;
      pollTimer = window.setInterval(() => { emit({ type: 'poll' }); refreshTotal(); }, 20_000);
    };
    const stopPolling = () => { if (pollTimer) { window.clearInterval(pollTimer); pollTimer = null; } };

    const handle = (event: string, data: Record<string, unknown>) => {
      if (event === 'hello') {
        connId.current = String(data.connId || '');
        setTotal(Number(data.total || 0));
        setConnected(true); retry = 0; stopPolling(); sendPresence();
        if (!first) emit({ type: 'reconnected' });
        first = false;
      } else if (event === 'message' || event === 'update') {
        const message = data.message as ChatMessage;
        emit({ type: event, roomId: String(data.roomId), message });
        refreshTotal();
        // 업무 알림(새 업무요청·지출요청 등)이 오면 메뉴의 '처리할 일' 숫자도 바로 다시 읽어요.
        if (event === 'message' && message?.kind === 'alert') {
          window.dispatchEvent(new Event(LEDGER_REQUESTS_CHANGED));
          window.dispatchEvent(new Event(HR_CHANGED));
        }
      } else if (event === 'read') {
        emit({ type: 'read', roomId: String(data.roomId), userKey: String(data.userKey), lastReadId: String(data.lastReadId) });
        refreshTotal();
      } else if (event === 'room') {
        emit({ type: 'room', roomId: String(data.roomId) });
        refreshTotal();
      }
    };

    const connect = async () => {
      if (!alive) return;
      const token = localStorage.getItem('acc_token');
      if (!token) return;
      ctrl = new AbortController();
      let stopForGood = false;
      try {
        const res = await fetch(`${API_BASE}/chat/stream`, { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, signal: ctrl.signal, cache: 'no-store' });
        if (res.status === 401 || res.status === 403 || res.status === 404) { stopForGood = true; throw new Error(String(res.status)); }
        if (!res.ok || !res.body) throw new Error(String(res.status));
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
            let ev = ''; let data = '';
            for (const line of chunk.split('\n')) {
              if (line.startsWith('event: ')) ev = line.slice(7);
              else if (line.startsWith('data: ')) data += line.slice(6);
            }
            if (!ev) continue;
            if (ev === 'bye') { retry = 0; continue; }
            try { handle(ev, data ? JSON.parse(data) : {}); } catch { /* 깨진 이벤트는 건너뜀 */ }
          }
        }
      } catch {
        // 아래에서 다시 붙어요
      }
      connId.current = '';
      setConnected(false);
      if (!alive) return;
      startPolling();
      if (stopForGood) { refreshMe(); return; }
      const wait = retry === 0 ? 1000 : Math.min(30_000, 2000 * 2 ** (retry - 1));
      retry += 1;
      retryTimer = window.setTimeout(() => { void connect(); }, wait);
    };

    void connect();
    const onVis = () => {
      sendPresence();
      // 휴대폰에서 화면을 다시 켜면 끊겨 있을 수 있어요: 바로 다시 붙고 놓친 것을 받습니다.
      if (document.visibilityState === 'visible' && !connId.current && retryTimer) { window.clearTimeout(retryTimer); retryTimer = null; retry = 0; void connect(); }
      if (document.visibilityState === 'visible') emit({ type: 'poll' });
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      if (retryTimer) window.clearTimeout(retryTimer);
      stopPolling();
      ctrl?.abort();
      connId.current = '';
      setConnected(false);
    };
  }, [allowed, emit, refreshTotal, sendPresence, refreshMe]);

  const value = useMemo(() => ({ me, total: allowed ? total : 0, connected, subscribe, setFocus, refreshTotal, refreshMe }), [me, total, allowed, connected, subscribe, setFocus, refreshTotal, refreshMe]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
