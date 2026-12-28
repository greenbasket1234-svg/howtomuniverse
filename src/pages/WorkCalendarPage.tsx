/**
 * 회사 업무 > 일정·할 일 (/work/calendar). 직원 모두가 쓰는 캘린더와 내 할 일 목록.
 * 설계: "통합 대시보드 캘린더 + 채팅에서 담당자 지정 할 일"(2026-12-28 승인). 서버: lib/hub/taskRoutes.mjs
 *  - 월·주 보기, '내 것'(내가 맡은 할 일·내 연차·나와 관련된 일정) / '팀 전체'(볼 수 있는 모든 것)
 *  - 칸: 할 일 마감일(진행·오늘·지남·완료 색), 승인된 연차·반차, 회사 일정
 *  - 옆 칸: 내 할 일(지남·오늘·이번 주·나중·마감 없음·끝낸 일), 내가 맡긴 일
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Loader2, Plus } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useChat } from '../features/chat/ChatProvider';
import {
  addDays, calendarApi, dayLabel, dueLabel, kstToday, weekStart, WEEKDAYS,
  type CalEvent, type CalItems, type CalMe, type CalTask, type TaskBuckets,
} from '../features/calendar/calendarApi';
import { ItemChip, itemsByDay, type DayItem } from '../features/calendar/CalendarParts';
import { EventModal, TaskCreateModal, TaskDetailModal } from '../features/calendar/TaskModals';
import '../features/chat/chat.css';
import '../features/calendar/calendar.css';

const errorText = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);
const MONTH_CELL_MAX = 3;

function monthDays(anchor: string) {
  const first = `${anchor.slice(0, 7)}-01`;
  const start = weekStart(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
const weekDays = (anchor: string) => Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i));
function monthTitle(anchor: string) { const [y, m] = anchor.split('-'); return `${y}년 ${Number(m)}월`; }
function shiftMonth(anchor: string, n: number) {
  const [y, m] = anchor.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

function TaskRow({ task, me, onOpen, onToggle }: { task: CalTask; me: string; onOpen: (t: CalTask) => void; onToggle: (t: CalTask) => void }) {
  return (
    <li className={`hcal-task-row ${task.state}`}>
      <button type="button" className={`hcal-check${task.status === 'done' ? ' is-on' : ''}`} disabled={!task.can.complete} onClick={() => onToggle(task)} aria-label={task.status === 'done' ? `${task.title} 다시 열기` : `${task.title} 완료`}>
        {task.status === 'done' && <Check size={12} />}
      </button>
      <button type="button" className="hcal-task-main" onClick={() => onOpen(task)}>
        <span className="hcal-task-title">{task.title}</span>
        <span className="hchat-muted">{dueLabel(task.dueOn, task.dueTime)}{task.assigneeKey !== me ? ` · 담당 ${task.assigneeName}` : task.createdBy !== me ? ` · ${task.createdByName}님이 맡김` : ''}{task.roomName ? ` · ${task.roomName}` : ''}</span>
      </button>
    </li>
  );
}

const BUCKETS: Array<[keyof TaskBuckets, string]> = [['overdue', '마감 지남'], ['today', '오늘'], ['week', '이번 주'], ['later', '나중'], ['nodue', '마감 없음']];

export function WorkCalendarPage() {
  const { subscribe } = useChat();
  const [params, setParams] = useSearchParams();
  const [me, setMe] = useState<CalMe | null>(null);
  const [view, setView] = useState<'month' | 'week'>(() => (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 720px)').matches ? 'week' : 'month'));
  const [scope, setScope] = useState<'mine' | 'team'>('team');
  const [anchor, setAnchor] = useState(kstToday());
  const [data, setData] = useState<CalItems | null>(null);
  const [mine, setMine] = useState<{ buckets: TaskBuckets; delegated: CalTask[] } | null>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState<'' | 'task' | 'event'>('');
  const [eventOpen, setEventOpen] = useState<CalEvent | null>(null);
  const [showDone, setShowDone] = useState(false);
  const openTaskId = params.get('task') || '';
  const today = me?.today || kstToday();

  const days = useMemo(() => (view === 'month' ? monthDays(anchor) : weekDays(anchor)), [view, anchor]);
  const from = days[0]; const to = days[days.length - 1];

  useEffect(() => { calendarApi.me().then(setMe).catch(e => setError(errorText(e, '일정·할 일을 열지 못했어요.'))); }, []);
  const loadItems = useCallback(async () => {
    try { setData(await calendarApi.items(from, to, scope)); } catch (e) { setError(errorText(e, '캘린더를 불러오지 못했어요.')); }
  }, [from, to, scope]);
  const loadMine = useCallback(async () => {
    try { const r = await calendarApi.myTasks(); setMine({ buckets: r.buckets, delegated: r.delegated }); } catch (e) { setError(errorText(e, '내 할 일을 불러오지 못했어요.')); }
  }, []);
  const allowed = Boolean(me?.allowed);
  useEffect(() => { if (allowed) void loadItems(); }, [allowed, loadItems]);
  useEffect(() => { if (allowed) void loadMine(); }, [allowed, loadMine]);
  const reload = useCallback(() => { void loadItems(); void loadMine(); }, [loadItems, loadMine]);
  // 창으로 돌아오거나, 채팅에서 할 일 카드가 오가면 다시 불러요.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible' && allowed) reload(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [allowed, reload]);
  useEffect(() => subscribe(ev => {
    if ((ev.type === 'message' || ev.type === 'update') && ev.message?.kind === 'task' && allowed) reload();
  }), [subscribe, allowed, reload]);

  const byDay = useMemo(() => itemsByDay(data, days), [data, days]);
  const openTask = (t: CalTask) => setParams(prev => { const n = new URLSearchParams(prev); n.set('task', t.id); return n; });
  const closeTask = () => setParams(prev => { const n = new URLSearchParams(prev); n.delete('task'); return n; });
  const openItem = (item: DayItem) => { if (item.type === 'task') openTask(item.task); else if (item.type === 'event') setEventOpen(item.event); };
  const toggle = async (t: CalTask) => {
    try { await calendarApi.updateTask(t.id, { done: t.status !== 'done' }); reload(); } catch (e) { setError(errorText(e, '바꾸지 못했어요.')); }
  };
  const move = (n: number) => setAnchor(a => (view === 'month' ? shiftMonth(a, n) : addDays(a, 7 * n)));
  const title = view === 'month' ? monthTitle(anchor) : `${dayLabel(days[0], { weekday: false })} ~ ${dayLabel(days[6], { weekday: false })}`;
  const meKey = me?.userKey || '';
  const people = me?.people || [];
  const selectedItems = selected ? byDay.get(selected) || [] : [];

  if (me && !me.allowed) return <div className="ctrl-page"><PageHeader title="일정·할 일" description="" /><div className="hchat-empty"><CalendarDays size={28} /><p>일정·할 일은 회사 직원만 쓸 수 있어요.</p></div></div>;

  return (
    <div className="ctrl-page hcal-page">
      <PageHeader title="일정·할 일" description="할 일 마감일, 승인된 연차·반차, 회사 일정을 한 캘린더에서 봐요. 사내 채팅방에서도 담당자를 정해 할 일을 올릴 수 있어요." />
      {error && <p className="hchat-error">{error}</p>}
      <div className="hcal-layout">
        <section className="hcal-main" aria-label="캘린더">
          <div className="hcal-toolbar">
            <div className="hchat-row">
              <button type="button" className="hchat-icon-btn" onClick={() => move(-1)} aria-label={view === 'month' ? '지난달' : '지난주'}><ChevronLeft size={18} /></button>
              <strong className="hcal-title">{title}</strong>
              <button type="button" className="hchat-icon-btn" onClick={() => move(1)} aria-label={view === 'month' ? '다음 달' : '다음 주'}><ChevronRight size={18} /></button>
              <button type="button" className="hchat-btn small" onClick={() => { setAnchor(today); setSelected(today); }}>오늘</button>
            </div>
            <div className="hchat-row">
              <div className="hcal-seg" role="group" aria-label="보기">
                <button type="button" className={view === 'month' ? 'is-on' : ''} onClick={() => setView('month')}>월</button>
                <button type="button" className={view === 'week' ? 'is-on' : ''} onClick={() => setView('week')}>주</button>
              </div>
              <div className="hcal-seg" role="group" aria-label="누구 것">
                <button type="button" className={scope === 'mine' ? 'is-on' : ''} onClick={() => setScope('mine')}>내 것</button>
                <button type="button" className={scope === 'team' ? 'is-on' : ''} onClick={() => setScope('team')}>팀 전체</button>
              </div>
              <button type="button" className="hchat-btn small" onClick={() => setCreating('event')} disabled={!allowed}><CalendarDays size={14} /> 일정</button>
              <button type="button" className="hchat-btn small primary" onClick={() => setCreating('task')} disabled={!allowed}><Plus size={14} /> 할 일</button>
            </div>
          </div>
          {!data && !error && <p className="hchat-center hchat-muted"><Loader2 size={16} className="hchat-spin" /> 불러오는 중…</p>}
          <div className={`hcal-grid ${view}`}>
            {WEEKDAYS.map((w, i) => <div key={w} className={`hcal-wd${i >= 5 ? ' weekend' : ''}`}>{w}</div>)}
            {days.map(d => {
              const list = byDay.get(d) || [];
              const shown = view === 'month' ? list.slice(0, MONTH_CELL_MAX) : list;
              const out = d.slice(0, 7) !== anchor.slice(0, 7) && view === 'month';
              const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
              return (
                <div key={d} className={`hcal-cell${out ? ' out' : ''}${d === today ? ' today' : ''}${d === selected ? ' is-sel' : ''}${wd === 0 || wd === 6 ? ' weekend' : ''}`}
                  onClick={() => setSelected(s => (s === d ? '' : d))}>
                  <div className="hcal-cell-head"><span className="hcal-day">{view === 'week' ? dayLabel(d) : Number(d.slice(8))}</span></div>
                  <div className="hcal-cell-items" onClick={e => e.stopPropagation()}>
                    {shown.map(it => <ItemChip key={it.key} item={it} onOpen={openItem} showAssignee={scope === 'team'} />)}
                    {list.length > shown.length && <button type="button" className="hcal-more" onClick={() => setSelected(d)}>+{list.length - shown.length}개</button>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="hcal-legend" aria-label="색 설명">
            <span className="hcal-chip task upcoming">진행 중</span><span className="hcal-chip task today">오늘 마감</span><span className="hcal-chip task overdue">마감 지남</span><span className="hcal-chip task done">완료</span>
            <span className="hcal-chip event">회사 일정</span><span className="hcal-chip leave">연차·반차</span>
          </div>
        </section>

        <aside className="hcal-side" aria-label="내 할 일">
          {selected && (
            <div className="hcal-box">
              <div className="hcal-box-head"><strong>{dayLabel(selected)}</strong><button type="button" className="hchat-link" onClick={() => setSelected('')}>닫기</button></div>
              {selectedItems.length === 0 ? <p className="hchat-muted">이날은 아무것도 없어요.</p> : (
                <div className="hcal-day-list">{selectedItems.map(it => <ItemChip key={it.key} item={it} onOpen={openItem} />)}</div>
              )}
              <div className="hchat-row">
                <button type="button" className="hchat-link" onClick={() => setCreating('task')}><Plus size={13} /> 이날 할 일</button>
                <button type="button" className="hchat-link" onClick={() => setCreating('event')}><CalendarDays size={13} /> 이날 일정</button>
              </div>
            </div>
          )}
          <div className="hcal-box">
            <div className="hcal-box-head"><strong>내 할 일</strong>{mine && <span className="hchat-muted">{BUCKETS.reduce((n, [k]) => n + mine.buckets[k].length, 0)}개</span>}</div>
            {!mine ? <p className="hchat-muted">불러오는 중…</p> : (
              <>
                {BUCKETS.every(([k]) => mine.buckets[k].length === 0) && <p className="hchat-muted">남은 할 일이 없어요.</p>}
                {BUCKETS.map(([k, label]) => mine.buckets[k].length > 0 && (
                  <div key={k} className={`hcal-bucket ${k}`}>
                    <h4>{label} <span>{mine.buckets[k].length}</span></h4>
                    <ul>{mine.buckets[k].map(t => <TaskRow key={t.id} task={t} me={meKey} onOpen={openTask} onToggle={toggle} />)}</ul>
                  </div>
                ))}
                {mine.buckets.done.length > 0 && (
                  <div className="hcal-bucket done">
                    <button type="button" className="hchat-link" onClick={() => setShowDone(v => !v)}>끝낸 일 {mine.buckets.done.length}개 {showDone ? '접기' : '보기'}</button>
                    {showDone && <ul>{mine.buckets.done.map(t => <TaskRow key={t.id} task={t} me={meKey} onOpen={openTask} onToggle={toggle} />)}</ul>}
                  </div>
                )}
              </>
            )}
          </div>
          {mine && mine.delegated.length > 0 && (
            <div className="hcal-box">
              <div className="hcal-box-head"><strong>내가 맡긴 일</strong><span className="hchat-muted">{mine.delegated.filter(t => t.status === 'open').length}개 진행 중</span></div>
              <ul className="hcal-plain">{mine.delegated.map(t => <TaskRow key={t.id} task={t} me={meKey} onOpen={openTask} onToggle={toggle} />)}</ul>
            </div>
          )}
        </aside>
      </div>

      {creating === 'task' && me?.allowed && (
        <TaskCreateModal people={people} me={meKey} defaultDue={selected || ''} onClose={() => setCreating('')} onCreated={() => { setCreating(''); reload(); }} />
      )}
      {creating === 'event' && me?.allowed && (
        <EventModal defaultDate={selected || today} me={meKey} people={people} onClose={() => setCreating('')} onSaved={() => { setCreating(''); reload(); }} />
      )}
      {eventOpen && <EventModal event={eventOpen} me={meKey} people={people} onClose={() => setEventOpen(null)} onSaved={() => { setEventOpen(null); reload(); }} />}
      {openTaskId && me?.allowed && <TaskDetailModal taskId={openTaskId} me={meKey} people={people} onClose={closeTask} onChanged={() => reload()} />}
    </div>
  );
}

export default WorkCalendarPage;
