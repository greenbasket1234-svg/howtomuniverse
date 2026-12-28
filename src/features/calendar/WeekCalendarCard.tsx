/** 통합 대시보드 맨 위 '이번 주 일정·할 일' 카드(팀 전체, 볼 수 있는 것만). 전체 화면은 회사 업무 > 일정·할 일. */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { addDays, calendarApi, dayLabel, kstToday, weekStart, type CalItems } from './calendarApi';
import { ItemChip, itemsByDay, type DayItem } from './CalendarParts';
import './calendar.css';

const DAY_MAX = 4;

export function WeekCalendarCard() {
  const navigate = useNavigate();
  const today = kstToday();
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart(today), i)), [today]);
  const [data, setData] = useState<CalItems | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    calendarApi.items(days[0], days[6], 'team').then(setData).catch(e => setError(e instanceof Error && e.message ? e.message : '이번 주 일정을 불러오지 못했어요.'));
  }, [days]);
  const byDay = useMemo(() => itemsByDay(data, days), [data, days]);
  const open = (item: DayItem) => {
    if (item.type === 'task') navigate(`/work/calendar?task=${encodeURIComponent(item.task.id)}`);
    else navigate('/work/calendar');
  };
  const openTasks = data?.tasks.filter(t => t.status === 'open') || [];
  const overdue = openTasks.filter(t => t.state === 'overdue').length;
  const dueToday = openTasks.filter(t => t.state === 'today').length;
  return (
    <section className="hcal-weekcard" aria-label="이번 주 일정·할 일">
      <div className="hcal-weekcard-head">
        <h3><CalendarDays size={15} aria-hidden="true" /> 이번 주 일정·할 일</h3>
        <Link to="/work/calendar" className="hcal-link">일정·할 일 열기 →</Link>
      </div>
      {error ? <p className="ctrl-muted">{error}</p> : !data ? <p className="ctrl-muted">불러오는 중...</p> : (
        <>
          <div className="hcal-weekrow">
            {days.map(d => {
              const list = byDay.get(d) || [];
              return (
                <div key={d} className={`hcal-weekday${d === today ? ' today' : ''}`}>
                  <span className="hcal-weekday-head">{dayLabel(d)}</span>
                  {list.slice(0, DAY_MAX).map(it => <ItemChip key={it.key} item={it} onOpen={open} />)}
                  {list.length > DAY_MAX && <Link to="/work/calendar" className="hcal-more">+{list.length - DAY_MAX}개</Link>}
                </div>
              );
            })}
          </div>
          <div className="hcal-weekcard-foot">
            <span>이번 주 마감 할 일 {data.tasks.length}개 · 남은 일 {openTasks.length}개</span>
            {dueToday > 0 && <span>오늘 마감 {dueToday}개</span>}
            {overdue > 0 && <span style={{ color: 'var(--danger)' }}>마감 지남 {overdue}개</span>}
            {data.leaves.length > 0 && <span>연차·반차 {new Set(data.leaves.map(l => l.name)).size}명</span>}
          </div>
        </>
      )}
    </section>
  );
}
