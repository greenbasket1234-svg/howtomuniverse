/**
 * 일정·할 일 창: 할 일 만들기(채팅·캘린더 함께 씀), 할 일 자세히 보기·고치기, 회사 일정 넣기·고치기.
 * 서버 규칙: lib/hub/tasks.mjs (담당자 한 명, 여러 명 고르면 사람마다 따로)
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Check, Clock, MessageCircle, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import { ModalPortal } from '../../components/ModalPortal';
import {
  calendarApi, dayLabel, dueLabel, kstToday, STATE_LABEL, timeLabel,
  type CalEvent, type CalPerson, type CalTask, type TaskHistory,
} from './calendarApi';
import '../chat/chat.css';
import './calendar.css';

const errorText = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);

function PersonChecks({ people, me, picked, onChange, multiple }: { people: CalPerson[]; me: string; picked: string[]; onChange: (keys: string[]) => void; multiple: boolean }) {
  const [query, setQuery] = useState('');
  const sorted = useMemo(() => [...people].sort((a, b) => (a.key === me ? -1 : b.key === me ? 1 : 0)), [people, me]);
  const shown = sorted.filter(p => !query.trim() || `${p.name}${p.title}${p.department}`.toLowerCase().includes(query.trim().toLowerCase()));
  const toggle = (key: string) => onChange(multiple ? (picked.includes(key) ? picked.filter(k => k !== key) : [...picked, key]) : [key]);
  return (
    <div className="hcal-people">
      {people.length > 8 && <input className="hcal-input" value={query} onChange={e => setQuery(e.target.value)} placeholder="이름·부서로 찾기" aria-label="담당자 찾기" />}
      <div className="hcal-people-list">
        {shown.map(p => (
          <label key={p.key} className={`hcal-person${picked.includes(p.key) ? ' is-on' : ''}`}>
            <input type={multiple ? 'checkbox' : 'radio'} name="hcal-assignee" checked={picked.includes(p.key)} onChange={() => toggle(p.key)} />
            <span>{p.name}{p.key === me ? ' (나)' : ''}</span>
          </label>
        ))}
        {shown.length === 0 && <span className="hchat-muted">고를 수 있는 사람이 없어요.</span>}
      </div>
    </div>
  );
}

function DueFields({ dueOn, dueTime, onChange }: { dueOn: string; dueTime: string; onChange: (dueOn: string, dueTime: string) => void }) {
  const [withTime, setWithTime] = useState(Boolean(dueTime));
  return (
    <div className="hcal-due">
      <input type="date" className="hcal-input" value={dueOn} onChange={e => onChange(e.target.value, e.target.value ? dueTime : '')} aria-label="마감일" />
      {withTime ? (
        <>
          <input type="time" className="hcal-input" value={dueTime} step={600} onChange={e => onChange(dueOn || kstToday(), e.target.value)} aria-label="마감 시간" />
          <button type="button" className="hchat-link" onClick={() => { setWithTime(false); onChange(dueOn, ''); }}>시간 빼기</button>
        </>
      ) : <button type="button" className="hchat-link" onClick={() => { setWithTime(true); if (!dueOn) onChange(kstToday(), ''); }}><Clock size={13} /> 시간 넣기</button>}
      {dueOn && <button type="button" className="hchat-link" onClick={() => { setWithTime(false); onChange('', ''); }}>마감 없음</button>}
    </div>
  );
}

/** 할 일 만들기. roomId가 있으면 people은 그 방 사람만 넘겨 주세요(서버도 확인해요). */
export function TaskCreateModal({ people, me, roomId, roomTitle, sourceMessageId, defaultTitle = '', defaultNote = '', defaultDue = '', defaultDueTime = '', defaultAssignees, onClose, onCreated }: {
  people: CalPerson[]; me: string; roomId?: string; roomTitle?: string; sourceMessageId?: string; defaultTitle?: string; defaultNote?: string; defaultDue?: string; defaultDueTime?: string; defaultAssignees?: string[];
  onClose: () => void; onCreated: (tasks: CalTask[]) => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  const [note, setNote] = useState(defaultNote);
  const [assignees, setAssignees] = useState<string[]>(defaultAssignees ?? (roomId ? [] : [me]));
  const [dueOn, setDueOn] = useState(defaultDue);
  const [dueTime, setDueTime] = useState(defaultDueTime);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    if (!title.trim()) { setError('할 일 제목을 적어 주세요.'); return; }
    if (!assignees.length) { setError('담당자를 골라 주세요.'); return; }
    setBusy(true); setError('');
    try {
      const r = await calendarApi.createTasks({ title: title.trim(), note: note.trim(), dueOn: dueOn || null, dueTime: dueTime || null, assignees, roomId, sourceMessageId });
      onCreated(r.tasks);
    } catch (e) { setError(errorText(e, '할 일을 만들지 못했어요.')); setBusy(false); }
  };
  return (
    <ModalPortal onClose={onClose}>
      <div className="hchat-modal">
        <div className="hchat-modal-head"><h3>{roomId ? `할 일 올리기${roomTitle ? ` · ${roomTitle}` : ''}` : '할 일 추가'}</h3><button type="button" className="hchat-icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button></div>
        <label className="hchat-field"><span>할 일</span><input value={title} maxLength={200} onChange={e => setTitle(e.target.value)} placeholder="예: 3월 프로모션 소재 시안 받기" autoFocus onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit(); }} /></label>
        <div className="hchat-field"><span>담당자{assignees.length > 1 ? ` · ${assignees.length}명(사람마다 따로 할 일이 생겨요)` : ''}</span>
          <PersonChecks people={people} me={me} picked={assignees} onChange={setAssignees} multiple />
        </div>
        <div className="hchat-field"><span>마감</span><DueFields dueOn={dueOn} dueTime={dueTime} onChange={(d, t) => { setDueOn(d); setDueTime(t); }} /></div>
        <label className="hchat-field"><span>메모(선택)</span><textarea className="hcal-textarea" value={note} maxLength={2000} rows={2} onChange={e => setNote(e.target.value)} /></label>
        {roomId && <p className="hchat-muted">방에 할 일 카드가 올라가요. 담당자에게는 알림이 가고, 캘린더에도 마감일이 보여요.</p>}
        {error && <p className="hchat-error">{error}</p>}
        <div className="hchat-modal-actions">
          <button type="button" className="hchat-btn" onClick={onClose}>취소</button>
          <button type="button" className="hchat-btn primary" onClick={submit} disabled={busy}>{busy ? '올리는 중…' : roomId ? '방에 올리기' : '추가하기'}</button>
        </div>
      </div>
    </ModalPortal>
  );
}

