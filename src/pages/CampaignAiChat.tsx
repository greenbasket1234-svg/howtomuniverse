import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, CalendarClock, ChevronDown, ChevronUp, Send, X } from 'lucide-react';
import { apiFetch } from '../hooks/useApi';
import { automationApi, nextRunAt, type AutomationRule } from '../automation/automationApi';
import type { Campaign } from '../types/operations';
import '../styles/campaigns.css';

/**
 * 캠페인 관리 하단 "AI 예약" 채팅창.
 * "캠페인명 금요일 6시 off 하고 일요일 오후 12시에 on 해줘"처럼 쓰면 서버(/api/campaigns/ai-schedule)가
 * Claude로 캠페인·시각을 해석해 돌려주고, 여기서 확인 카드를 보여줍니다. "예약하기"를 눌러야만
 * 기존 예약 작업(automation_rules)으로 저장되며, 실제 ON/OFF는 서버 스케줄러가 그 시각에 실행합니다.
 */
type AiAction = {
  campaignId: string; campaignName: string; channel: string; advertiserId: string; advertiserName: string;
  action: 'on' | 'off'; cadence: 'once' | 'weekly'; date: string; weekdays: number[]; time: string;
};
type ChatMsg = {
  id: number; role: 'user' | 'assistant'; text: string; error?: boolean;
  actions?: AiAction[]; problems?: string[]; state?: 'pending' | 'saving' | 'saved' | 'cancelled';
};
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const CHANNEL_KO: Record<string, string> = { meta: '메타', naver: '네이버', google: '구글' };
const AI_SOURCE = 'ai-chat';

