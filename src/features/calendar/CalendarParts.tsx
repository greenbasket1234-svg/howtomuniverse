/** 캘린더 칸에 들어가는 한 줄(할 일·일정·연차)과 날짜별로 모으기. 일정·할 일 화면과 통합 대시보드 카드가 함께 써요. */
import { CalendarDays, CheckCircle2, Circle, Plane } from 'lucide-react';
import { timeLabel, type CalEvent, type CalItems, type CalLeave, type CalTask } from './calendarApi';

/** '오후 3시', '오전 9:30' 처럼 짧게 */
export const shortTime = (t: string | null) => (t ? timeLabel(t).replace(/:00$/, '시') : '');

export type DayItem =
  | { type: 'leave'; key: string; leave: CalLeave }
  | { type: 'event'; key: string; event: CalEvent }
  | { type: 'task'; key: string; task: CalTask };

/** 날짜 → 그날 보일 것(연차 → 일정 → 할 일 순서). 여러 날 일정·연차는 그 기간 날마다 보여요. */
export function itemsByDay(data: CalItems | null, days: string[]): Map<string, DayItem[]> {
  const out = new Map<string, DayItem[]>(days.map(d => [d, []]));
  if (!data) return out;
  for (const l of data.leaves) for (const d of days) if (l.startsOn <= d && l.endsOn >= d) out.get(d)?.push({ type: 'leave', key: `l-${l.id}-${d}`, leave: l });
  for (const e of data.events) for (const d of days) if (e.startsOn <= d && e.endsOn >= d) out.get(d)?.push({ type: 'event', key: `e-${e.id}-${d}`, event: e });
  for (const t of data.tasks) if (t.dueOn && out.has(t.dueOn)) out.get(t.dueOn)?.push({ type: 'task', key: `t-${t.id}`, task: t });
  for (const list of out.values()) {
    list.sort((a, b) => {
      const rank = (x: DayItem) => (x.type === 'leave' ? 0 : x.type === 'event' ? 1 : x.task.status === 'done' ? 3 : 2);
      const time = (x: DayItem) => (x.type === 'event' ? x.event.startTime || '' : x.type === 'task' ? x.task.dueTime || '99' : '');
      return rank(a) - rank(b) || time(a).localeCompare(time(b));
    });
  }
  return out;
}

export function ItemChip({ item, onOpen, showAssignee = true }: { item: DayItem; onOpen?: (item: DayItem) => void; showAssignee?: boolean }) {
  if (item.type === 'leave') {
    const l = item.leave;
    return <span className="hcal-chip leave" title={`${l.name} ${l.kindLabel}`}><Plane size={11} aria-hidden="true" /> {l.name} {l.kindLabel}</span>;
  }
  if (item.type === 'event') {
    const e = item.event;
    return (
      <button type="button" className="hcal-chip event" onClick={() => onOpen?.(item)} title={e.title}>
        <CalendarDays size={11} aria-hidden="true" /> {e.startTime ? `${shortTime(e.startTime)} ` : ''}{e.title}
      </button>
    );
  }
  const t = item.task;
  return (
    <button type="button" className={`hcal-chip task ${t.state}`} onClick={() => onOpen?.(item)} title={`${t.title} · 담당 ${t.assigneeName}`}>
      {t.status === 'done' ? <CheckCircle2 size={11} aria-hidden="true" /> : <Circle size={11} aria-hidden="true" />}
      <span className="hcal-chip-text">{t.title}</span>
      {showAssignee && <span className="hcal-chip-who">{t.assigneeName}</span>}
    </button>
  );
}