const HISTORY_TEXT: Record<TaskHistory['action'], string> = { created: '만듦', edited: '고침', done: '완료', reopened: '다시 열기', deleted: '지움' };

/** 할 일 자세히 보기: 완료·다시 열기, 고치기, 지우기, 채팅에서 보기 */
export function TaskDetailModal({ taskId, me, people, onClose, onChanged }: {
  taskId: string; me: string; people: CalPerson[]; onClose: () => void; onChanged: (task: CalTask | null) => void;
}) {
  const navigate = useNavigate();
  const [task, setTask] = useState<CalTask | null>(null);
  const [history, setHistory] = useState<TaskHistory[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', note: '', dueOn: '', dueTime: '', assigneeKey: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    try { const r = await calendarApi.task(taskId); setTask(r.task); setHistory(r.history); } catch (e) { setError(errorText(e, '할 일을 불러오지 못했어요.')); }
  };
  useEffect(() => { void load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);
  const act = async (fn: () => Promise<CalTask | null>) => {
    setBusy(true); setError('');
    try { const t = await fn(); onChanged(t); if (t) { setTask(t); setEditing(false); const r = await calendarApi.task(t.id); setHistory(r.history); } } catch (e) { setError(errorText(e, '처리하지 못했어요.')); } finally { setBusy(false); }
  };
  const startEdit = () => { if (!task) return; setDraft({ title: task.title, note: task.note, dueOn: task.dueOn || '', dueTime: task.dueTime || '', assigneeKey: task.assigneeKey }); setEditing(true); };
  return (
    <ModalPortal onClose={onClose}>
      <div className="hchat-modal">
        <div className="hchat-modal-head"><h3>할 일</h3><button type="button" className="hchat-icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button></div>
        {!task && !error && <p className="hchat-muted">불러오는 중…</p>}
        {task && !editing && (
          <>
            <div className="hcal-detail-title">
              <span className={`hcal-state ${task.state}`}>{STATE_LABEL[task.state]}</span>
              <strong className={task.status === 'done' ? 'is-done' : ''}>{task.title}</strong>
            </div>
            <dl className="hcal-dl">
              <dt>담당</dt><dd>{task.assigneeName || '직원'}{task.assigneeKey === me ? ' (나)' : ''}</dd>
              <dt>맡긴 사람</dt><dd>{task.createdByName || '직원'}{task.createdBy === me ? ' (나)' : ''}</dd>
              <dt>마감</dt><dd>{dueLabel(task.dueOn, task.dueTime)}</dd>
              {task.status === 'done' && <><dt>완료</dt><dd>{task.doneByName}{task.doneAt ? ` · ${new Date(task.doneAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</dd></>}
              {task.roomId && <><dt>채팅방</dt><dd>{task.roomName || '대화방'}</dd></>}
            </dl>
            {task.note && <p className="hcal-note">{task.note}</p>}
            {history.length > 0 && (
              <details className="hcal-history">
                <summary>기록 {history.length}개</summary>
                <ul>{history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {h.actorName} · {HISTORY_TEXT[h.action]}</li>)}</ul>
              </details>
            )}
            {error && <p className="hchat-error">{error}</p>}
            <div className="hchat-modal-actions spread">
              <div className="hchat-row">
                {task.can.remove && <button type="button" className="hchat-btn danger" disabled={busy} onClick={() => { if (window.confirm('이 할 일을 지울까요? 캘린더에서 사라지고, 채팅 카드는 "지운 할 일"로 바뀌어요.')) void act(async () => { await calendarApi.removeTask(task.id); onClose(); return null; }); }}><Trash2 size={15} /> 지우기</button>}
                {task.roomId && task.roomMember && <button type="button" className="hchat-btn" onClick={() => navigate(`/work/chat?room=${encodeURIComponent(task.roomId || '')}`)}><MessageCircle size={15} /> 채팅에서 보기</button>}
              </div>
              <div className="hchat-row">
                {task.can.edit && <button type="button" className="hchat-btn" disabled={busy} onClick={startEdit}><Pencil size={15} /> 고치기</button>}
                {task.can.complete && (task.status === 'done'
                  ? <button type="button" className="hchat-btn" disabled={busy} onClick={() => act(async () => (await calendarApi.updateTask(task.id, { done: false })).task)}><RotateCcw size={15} /> 다시 열기</button>
                  : <button type="button" className="hchat-btn primary" disabled={busy} onClick={() => act(async () => (await calendarApi.updateTask(task.id, { done: true })).task)}><Check size={15} /> 완료</button>)}
              </div>
            </div>
          </>
        )}
        {task && editing && (
          <>
            <label className="hchat-field"><span>할 일</span><input value={draft.title} maxLength={200} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} /></label>
            <div className="hchat-field"><span>담당자{task.roomId ? ' (채팅방에서 올린 할 일은 그 방 사람에게만 맡길 수 있어요)' : ''}</span>
              <PersonChecks people={people} me={me} picked={[draft.assigneeKey]} onChange={keys => setDraft(d => ({ ...d, assigneeKey: keys[0] || d.assigneeKey }))} multiple={false} />
            </div>
            <div className="hchat-field"><span>마감</span><DueFields dueOn={draft.dueOn} dueTime={draft.dueTime} onChange={(dueOn, dueTime) => setDraft(d => ({ ...d, dueOn, dueTime }))} /></div>
            <label className="hchat-field"><span>메모</span><textarea className="hcal-textarea" value={draft.note} maxLength={2000} rows={3} onChange={e => setDraft(d => ({ ...d, note: e.target.value }))} /></label>
            {error && <p className="hchat-error">{error}</p>}
            <div className="hchat-modal-actions">
              <button type="button" className="hchat-btn" onClick={() => setEditing(false)}>취소</button>
              <button type="button" className="hchat-btn primary" disabled={busy || !draft.title.trim()} onClick={() => act(async () => (await calendarApi.updateTask(task.id, { title: draft.title.trim(), note: draft.note.trim(), dueOn: draft.dueOn || null, dueTime: draft.dueTime || null, assigneeKey: draft.assigneeKey })).task)}>저장</button>
            </div>
          </>
        )}
        {!task && error && <p className="hchat-error">{error}</p>}
      </div>
    </ModalPortal>
  );
}

/** 회사 일정 넣기·고치기. 참석자를 안 고르면 직원 모두에게 보여요. */
export function EventModal({ event, defaultDate, me, people, onClose, onSaved }: {
  event?: CalEvent | null; defaultDate?: string; me: string; people: CalPerson[]; onClose: () => void; onSaved: () => void;
}) {
  const [title, setTitle] = useState(event?.title || '');
  const [note, setNote] = useState(event?.note || '');
  const [startsOn, setStartsOn] = useState(event?.startsOn || defaultDate || kstToday());
  const [endsOn, setEndsOn] = useState(event?.endsOn || event?.startsOn || defaultDate || kstToday());
  const [startTime, setStartTime] = useState(event?.startTime || '');
  const [endTime, setEndTime] = useState(event?.endTime || '');
  const [allDay, setAllDay] = useState(!event?.startTime);
  const [attendees, setAttendees] = useState<string[]>(event?.attendees.map(a => a.key) || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const readOnly = Boolean(event && !event.canEdit);
  const save = async () => {
    if (!title.trim()) { setError('일정 제목을 적어 주세요.'); return; }
    setBusy(true); setError('');
    const input = { title: title.trim(), note: note.trim(), startsOn, endsOn: endsOn < startsOn ? startsOn : endsOn, startTime: allDay ? null : startTime || null, endTime: allDay ? null : endTime || null, attendees };
    try { if (event) await calendarApi.updateEvent(event.id, input); else await calendarApi.createEvent(input); onSaved(); } catch (e) { setError(errorText(e, '저장하지 못했어요.')); setBusy(false); }
  };
  if (readOnly && event) {
    return (
      <ModalPortal onClose={onClose}>
        <div className="hchat-modal">
          <div className="hchat-modal-head"><h3>일정</h3><button type="button" className="hchat-icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button></div>
          <div className="hcal-detail-title"><span className="hcal-state event">일정</span><strong>{event.title}</strong></div>
          <dl className="hcal-dl">
            <dt>날짜</dt><dd>{dayLabel(event.startsOn)}{event.endsOn !== event.startsOn ? ` ~ ${dayLabel(event.endsOn)}` : ''}{event.startTime ? ` ${timeLabel(event.startTime)}${event.endTime ? ` ~ ${timeLabel(event.endTime)}` : ''}` : ' · 하루 종일'}</dd>
            <dt>참석</dt><dd>{event.everyone ? '직원 모두' : event.attendees.map(a => a.name).join(', ')}</dd>
            <dt>넣은 사람</dt><dd>{event.createdByName}</dd>
          </dl>
          {event.note && <p className="hcal-note">{event.note}</p>}
          <div className="hchat-modal-actions"><button type="button" className="hchat-btn" onClick={onClose}>닫기</button></div>
        </div>
      </ModalPortal>
    );
  }
  return (
    <ModalPortal onClose={onClose}>
      <div className="hchat-modal">
        <div className="hchat-modal-head"><h3>{event ? '일정 고치기' : '일정 추가'}</h3><button type="button" className="hchat-icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button></div>
        <label className="hchat-field"><span>일정</span><input value={title} maxLength={200} onChange={e => setTitle(e.target.value)} placeholder="예: 월간 보고 회의" autoFocus /></label>
        <div className="hchat-field"><span>날짜</span>
          <div className="hcal-due">
            <input type="date" className="hcal-input" value={startsOn} onChange={e => { setStartsOn(e.target.value); if (endsOn < e.target.value) setEndsOn(e.target.value); }} aria-label="시작 날짜" />
            <span>~</span>
            <input type="date" className="hcal-input" value={endsOn} min={startsOn} onChange={e => setEndsOn(e.target.value)} aria-label="끝 날짜" />
          </div>
        </div>
        <div className="hchat-field"><span>시간</span>
          <div className="hcal-due">
            <label className="hchat-switch"><input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} /> 하루 종일</label>
            {!allDay && <>
              <input type="time" className="hcal-input" value={startTime} step={600} onChange={e => setStartTime(e.target.value)} aria-label="시작 시간" />
              <span>~</span>
              <input type="time" className="hcal-input" value={endTime} step={600} onChange={e => setEndTime(e.target.value)} aria-label="끝 시간" />
            </>}
          </div>
        </div>
        <div className="hchat-field"><span>참석자{attendees.length ? ` ${attendees.length}명` : ' · 안 고르면 직원 모두에게 보여요'}</span>
          <PersonChecks people={people} me={me} picked={attendees} onChange={setAttendees} multiple />
        </div>
        <label className="hchat-field"><span>메모(선택)</span><textarea className="hcal-textarea" value={note} maxLength={2000} rows={2} onChange={e => setNote(e.target.value)} /></label>
        {error && <p className="hchat-error">{error}</p>}
        <div className="hchat-modal-actions spread">
          <div>{event && <button type="button" className="hchat-btn danger" disabled={busy} onClick={async () => { if (!window.confirm('이 일정을 지울까요?')) return; setBusy(true); try { await calendarApi.removeEvent(event.id); onSaved(); } catch (e) { setError(errorText(e, '지우지 못했어요.')); setBusy(false); } }}><Trash2 size={15} /> 지우기</button>}</div>
          <div className="hchat-row">
            <button type="button" className="hchat-btn" onClick={onClose}>취소</button>
            <button type="button" className="hchat-btn primary" onClick={save} disabled={busy}><CalendarDays size={15} /> {busy ? '저장 중…' : '저장'}</button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