function whenText(a: { cadence: string; date?: string; weekdays?: number[]; time: string }) {
  if (a.cadence === 'weekly') return `매주 ${(a.weekdays || []).map(w => WEEKDAY[w]).join('·')} ${a.time}`;
  const [y, m, d] = String(a.date || '').split('-').map(Number);
  if (!y || !m || !d) return `${a.date} ${a.time}`;
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}월 ${d}일(${WEEKDAY[wd]}) ${a.time}`;
}

export function CampaignAiChat({ getCampaigns, advertiserNameOf, rules, onChanged }: {
  /** 채팅이 찾을 캠페인 목록(꺼진 캠페인 포함). 지금 보고 있는 광고주로 좁혀서 넘겨 주세요. */
  getCampaigns: () => Promise<Campaign[]>;
  advertiserNameOf: (advertiserId: string) => string;
  rules: AutomationRule[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('howtom-ai-chat-open') !== '0'; } catch { return true; } });
  const setOpenSaved = (v: boolean) => { setOpen(v); try { localStorage.setItem('howtom-ai-chat-open', v ? '1' : '0'); } catch { /* 무시 */ } };
  const [tab, setTab] = useState<'chat' | 'list'>('chat');
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const idRef = useRef(1);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => { bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight }); }, [msgs, open, tab]);

  // AI 채팅으로 만든 예약 중 아직 실행 대기인 것(켜져 있는 규칙)만, 실행 시각 순으로 보여줍니다.
  const pending = useMemo(() => rules
    .filter(r => r.type === 'campaign' && r.enabled && r.config?.source === AI_SOURCE)
    .map(r => ({ rule: r, next: nextRunAt(r) }))
    .sort((a, b) => (a.next?.getTime() ?? Infinity) - (b.next?.getTime() ?? Infinity)), [rules]);

  const push = (m: Omit<ChatMsg, 'id'>) => setMsgs(prev => [...prev, { ...m, id: idRef.current++ }]);
  const patch = (id: number, p: Partial<ChatMsg>) => setMsgs(prev => prev.map(m => m.id === id ? { ...m, ...p } : m));

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    const history = msgs.filter(m => !m.error).slice(-6).map(m => ({ role: m.role, text: m.text }));
    setInput(''); push({ role: 'user', text }); setBusy(true);
    try {
      const campaigns = await getCampaigns();
      const r = await apiFetch<{ reply: string; actions: AiAction[]; problems: string[] }>('/campaigns/ai-schedule', {
        method: 'POST',
        body: JSON.stringify({
          message: text, history,
          campaigns: campaigns.map(c => ({ id: c.id, name: c.name, platform: c.platform, advertiserId: c.advertiserId, advertiserName: advertiserNameOf(c.advertiserId), status: c.status })),
        }),
      });
      push({ role: 'assistant', text: r.reply || (r.actions.length ? '아래 예약을 확인해 주세요.' : '요청을 이해하지 못했습니다. 캠페인명과 시각을 함께 적어 주세요.'), actions: r.actions, problems: r.problems, state: r.actions.length ? 'pending' : undefined });
    } catch (error) {
      push({ role: 'assistant', text: error instanceof Error ? error.message : String(error), error: true });
    } finally { setBusy(false); }
  };

  const confirm = async (m: ChatMsg) => {
    if (!m.actions?.length) return;
    patch(m.id, { state: 'saving' });
    const failed: string[] = [];
    for (const a of m.actions) {
      try {
        await automationApi.rules.create({
          type: 'campaign', advertiserId: a.advertiserId,
          name: `${a.campaignName} ${a.action === 'on' ? 'ON' : 'OFF'} (AI 채팅)`,
          config: { targetType: 'campaign', targetId: a.campaignId, targetName: a.campaignName, channel: a.channel, action: a.action, cadence: a.cadence, weekdays: a.weekdays, dayOfMonth: 1, date: a.date, time: a.time, source: AI_SOURCE, requestText: msgs.filter(x => x.role === 'user' && x.id < m.id).slice(-1)[0]?.text || '' },
        });
      } catch (error) { failed.push(`${a.campaignName}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    onChanged();
    if (failed.length === m.actions.length) { patch(m.id, { state: 'pending' }); push({ role: 'assistant', text: `예약 저장에 실패했습니다. ${failed.join(' / ')}`, error: true }); return; }
    patch(m.id, { state: 'saved' });
    push({ role: 'assistant', text: failed.length ? `일부만 예약했습니다. 실패: ${failed.join(' / ')}` : `예약했습니다. 정한 시각에 서버가 자동으로 켜고 끕니다. "예약 목록"에서 확인·취소할 수 있습니다.`, error: failed.length > 0 });
  };

  const cancelRule = async (r: AutomationRule) => {
    if (!window.confirm(`"${r.config?.targetName || r.name}" ${whenText(r.config as any)} ${r.config?.action === 'on' ? '켜기' : '끄기'} 예약을 취소할까요?`)) return;
    try { await automationApi.rules.remove(r.id); onChanged(); }
    catch (error) { alert(error instanceof Error ? error.message : '예약 취소에 실패했습니다.'); }
  };

  return <div className={`ai-chat${open ? ' is-open' : ''}`}>
    <button type="button" className="ai-chat-head" onClick={() => setOpenSaved(!open)} aria-expanded={open}>
      <Bot size={16} /><b>AI 예약</b>
      <span className="ai-chat-sub">말로 캠페인 ON/OFF 예약{pending.length ? ` · 대기 ${pending.length}건` : ''}</span>
      {open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
    </button>
    {open && <>
      <div className="ai-chat-tabs">
        <button type="button" className={tab === 'chat' ? 'is-active' : ''} onClick={() => setTab('chat')}>채팅</button>
        <button type="button" className={tab === 'list' ? 'is-active' : ''} onClick={() => setTab('list')}>예약 목록 {pending.length ? `(${pending.length})` : ''}</button>
      </div>
      <div className="ai-chat-body" ref={bodyRef}>
        {tab === 'chat' && <>
          {msgs.length === 0 && <div className="ai-chat-hint">
            예) <i>"TYF 신상 캠페인 금요일 6시 off 하고 일요일 오후 12시에 on 해줘"</i><br />
            예) <i>"브랜드검색 매주 토요일 0시 끄고 월요일 9시 켜줘"</i><br />
            시각은 한국 시간입니다. 실행 전에 꼭 확인 버튼을 눌러야 예약됩니다.
          </div>}
          {msgs.map(m => <div key={m.id} className={`ai-msg ai-msg-${m.role}${m.error ? ' is-error' : ''}`}>
            <div className="ai-bubble">{m.text}</div>
            {m.actions && m.actions.length > 0 && <div className={`ai-confirm is-${m.state}`}>
              {m.actions.map((a, i) => <div key={i} className="ai-confirm-row">
                <span className={`ai-pill ai-pill-${a.action}`}>{a.action === 'on' ? '켜기' : '끄기'}</span>
                <span className="ai-confirm-when">{whenText(a)}</span>
                <span className="ai-confirm-name" title={`${CHANNEL_KO[a.channel] || a.channel} · ${a.advertiserName}`}>{a.campaignName}<small> {CHANNEL_KO[a.channel] || a.channel}{a.advertiserName ? ` · ${a.advertiserName}` : ''}</small></span>
              </div>)}
              {m.problems && m.problems.length > 0 && <div className="ai-confirm-note">{m.problems.join(' ')}</div>}
              {(m.state === 'pending' || m.state === 'saving') && <div className="ai-confirm-actions">
                <button type="button" className="btn" disabled={m.state === 'saving'} onClick={() => patch(m.id, { state: 'cancelled' })}>취소</button>
                <button type="button" className="btn btn-primary" disabled={m.state === 'saving'} onClick={() => confirm(m)}><CalendarClock size={14} />{m.state === 'saving' ? '저장 중' : `예약하기 (${m.actions.length}건)`}</button>
              </div>}
              {m.state === 'saved' && <div className="ai-confirm-done">예약 완료</div>}
              {m.state === 'cancelled' && <div className="ai-confirm-done">취소함</div>}
            </div>}
          </div>)}
          {busy && <div className="ai-msg ai-msg-assistant"><div className="ai-bubble ai-typing">해석하는 중…</div></div>}
        </>}
        {tab === 'list' && (pending.length === 0
          ? <div className="ai-chat-hint">AI 채팅으로 만든 대기 중인 예약이 없습니다. 다른 예약은 표의 "자동 일정" 열이나 예약 작업 메뉴에서 볼 수 있습니다.</div>
          : pending.map(({ rule }) => <div key={rule.id} className="ai-confirm-row ai-list-row">
            <span className={`ai-pill ai-pill-${rule.config?.action}`}>{rule.config?.action === 'on' ? '켜기' : '끄기'}</span>
            <span className="ai-confirm-when">{whenText(rule.config as any)}</span>
            <span className="ai-confirm-name">{rule.config?.targetName || rule.name}<small> {CHANNEL_KO[rule.config?.channel] || rule.config?.channel}</small></span>
            <button type="button" className="icon-btn" title="예약 취소" onClick={() => cancelRule(rule)}><X size={14} /></button>
          </div>))}
      </div>
      {tab === 'chat' && <form className="ai-chat-input" onSubmit={e => { e.preventDefault(); send(); }}>
        <input value={input} onChange={e => setInput(e.target.value)} placeholder="예: 캠페인명 금요일 6시 off, 일요일 12시 on" maxLength={500} disabled={busy} />
        <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()} title="보내기"><Send size={14} /></button>
      </form>}
    </>}
  </div>;
}
