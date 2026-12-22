import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, CalendarClock, ChevronDown, ChevronUp, PowerOff, Send, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../hooks/useApi';
import { automationApi, nextRunAt, type AutomationRule } from '../automation/automationApi';
import '../styles/campaigns.css';

/**
 * 캠페인 관리 하단 "AI 예약" 채팅창.
 * "캠페인명 금요일 6시 off 하고 일요일 오후 12시에 on 해줘"처럼 쓰면 서버(/api/campaigns/ai-schedule)가
 * Claude로 캠페인·시각을 해석해 돌려주고, 여기서 확인 카드를 보여줍니다. "예약하기"를 눌러야만
 * 기존 예약 작업(automation_rules)으로 저장되며, 실제 ON/OFF는 서버 스케줄러가 그 시각에 실행합니다.
 */
export type AiUnit = 'campaign' | 'adset' | 'creative';
/** 채팅이 찾을 대상 하나(캠페인, 세트=메타 광고세트·네이버/구글 광고그룹, 소재). */
export type AiChatTarget = {
  id: string; name: string; platform: string; advertiserId: string; status: string; targetType: AiUnit; parentName?: string;
  /** 선택 기간 성과(AI 추천과 "CTR 2% 이하" 같은 성과 조건에 씀). 없으면 그 대상은 빠집니다. */
  metrics?: { spend: number; clicks: number; impressions: number; dbCount: number; purchases: number; revenue: number };
  kpiMode?: 'revenue' | 'db';
};
/** AI 추천(OFF 후보) 한 줄 */
type AiRec = {
  targetType: AiUnit; parentName?: string; campaignId: string; campaignName: string; channel: string; advertiserId: string; advertiserName: string;
  kpiMode: 'revenue' | 'db'; spend: number; cpc: number | null; ctr: number | null; roas: number | null; cpa: number | null; conv: number;
  reason: string; severity: 'high' | 'medium';
};
type RecState = { state: 'open' | 'busy' | 'off' | 'kept' | 'error'; error?: string };
type AiAction = {
  targetType: AiUnit; parentName?: string;
  campaignId: string; campaignName: string; channel: string; advertiserId: string; advertiserName: string;
  action: 'on' | 'off'; cadence: 'now' | 'once' | 'weekly'; date: string; weekdays: number[]; time: string;
  /** 성과 조건으로 골랐을 때의 근거 숫자(예: CTR 1.20% · 노출 500회) */
  reason?: string;
};
type ChatMsg = {
  id: number; role: 'user' | 'assistant'; text: string; error?: boolean;
  actions?: AiAction[]; problems?: string[]; state?: 'pending' | 'saving' | 'saved' | 'cancelled';
  recs?: AiRec[]; recStates?: RecState[];
};
const won = (n: number | null | undefined) => n === null || n === undefined ? '-' : `₩${Math.round(n).toLocaleString()}`;
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const CHANNEL_KO: Record<string, string> = { meta: '메타', naver: '네이버', google: '구글' };
const AI_SOURCE = 'ai-chat';
const unitLabel = (targetType: string | undefined, channel: string | undefined) => targetType === 'creative' ? '소재' : targetType === 'adset' ? (channel === 'meta' ? '광고세트' : '광고그룹') : '캠페인';
/** 카드 버튼 이름: 지금 실행만 있으면 끄기/켜기, 예약만 있으면 예약하기 */
function confirmLabel(actions: AiAction[]) {
  const now = actions.filter(a => a.cadence === 'now');
  if (!now.length) return `예약하기 (${actions.length}건)`;
  if (now.length < actions.length) return `지금 ${now.length}건 실행 + ${actions.length - now.length}건 예약`;
  const kinds = new Set(now.map(a => a.action));
  return `지금 ${kinds.size > 1 ? '켜고 끄기' : kinds.has('on') ? '켜기' : '끄기'} (${now.length}건)`;
}

function whenText(a: { cadence: string; date?: string; weekdays?: number[]; time: string }) {
  if (a.cadence === 'now') return '지금';
  if (a.cadence === 'weekly') return `매주 ${(a.weekdays || []).map(w => WEEKDAY[w]).join('·')} ${a.time}`;
  const [y, m, d] = String(a.date || '').split('-').map(Number);
  if (!y || !m || !d) return `${a.date} ${a.time}`;
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}월 ${d}일(${WEEKDAY[wd]}) ${a.time}`;
}

export function CampaignAiChat({ getCampaigns, advertiserNameOf, rules, onChanged, scope = 'campaign', scopeName, period, onToggled }: {
  /** AI 추천이 볼 성과 기간(상단 기간 선택기와 같은 값) */
  period?: { from: string; to: string };
  /** 추천에서 "OFF 해줘"로 실제로 끈 뒤 화면 목록을 다시 불러올 때 부릅니다. */
  onToggled?: () => void;
  /** 채팅이 찾을 대상 목록(꺼진 것 포함). 캠페인 화면은 캠페인, 세트 화면은 그 캠페인 + 세트를 넘깁니다. */
  getCampaigns: () => Promise<AiChatTarget[]>;
  /** 지금 화면의 단위. 단위를 말하지 않은 요청은 이 단위로 해석하고, 안내 문구도 맞춥니다. */
  scope?: AiUnit;
  scopeName?: string;
  advertiserNameOf: (advertiserId: string) => string;
  rules: AutomationRule[];
  onChanged: () => void;
}) {
  // 기본은 닫혀 있고(아래 막대만 보임), 막대를 누르면 열립니다.
  const [open, setOpen] = useState(false);
  const setOpenSaved = (v: boolean) => setOpen(v);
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
    const history = msgs.filter(m => !m.error).slice(-6).map(m => ({ role: m.role, text: m.recs?.length ? `${m.text}\n추천한 OFF 후보: ${m.recs.map(r => `${r.campaignName}(${unitLabel(r.targetType, r.channel)})`).join(', ')}` : m.actions?.length ? `${m.text}\n제안한 대상(${m.state === 'saved' ? '실행함' : m.state === 'cancelled' ? '취소함' : '확인 전'}): ${m.actions.map(a => `${a.campaignName}(${unitLabel(a.targetType, a.channel)}) ${whenText(a)} ${a.action === 'on' ? '켜기' : '끄기'}`).join(', ')}`.slice(0, 1000) : m.text }));
    setInput(''); push({ role: 'user', text }); setBusy(true);
    try {
      const campaigns = await getCampaigns();
      const r = await apiFetch<{ reply: string; actions: AiAction[]; problems: string[] }>('/campaigns/ai-schedule', {
        method: 'POST',
        body: JSON.stringify({
          message: text, history, scope, from: period?.from || '', to: period?.to || '',
          campaigns: campaigns.map(c => ({ id: c.id, name: c.name, platform: c.platform, targetType: c.targetType, parentName: c.parentName || '', advertiserId: c.advertiserId, advertiserName: advertiserNameOf(c.advertiserId), status: c.status, metrics: c.metrics })),
        }),
      });
      push({ role: 'assistant', text: r.reply || (r.actions.length ? '아래 예약을 확인해 주세요.' : '요청을 이해하지 못했습니다. 캠페인명과 시각을 함께 적어 주세요.'), actions: r.actions, problems: r.problems, state: r.actions.length ? 'pending' : undefined });
    } catch (error) {
      push({ role: 'assistant', text: error instanceof Error ? error.message : String(error), error: true });
    } finally { setBusy(false); }
  };

  // ── AI 추천: 선택 기간 성과를 보고 OFF 후보를 받아 옵니다(추천만, 실제 변경은 항목별 버튼으로) ──
  const recommend = async () => {
    if (busy) return;
    push({ role: 'user', text: '지금 성과 기준으로 꺼 두면 좋을 것 추천해 줘' }); setBusy(true);
    try {
      const targets = await getCampaigns();
      const r = await apiFetch<{ summary: string; items: AiRec[] }>('/campaigns/ai-recommend', {
        method: 'POST',
        body: JSON.stringify({
          from: period?.from || '', to: period?.to || '',
          campaigns: targets.filter(t => t.metrics).map(t => ({ id: t.id, name: t.name, platform: t.platform, targetType: t.targetType, parentName: t.parentName || '', advertiserId: t.advertiserId, advertiserName: advertiserNameOf(t.advertiserId), status: t.status, kpiMode: t.kpiMode || 'revenue', metrics: t.metrics })),
        }),
      });
      push({ role: 'assistant', text: r.summary || (r.items.length ? '아래 대상은 꺼 두는 걸 추천해요.' : '지금은 꺼 둘 만한 대상이 없어요.'), recs: r.items, recStates: r.items.map(() => ({ state: 'open' as const })) });
    } catch (error) {
      push({ role: 'assistant', text: error instanceof Error ? error.message : String(error), error: true });
    } finally { setBusy(false); }
  };
  const setRecState = (msgId: number, idx: number, st: RecState) => setMsgs(prev => prev.map(m => m.id === msgId ? { ...m, recStates: (m.recStates || []).map((x, i) => i === idx ? st : x) } : m));
  const turnOffNow = async (m: ChatMsg, idx: number) => {
    const r = m.recs?.[idx]; if (!r) return;
    if (!window.confirm(`${unitLabel(r.targetType, r.channel)} "${r.campaignName}"을(를) 지금 실제로 끌까요? 광고 계정에 바로 반영됩니다.`)) return;
    setRecState(m.id, idx, { state: 'busy' });
    try {
      await apiFetch('/campaigns', { method: 'PUT', body: JSON.stringify({ id: r.campaignId, targetType: r.targetType, name: r.campaignName, channel: r.channel, advertiserId: r.advertiserId, status: 'off' }) });
      setRecState(m.id, idx, { state: 'off' });
      onToggled?.();
    } catch (error) {
      setRecState(m.id, idx, { state: 'error', error: error instanceof Error ? error.message : String(error) });
    }
  };

  const confirm = async (m: ChatMsg) => {
    if (!m.actions?.length) return;
    patch(m.id, { state: 'saving' });
    const failed: string[] = []; let toggled = 0; let booked = 0;
    for (const a of m.actions) {
      try {
        if (a.cadence === 'now') {
          await apiFetch('/campaigns', { method: 'PUT', body: JSON.stringify({ id: a.campaignId, name: a.campaignName, targetType: a.targetType, channel: a.channel, advertiserId: a.advertiserId, status: a.action }) });
          toggled++;
          continue;
        }
        await automationApi.rules.create({
          type: 'campaign', advertiserId: a.advertiserId,
          name: `${a.campaignName} ${a.action === 'on' ? 'ON' : 'OFF'} (AI 채팅)`,
          config: { targetType: a.targetType, parentName: a.parentName || '', targetId: a.campaignId, targetName: a.campaignName, channel: a.channel, action: a.action, cadence: a.cadence, weekdays: a.weekdays, dayOfMonth: 1, date: a.date, time: a.time, source: AI_SOURCE, requestText: msgs.filter(x => x.role === 'user' && x.id < m.id).slice(-1)[0]?.text || '' },
        });
        booked++;
      } catch (error) { failed.push(`${a.campaignName}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    if (booked) onChanged();
    if (toggled) onToggled?.();
    if (failed.length === m.actions.length) { patch(m.id, { state: 'pending' }); push({ role: 'assistant', text: `처리하지 못했습니다. ${failed.join(' / ')}`, error: true }); return; }
    patch(m.id, { state: 'saved' });
    const done = [
      toggled ? `${toggled}건을 광고 계정에 바로 반영했습니다.` : '',
      booked ? `${booked}건을 예약했습니다. 정한 시각에 서버가 자동으로 켜고 끕니다. "예약 목록"에서 확인·취소할 수 있습니다.` : '',
      failed.length ? `실패 ${failed.length}건: ${failed.join(' / ')}` : '',
    ].filter(Boolean).join('\n');
    push({ role: 'assistant', text: done, error: failed.length > 0 });
  };

  const cancelRule = async (r: AutomationRule) => {
    if (!window.confirm(`"${r.config?.targetName || r.name}" ${whenText(r.config as any)} ${r.config?.action === 'on' ? '켜기' : '끄기'} 예약을 취소할까요?`)) return;
    try { await automationApi.rules.remove(r.id); onChanged(); }
    catch (error) { alert(error instanceof Error ? error.message : '예약 취소에 실패했습니다.'); }
  };

  return <div className={`ai-chat${open ? ' is-open' : ''}`}>
    <button type="button" className="ai-chat-head" onClick={() => setOpenSaved(!open)} aria-expanded={open}>
      <Bot size={16} /><b>AI 예약</b>
      <span className="ai-chat-sub">{scope === 'creative' ? '말로 소재·세트 ON/OFF' : scope === 'adset' ? '말로 세트·캠페인 ON/OFF' : '말로 캠페인 ON/OFF'}{pending.length ? ` · 대기 ${pending.length}건` : ''}</span>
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
            {scope === 'creative' ? <>
              {scopeName && <><b>{scopeName}</b> 캠페인의 이 세트 소재를 켜고 끌 수 있어요.<br /></>}
              예) <i>"CTR 2% 이하인 소재 off"</i><br />
              예) <i>"CPC 높은 소재 3개 오늘 밤 11시에 꺼줘"</i><br />
            </> : scope === 'adset' ? <>
              {scopeName && <><b>{scopeName}</b> 캠페인과 그 아래 세트를 예약할 수 있어요.<br /></>}
              예) <i>"리타겟 세트 금요일 6시 off 하고 일요일 오후 12시에 on 해줘"</i><br />
              예) <i>"세트 전부 매주 토요일 0시 끄고 월요일 9시 켜줘"</i><br />
              예) <i>"CTR 1% 미만인 세트 off"</i><br />
            </> : <>
              예) <i>"TYF 신상 캠페인 금요일 6시 off 하고 일요일 오후 12시에 on 해줘"</i><br />
              예) <i>"브랜드검색 매주 토요일 0시 끄고 월요일 9시 켜줘"</i><br />
              예) <i>"ROAS 100% 미만인 캠페인 off"</i><br />
            </>}
            시각은 한국 시간이고, 시각을 안 쓰면 "지금"으로 봐요. 성과 조건은 위에서 고른 기간의 숫자로 계산해요. 확인 버튼을 눌러야만 실행되거나 예약돼요.<br />
            아래 "성과로 OFF 추천 받기"를 누르면 선택 기간 성과를 보고 꺼 둘 만한 대상을 골라 드려요.
          </div>}
          {msgs.map(m => <div key={m.id} className={`ai-msg ai-msg-${m.role}${m.error ? ' is-error' : ''}`}>
            <div className="ai-bubble">{m.text}</div>
            {m.actions && m.actions.length > 0 && <div className={`ai-confirm is-${m.state}`}>
              {m.actions.map((a, i) => <div key={i} className="ai-confirm-item"><div className="ai-confirm-row">
                <span className={`ai-pill ai-pill-${a.action}`}>{a.action === 'on' ? '켜기' : '끄기'}</span>
                <span className="ai-confirm-when">{whenText(a)}</span>
                <span className="ai-confirm-name" title={`${unitLabel(a.targetType, a.channel)} · ${CHANNEL_KO[a.channel] || a.channel} · ${a.advertiserName}${a.parentName ? ` · ${a.parentName}` : ''}`}><em className="ai-unit">{unitLabel(a.targetType, a.channel)}</em>{a.campaignName}<small> {CHANNEL_KO[a.channel] || a.channel}{a.advertiserName ? ` · ${a.advertiserName}` : ''}</small></span>
              </div>{a.reason && <div className="ai-confirm-reason">{a.reason}</div>}</div>)}
              {m.problems && m.problems.length > 0 && <div className="ai-confirm-note">{m.problems.join(' ')}</div>}
              {m.state === 'pending' && m.actions.some(a => a.cadence === 'now') && <div className="ai-confirm-note">"지금" 항목은 버튼을 누르면 실제 광고 계정에 바로 반영됩니다.</div>}
              {(m.state === 'pending' || m.state === 'saving') && <div className="ai-confirm-actions">
                <button type="button" className="btn" disabled={m.state === 'saving'} onClick={() => patch(m.id, { state: 'cancelled' })}>취소</button>
                <button type="button" className="btn btn-primary" disabled={m.state === 'saving'} onClick={() => confirm(m)}>{m.actions.every(a => a.cadence === 'now') ? <PowerOff size={14} /> : <CalendarClock size={14} />}{m.state === 'saving' ? '처리 중' : confirmLabel(m.actions)}</button>
              </div>}
              {m.state === 'saved' && <div className="ai-confirm-done">{m.actions.every(a => a.cadence === 'now') ? '실행함' : '예약 완료'}</div>}
              {m.state === 'cancelled' && <div className="ai-confirm-done">취소함</div>}
            </div>}
            {!m.actions?.length && m.problems && m.problems.length > 0 && !m.problems.every(p => m.text.includes(p)) && <div className="ai-confirm-note">{m.problems.join(' ')}</div>}
            {m.recs && m.recs.length > 0 && <div className="ai-recs">
              {m.recs.map((r, i) => { const st = m.recStates?.[i] || { state: 'open' }; return <div key={i} className={`ai-rec is-${st.state} sev-${r.severity}`}>
                <div className="ai-rec-head">
                  <span className={`ai-pill ai-pill-${r.severity === 'high' ? 'off' : 'warn'}`}>{r.severity === 'high' ? 'OFF 추천' : '검토'}</span>
                  <span className="ai-confirm-name" title={`${CHANNEL_KO[r.channel] || r.channel} · ${r.advertiserName}${r.parentName ? ` · ${r.parentName}` : ''}`}><em className="ai-unit">{unitLabel(r.targetType, r.channel)}</em>{r.campaignName}<small> {CHANNEL_KO[r.channel] || r.channel}</small></span>
                </div>
                <div className="ai-rec-reason">{r.reason}</div>
                <div className="ai-rec-metrics">
                  <span>소진 <b>{won(r.spend)}</b></span><span>CPC <b>{won(r.cpc)}</b></span>
                  {r.kpiMode === 'db' ? <span>DB당 <b>{won(r.cpa)}</b></span> : <span>ROAS <b>{r.roas === null ? '-' : `${r.roas.toFixed(0)}%`}</b></span>}
                  <span>전환 <b>{r.conv}</b></span>
                </div>
                {(st.state === 'open' || st.state === 'busy' || st.state === 'error') && <div className="ai-confirm-actions">
                  <button type="button" className="btn" disabled={st.state === 'busy'} onClick={() => setRecState(m.id, i, { state: 'kept' })}>그대로 두자</button>
                  <button type="button" className="btn btn-danger-soft" disabled={st.state === 'busy'} onClick={() => turnOffNow(m, i)}><PowerOff size={13} />{st.state === 'busy' ? '끄는 중' : 'OFF 해줘'}</button>
                </div>}
                {st.state === 'error' && <div className="ai-confirm-note">끄지 못했습니다: {st.error}</div>}
                {st.state === 'off' && <div className="ai-confirm-done">껐습니다</div>}
                {st.state === 'kept' && <div className="ai-confirm-done">그대로 둠</div>}
              </div>; })}
              <div className="ai-rec-tip">바로 끄지 않고 예약하려면 아래에 "추천한 것 금요일 6시에 꺼줘"처럼 쓰세요.</div>
            </div>}
          </div>)}
          {busy && <div className="ai-msg ai-msg-assistant"><div className="ai-bubble ai-typing">해석하는 중…</div></div>}
        </>}
        {tab === 'list' && (pending.length === 0
          ? <div className="ai-chat-hint">AI 채팅으로 만든 대기 중인 예약이 없습니다. 다른 예약은 표의 "자동 일정" 열이나 예약 작업 메뉴에서 볼 수 있습니다.</div>
          : pending.map(({ rule }) => <div key={rule.id} className="ai-confirm-row ai-list-row">
            <span className={`ai-pill ai-pill-${rule.config?.action}`}>{rule.config?.action === 'on' ? '켜기' : '끄기'}</span>
            <span className="ai-confirm-when">{whenText(rule.config as any)}</span>
            <span className="ai-confirm-name" title={rule.config?.parentName ? `소속 캠페인: ${rule.config.parentName}` : undefined}><em className="ai-unit">{unitLabel(rule.config?.targetType, rule.config?.channel)}</em>{rule.config?.targetName || rule.name}<small> {CHANNEL_KO[rule.config?.channel] || rule.config?.channel}</small></span>
            <button type="button" className="icon-btn" title="예약 취소" onClick={() => cancelRule(rule)}><X size={14} /></button>
          </div>))}
      </div>
      {tab === 'chat' && <div className="ai-rec-bar"><button type="button" className="ai-rec-btn" disabled={busy} onClick={recommend}><Sparkles size={14} />성과로 OFF 추천 받기{period?.from ? <small> {period.from.slice(5)}~{period.to.slice(5)}</small> : null}</button></div>}
      {tab === 'chat' && <form className="ai-chat-input" onSubmit={e => { e.preventDefault(); send(); }}>
        <input value={input} onChange={e => setInput(e.target.value)} placeholder={scope === 'creative' ? '예: CTR 2% 이하인 소재 off' : scope === 'adset' ? '예: 세트명 금요일 6시 off, 일요일 12시 on' : '예: 캠페인명 금요일 6시 off, 일요일 12시 on'} maxLength={500} disabled={busy} />
        <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()} title="보내기"><Send size={14} /></button>
      </form>}
    </>}
  </div>;
}
