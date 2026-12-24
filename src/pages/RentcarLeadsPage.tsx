import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel, ControlStatus } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import { showToast } from '../utils/saveToast';
import {
  COLUMNS, carText, checkText, fromTsv, inverse, isDue, isEditable, isInvalid, phoneText, planPaste, toCsv, toTsv,
  type Choices, type Column, type Lead, type LeadPatch, type Partner, type Range, type SheetContext, type Update,
} from './rentcarSheet';
import './RentcarLeadsPage.css';

/**
 * 플러스 서비스 > 렌트카 디비 (회사 직원 전용, 2026-12-23 / 시트 화면 2026-12-24)
 * 견적 사이트 하우투카(rentcar/)의 상담 신청을 엑셀처럼 고칩니다. 칸을 바꾸면 바로 저장됩니다.
 * 고객이 정보 제공에 동의한 업체에만 배정할 수 있습니다(서버도 막습니다).
 */
type Site = { paused: boolean; updatedBy: string | null; updatedAt: string | null };
type Data = { leads: Lead[]; partners: Partner[]; staff: string[]; choices: Choices; site: Site };
type Cell = { r: number; c: number };
/** 고치는 중인 칸. picker면 달력이나 목록으로, 아니면 글로 적습니다. */
type Editing = { picker: boolean } | null;

const REFRESH_MS = 30_000;
const json = (method: string, body?: unknown) => ({ method, ...(body ? { body: JSON.stringify(body) } : {}) });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : '요청을 처리하지 못했어요.');
const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

const TABS: Array<{ key: string; label: string; match: (l: Lead, today: string) => boolean }> = [
  { key: 'all', label: '전체', match: () => true },
  { key: 'todo', label: '상담 전', match: l => l.stage === 'todo' && !isInvalid(l) },
  { key: 'due', label: '오늘 연락', match: isDue },
  { key: 'doing', label: '진행 중', match: l => ['absent', 'talking', 'quoted'].includes(l.stage) && !isInvalid(l) },
  { key: 'won', label: '계약', match: l => l.stage === 'won' },
  { key: 'closed', label: '종료·무효', match: l => l.stage === 'lost' || isInvalid(l) },
];

type RowProps = {
  lead: Lead; r: number; today: string; checked: boolean;
  /** 이 줄에서 고른 칸의 처음과 끝, 지금 칸 (없으면 -1) */
  from: number; to: number; active: number;
  onCell: (r: number, c: number, extend: boolean, drag: boolean) => void; onCheck: (id: string) => void;
  editor: React.ReactNode;
};
const Row = memo(function Row({ lead, r, today, checked, from, to, active, onCell, onCheck, editor }: RowProps) {
  return (
    <tr className={isInvalid(lead) || lead.stage === 'lost' ? 'rc-off' : undefined}>
      <td className="rc-pick"><label><input type="checkbox" checked={checked} onChange={() => onCheck(lead.id)} aria-label={`${lead.name} 줄 선택`} /></label></td>
      {COLUMNS.map((col, c) => {
        const value = col.text(lead);
        const cls = [
          c === 0 && 'rc-name', !isEditable(col, lead) && 'rc-fixed', c >= from && c <= to && 'rc-sel', c === active && 'rc-active',
          col.key === 'stage' && `rc-stage-${lead.stage}`, col.key === 'nextContact' && isDue(lead, today) && 'rc-due', ['price', 'dealMonthly'].includes(col.key) && 'rc-num',
        ].filter(Boolean).join(' ');
        return (
          <td key={col.key} className={cls || undefined} title={value.length > 12 ? value : undefined}
            onMouseDown={e => { if (e.button === 0 && !(e.target as HTMLElement).closest('.rc-editor.on')) { e.preventDefault(); onCell(r, c, e.shiftKey, false); } }}
            onMouseEnter={e => { if (e.buttons === 1) onCell(r, c, true, true); }}>
            <span>{value}{c === 0 && lead.duplicate && <em title="30일 안에 같은 번호로 신청했어요">중복</em>}</span>
            {c === active && editor}
          </td>
        );
      })}
    </tr>
  );
});

export function RentcarLeadsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [owner, setOwner] = useState('');
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'createdAt', desc: true });
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<Cell>({ r: 0, c: 0 });
  const [active, setActive] = useState<Cell>({ r: 0, c: 0 });
  const [editing, setEditing] = useState<Editing>(null);
  const [saving, setSaving] = useState(0);
  const [adding, setAdding] = useState(false);
  const [reorder, setReorder] = useState(0);

  const input = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const undo = useRef<Update[][]>([]);
  /** 저장이 끼어든 새로고침 결과는 버립니다(방금 고친 값이 되돌아가 보이지 않게). */
  const writes = useRef(0);
  const pending = useRef(0);
  const editingRef = useRef(editing); editingRef.current = editing;
  const focusNext = useRef(false);

  const today = kstToday();
  const leads = useMemo(() => data?.leads ?? [], [data]);
  const byId = useMemo(() => new Map(leads.map(l => [l.id, l])), [leads]);
  const ctx = useMemo<SheetContext>(() => ({ staff: data?.staff ?? [], choices: data?.choices ?? { who: [], term: [], km: [], timing: [] }, today }), [data?.staff, data?.choices, today]);

  const refresh = useCallback(async (quiet = false) => {
    const before = writes.current;
    try {
      const next = await apiFetch<Data>('/rentcar/leads');
      if (quiet && (pending.current || writes.current !== before || editingRef.current)) return;
      setData(old => {
        const known = new Set(old?.leads.map(l => l.id));
        const fresh = old ? next.leads.filter(l => !known.has(l.id)).length : 0;
        if (fresh) queueMicrotask(() => showToast(`새 상담 신청이 ${fresh}건 들어왔어요.`));
        return next;
      });
      setError('');
      if (!quiet) setReorder(n => n + 1);
    } catch (e) { if (!quiet) setError(errMsg(e)); }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(true); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // 줄 순서는 정렬·검색을 바꾸거나 줄이 늘고 줄 때만 다시 정합니다. 칸을 고치는 동안 줄이 움직이지 않게 하려는 것입니다.
  const leadIds = leads.map(l => l.id).join();
  const orderIds = useMemo(() => {
    const q = query.trim().toLowerCase(); const digits = q.replace(/\D/g, '');
    const column = COLUMNS.find(c => c.key === sort.key)!;
    const value = column.sort ?? column.text;
    const match = TABS.find(t => t.key === tab)!.match;
    return leads
      .filter(l => match(l, today) && (!owner || (owner === '-' ? !l.owner : l.owner === owner))
        && (!q || COLUMNS.some(c => c.text(l).toLowerCase().includes(q)) || (digits.length > 2 && l.phone.includes(digits))))
      .sort((a, b) => {
        const x = value(a); const y = value(b);
        // 빈칸은 어느 쪽으로 정렬해도 아래로 보냅니다.
        if (x === '' || y === '') return x === y ? 0 : x === '' ? 1 : -1;
        const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ko', { numeric: true });
        return sort.desc ? -d : d;
      }).map(l => l.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadIds, tab, query, owner, sort, reorder]);
  const rows = useMemo(() => orderIds.flatMap(id => byId.get(id) ?? []), [orderIds, byId]);

  // 새 신청이 들어와 줄이 밀려도 고른 칸은 같은 고객을 따라갑니다(다른 고객 칸에 적히지 않게).
  const [placed, setPlaced] = useState(orderIds);
  if (placed !== orderIds) {
    const follow = (cell: Cell) => ({ ...cell, r: Math.max(0, orderIds.indexOf(placed[cell.r])) });
    setPlaced(orderIds); setActive(follow); setAnchor(follow);
  }

  const clampR = (r: number) => Math.max(0, Math.min(r, rows.length - 1));
  const at = { r: clampR(active.r), c: active.c };
  const from = { r: clampR(anchor.r), c: anchor.c };
  const range: Range = { r1: Math.min(at.r, from.r), r2: Math.max(at.r, from.r), c1: Math.min(at.c, from.c), c2: Math.max(at.c, from.c) };
  const lead = rows[at.r]; const column = COLUMNS[at.c];

  // 고른 칸에는 보이지 않는 입력칸이 늘 있습니다. 한글을 바로 쳐도 첫 글자부터 들어가게 하려는 것입니다.
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    const el = input.current; if (!el) return;
    el.focus({ preventScroll: true });
    const td = el.closest('td'); const box = grid.current;
    if (td && box) {
      const frozen = td.classList.contains('rc-name') ? 0 : 40 + COLUMNS[0].width; const head = 38;
      if (td.offsetLeft - frozen < box.scrollLeft) box.scrollLeft = td.offsetLeft - frozen;
      else if (td.offsetLeft + td.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = td.offsetLeft + td.offsetWidth - box.clientWidth;
      if (td.offsetTop - head < box.scrollTop) box.scrollTop = td.offsetTop - head;
      else if (td.offsetTop + td.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = td.offsetTop + td.offsetHeight - box.clientHeight;
    }
    if (editing?.picker) {
      if (el instanceof HTMLInputElement && el.type === 'text') el.select();
      else try { el.showPicker(); } catch { /* 목록을 바로 열 수 없는 브라우저 */ }
    }
  });

  const move = useCallback((r: number, c: number, extend = false) => {
    focusNext.current = true; setEditing(null);
    const next = { r: Math.max(0, r), c: Math.max(0, Math.min(c, COLUMNS.length - 1)) };
    setActive(next); if (!extend) setAnchor(next);
  }, []);

  /** 바꾼 칸을 먼저 화면에 보이고 저장합니다. 저장하지 못한 줄은 원래 값으로 돌립니다. */
  const save = async (updates: Update[], remember = true) => {
    if (!updates.length) return;
    const back = inverse(updates, byId);
    const merge = (list: Update[]) => setData(d => {
      if (!d) return d;
      const patches = new Map<string, LeadPatch>();
      for (const u of list) patches.set(u.id, { ...patches.get(u.id), ...u.patch });
      return { ...d, leads: d.leads.map(l => (patches.has(l.id) ? { ...l, ...patches.get(l.id) } as Lead : l)) };
    });
    merge(updates); writes.current++; pending.current++; setSaving(n => n + 1);
    try {
      const r = await apiFetch<{ leads: Lead[]; errors: Array<{ id: string; error: string }> }>('/rentcar/leads', json('PATCH', { updates }));
      const failed = new Set(r.errors.map(e => e.id));
      if (failed.size) {
        merge(back.filter(u => failed.has(u.id)));
        showToast(failed.size > 1 ? `${failed.size}줄을 저장하지 못했어요. ${r.errors[0].error}` : r.errors[0].error, 'error');
      }
      // 뒤이어 고친 칸이 있으면 그 값을 지키려고 이번에 바꾼 칸만 맞춥니다.
      const saved = new Map(r.leads.map(l => [l.id, l]));
      setData(d => d && { ...d, leads: d.leads.map(l => { const s = saved.get(l.id); return s ? (pending.current > 1 ? { ...l, handledBy: s.handledBy, handledAt: s.handledAt } : s) : l; }) });
      const done = back.filter(u => !failed.has(u.id));
      if (remember && done.length) undo.current = [...undo.current.slice(-49), done];
    } catch (e) { merge(back); showToast(errMsg(e), 'error'); } finally { pending.current--; writes.current++; setSaving(n => n - 1); }
  };

  const paste = (text: string) => {
    if (!lead) return;
    const { updates, skipped } = planPaste(fromTsv(text), range, rows, COLUMNS, ctx);
    void save(updates);
    if (skipped) showToast(`${skipped}칸은 넣을 수 없는 값이거나 고칠 수 없는 칸이라 건너뛰었어요.`, 'error');
  };
  const clear = () => {
    const updates: Update[] = [];
    for (let r = range.r1; r <= range.r2; r++) {
      const patch: LeadPatch = {};
      for (let c = range.c1; c <= range.c2; c++) if (COLUMNS[c].text(rows[r]) && isEditable(COLUMNS[c], rows[r])) Object.assign(patch, COLUMNS[c].parse!('', rows[r], ctx));
      if (Object.keys(patch).length) updates.push({ id: rows[r].id, patch });
    }
    void save(updates);
  };
  const undoLast = () => { const last = undo.current.pop(); if (last) void save(last, false); else showToast('되돌릴 내용이 없어요.', 'error'); };

  const openEditor = () => {
    if (!lead) return;
    if (!isEditable(column, lead)) {
      if (column.key === 'partnerId') showToast('업체 정보 제공에 동의받지 않은 신청이라 배정할 수 없어요.', 'error');
      return;
    }
    focusNext.current = true; setEditing({ picker: true });
  };
  /** 적은 값을 저장합니다. 넣을 수 없는 값이면 고치는 상태로 둡니다. */
  const commit = (value: string) => {
    if (!lead || !editing) return true;
    const patch = column.parse?.(value, lead, ctx);
    if (!patch) { showToast(column.key === 'nextContact' ? '날짜는 12/26처럼 적어 주세요.' : `${column.label} 칸에 넣을 수 없는 값이에요.`, 'error'); return false; }
    const changed = Object.entries(patch).some(([k, v]) => (lead[k as keyof LeadPatch] ?? null) !== v);
    if (changed) void save([{ id: lead.id, patch }]);
    return true;
  };

  const activeRef = useRef(at); activeRef.current = at;
  const openRef = useRef(openEditor); openRef.current = openEditor;
  const commitRef = useRef(commit); commitRef.current = commit;
  const onCell = useCallback((r: number, c: number, extend: boolean, drag: boolean) => {
    if (drag && editingRef.current) return;
    if (editingRef.current && input.current && !commitRef.current(input.current.value)) return;
    const now = activeRef.current;
    if (!extend && now.r === r && now.c === c && document.activeElement === input.current) openRef.current();
    else move(r, c, extend);
  }, [move]);
  const onCheck = useCallback((id: string) => setChecked(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; }), []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || !lead) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const stop = () => e.preventDefault();
    if (editing) {
      const select = column.kind === 'select';
      if (e.key === 'Escape') { stop(); move(at.r, at.c); }
      else if (e.key === 'Enter' && !select) { stop(); if (commit(input.current!.value)) move(Math.min(at.r + 1, rows.length - 1), at.c); }
      else if (e.key === 'Tab') { stop(); if (commit(input.current!.value)) move(at.r, at.c + (e.shiftKey ? -1 : 1)); }
      return;
    }
    const step: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-15, 0], PageDown: [15, 0] };
    if (step[e.key]) {
      stop(); const [dr, dc] = step[e.key];
      const r = ctrl && dr ? (dr < 0 ? 0 : rows.length - 1) : at.r + dr; const c = ctrl && dc ? (dc < 0 ? 0 : COLUMNS.length - 1) : at.c + dc;
      move(Math.min(r, rows.length - 1), c, e.shiftKey);
    } else if (e.key === 'Tab') {
      // 첫 칸과 마지막 칸에서는 표 밖으로 나갈 수 있게 둡니다.
      const c = at.c + (e.shiftKey ? -1 : 1); if (c >= 0 && c < COLUMNS.length) { stop(); move(at.r, c); }
    } else if (e.key === 'Home' || e.key === 'End') { stop(); move(at.r, e.key === 'Home' ? 0 : COLUMNS.length - 1, e.shiftKey); }
    else if (e.key === 'Enter' || e.key === 'F2') { stop(); openEditor(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { stop(); clear(); }
    else if (ctrl && e.code === 'KeyZ') { stop(); undoLast(); }
    else if (ctrl && e.code === 'KeyA') { stop(); setAnchor({ r: 0, c: 0 }); setActive({ r: rows.length - 1, c: COLUMNS.length - 1 }); focusNext.current = true; }
    else if (ctrl && e.code === 'KeyD') { stop(); if (range.r2 > range.r1) { const { updates } = planPaste(Array.from({ length: range.r2 - range.r1 + 1 }, () => COLUMNS.slice(range.c1, range.c2 + 1).map(c => c.text(rows[range.r1]))), range, rows, COLUMNS, ctx); void save(updates); } }
  };
  const table = (list: Lead[], columns: Column[]) => list.map(l => columns.map(c => c.text(l)));
  const onCopy = (e: ClipboardEvent) => {
    if (editing || !lead) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', toTsv(table(rows.slice(range.r1, range.r2 + 1), COLUMNS.slice(range.c1, range.c2 + 1))));
  };
  const onPaste = (e: ClipboardEvent) => { if (!editing) { e.preventDefault(); paste(e.clipboardData.getData('text/plain')); } };

  const chosen = rows.filter(l => checked.has(l.id));
  const setAll = (patch: LeadPatch) => { void save(chosen.map(l => ({ id: l.id, patch }))); };
  const copyForPartner = async () => {
    const lines = (l: Lead) => [`이름: ${l.name}`, `연락처: ${phoneText(l.phone)}`, `차량: ${carText(l)}`, l.options.length ? `옵션: ${l.options.join(', ')}` : '', l.dealCar ? `상담한 차량: ${l.dealCar}` : '',
      l.priceManwon ? `차량 가격: ${l.priceManwon.toLocaleString('ko-KR')}만 원` : '', [l.customerType, l.term, l.km && `연 ${l.km}`, l.timing].filter(Boolean).join(', '),
      l.need ? `고객이 적은 조건: ${l.need}` : '', l.check && checkText(l.check) ? `지금 받은 견적: ${checkText(l.check)}` : ''].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(chosen.map(lines).join('\n\n')); showToast('업체에 보낼 내용을 복사했어요.'); } catch { showToast('복사하지 못했어요.', 'error'); }
  };
  const remove = async () => {
    if (!window.confirm(`고른 신청 ${chosen.length}건을 삭제할까요? 삭제하면 되돌릴 수 없어요.`)) return;
    const gone = new Set<string>();
    try { for (const l of chosen) { await apiFetch(`/rentcar/leads/${l.id}`, json('DELETE')); gone.add(l.id); } showToast('삭제했어요.'); } catch (e) { showToast(errMsg(e), 'error'); }
    writes.current++; setChecked(new Set()); setData(d => d && { ...d, leads: d.leads.filter(l => !gone.has(l.id)) });
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv([COLUMNS.map(c => c.label), ...table(rows, COLUMNS)])], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `렌트카디비_${today}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const editor = lead && (editing?.picker && column.kind === 'select'
    ? (
      <select ref={el => { input.current = el; }} className="rc-editor on" aria-label={`${lead.name} ${column.label}`} defaultValue={(lead[column.key as keyof Lead] as string) || ''}
        onChange={e => { if (commit(e.target.value)) move(at.r, at.c); }} onBlur={() => { if (document.hasFocus()) setEditing(null); }}>
        {column.options!(lead, ctx).map(o => <option key={o.value} value={o.value}>{o.label || '비움'}</option>)}
      </select>
    ) : (
      <input key={`${lead.id}-${column.key}-${editing?.picker ? 'open' : 'type'}`} ref={el => { input.current = el; }} className={`rc-editor ${editing ? 'on' : ''}`} aria-label={`${lead.name} ${column.label}: ${column.text(lead) || '비어 있음'}`}
        type={editing?.picker && column.kind === 'date' ? 'date' : 'text'} defaultValue={editing?.picker ? column.text(lead) : ''} autoComplete="off" inputMode={editing ? undefined : 'none'}
        onCompositionStart={() => { if (!editing && column.kind !== 'select' && isEditable(column, lead)) setEditing({ picker: false }); }}
        onInput={e => { if (editing) return; if (column.kind !== 'select' && isEditable(column, lead)) setEditing({ picker: false }); else e.currentTarget.value = ''; }}
        onBlur={e => { if (editingRef.current && document.hasFocus() && commit(e.currentTarget.value)) setEditing(null); }} />
    ));

  const count = (key: string) => leads.filter(l => TABS.find(t => t.key === key)!.match(l, today)).length;
  const owners = [...new Set(leads.flatMap(l => l.owner || []))].sort();

  return (
    <div className="ctrl-page rc-page" data-no-universal-filter data-no-action-modal>
      <PageHeader title="렌트카 디비" description="하우투카에서 들어온 상담 신청이에요. 칸을 고치면 바로 저장돼요."
        action={<a className="btn secondary" href="https://car.howtom.co.kr" target="_blank" rel="noopener noreferrer">하우투카 열기</a>} />

      {data && <SitePanel data={data} setData={setData} onBusy={() => { writes.current++; }} />}

      <section className="card rc-sheet">
        <div className="rc-tools">
          <div className="rc-tabs">{TABS.map(t => <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => { setTab(t.key); setReorder(n => n + 1); }}>{t.label} <b>{count(t.key)}</b></button>)}</div>
          <div className="rc-find">
            <input type="search" aria-label="신청 검색" placeholder="이름, 번호, 차종 검색" value={query} onChange={e => setQuery(e.target.value)} />
            <select aria-label="담당자로 거르기" value={owner} onChange={e => setOwner(e.target.value)}>
              <option value="">담당자 전체</option><option value="-">담당자 없음</option>{owners.map(o => <option key={o}>{o}</option>)}
            </select>
            <button type="button" className="btn secondary" onClick={() => setAdding(v => !v)} aria-expanded={adding}>신청 추가</button>
            <button type="button" className="btn secondary" onClick={download} disabled={!rows.length}>CSV 받기</button>
            <button type="button" className="btn secondary" onClick={() => void refresh()}>새로고침</button>
          </div>
        </div>
        {adding && <AddLead onAdded={l => { writes.current++; setData(d => d && { ...d, leads: [l, ...d.leads] }); setAdding(false); showToast('신청을 추가했어요.'); }} />}
        {chosen.length > 0 && data && (
          <div className="rc-bulk"><b>{chosen.length}건 선택</b>
            {(['stage', 'owner', 'status'] as const).map(key => { const col = COLUMNS.find(c => c.key === key)!; return (
              <select key={key} aria-label={`고른 신청의 ${col.label} 바꾸기`} value="" onChange={e => { const patch = col.parse!(e.target.value, chosen[0], ctx); if (patch) setAll(patch); }}>
                <option value="">{col.label} 바꾸기</option>{col.options!(chosen[0], ctx).filter(o => o.value).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>); })}
            <button type="button" className="btn secondary" onClick={() => void copyForPartner()}>업체에 보낼 내용 복사</button>
            <button type="button" className="btn secondary rc-danger" onClick={() => void remove()}>삭제</button>
            <button type="button" className="btn secondary" onClick={() => setChecked(new Set())}>선택 풀기</button>
          </div>
        )}
        {error && <ControlEmpty>{error}</ControlEmpty>}
        {!data && !error && <ControlEmpty>불러오는 중...</ControlEmpty>}
        {data && !rows.length && <ControlEmpty>{leads.length ? '조건에 맞는 신청이 없어요.' : '아직 들어온 신청이 없어요.'}</ControlEmpty>}
        {rows.length > 0 && (
          <div className="rc-grid" ref={grid} onKeyDown={onKeyDown} onCopy={onCopy} onPaste={onPaste}>
            <table style={{ width: 40 + COLUMNS.reduce((a, c) => a + c.width, 0) }}>
              <colgroup><col style={{ width: 40 }} />{COLUMNS.map(c => <col key={c.key} style={{ width: c.width }} />)}</colgroup>
              <thead><tr>
                <th className="rc-pick"><label><input type="checkbox" aria-label="보이는 신청 모두 선택" checked={chosen.length === rows.length} onChange={() => setChecked(chosen.length === rows.length ? new Set() : new Set(rows.map(l => l.id)))} /></label></th>
                {COLUMNS.map((c, i) => (
                  <th key={c.key} className={i === 0 ? 'rc-name' : undefined} aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                    <button type="button" onClick={() => setSort(s => ({ key: c.key, desc: s.key === c.key ? !s.desc : false }))}>{c.label}{sort.key === c.key ? (sort.desc ? ' ↓' : ' ↑') : ''}</button>
                  </th>
                ))}
              </tr></thead>
              <tbody>{rows.map((l, r) => {
                const inRange = r >= range.r1 && r <= range.r2; const here = r === at.r;
                return <Row key={l.id} lead={l} r={r} today={today} checked={checked.has(l.id)} from={inRange ? range.c1 : -1} to={inRange ? range.c2 : -1} active={here ? at.c : -1} onCell={onCell} onCheck={onCheck} editor={here ? editor : null} />;
              })}</tbody>
            </table>
          </div>
        )}
        <p className="rc-help"><span role="status">{saving ? '저장하는 중...' : `${rows.length.toLocaleString('ko-KR')}건`}</span> 고른 칸을 한 번 더 누르거나 Enter를 누르면 고쳐요. 엑셀처럼 복사(Ctrl+C), 붙여넣기(Ctrl+V), 아래로 채우기(Ctrl+D), 되돌리기(Ctrl+Z)를 쓸 수 있어요. 회색 칸은 고칠 수 없어요. 최근 1,000건을 보여주고, 이름과 연락처는 신청한 지 3개월이 지나면 지워져요.</p>
      </section>
    </div>
  );
}

/** 하우투카 사이트의 신청 받기와 제휴 업체 */
function SitePanel({ data, setData, onBusy }: { data: Data; setData: React.Dispatch<React.SetStateAction<Data | null>>; onBusy: () => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const { site, partners } = data;
  const run = async (work: () => Promise<void>) => { setBusy(true); try { await work(); onBusy(); } catch (e) { showToast(errMsg(e), 'error'); } finally { setBusy(false); } };
  const toggleSite = () => {
    if (!site.paused && !window.confirm('하우투카에서 상담 신청을 받지 않을까요? 사이트 화면은 그대로 보이고 신청만 막혀요.')) return;
    void run(async () => { const next = await apiFetch<Site>('/rentcar/site', json('PATCH', { paused: !site.paused })); setData(d => d && { ...d, site: next }); showToast(next.paused ? '신청 받기를 껐어요.' : '신청 받기를 켰어요.'); });
  };
  const addPartner = () => run(async () => { const p = await apiFetch<Partner>('/rentcar/partners', json('POST', { name })); setData(d => d && { ...d, partners: [...d.partners, p] }); setName(''); showToast('업체를 등록했어요.'); });
  const togglePartner = (p: Partner) => run(async () => { const next = await apiFetch<Partner>(`/rentcar/partners/${p.id}`, json('PATCH', { active: !p.active })); setData(d => d && { ...d, partners: d.partners.map(x => (x.id === p.id ? next : x)) }); });
  return (
    <ControlPanel title="하우투카 사이트" description="켜 둔 제휴 업체 이름이 사이트의 정보 제공 동의 문구에 그대로 나와요. 켜 둔 업체가 없으면 하우투엠이 직접 상담하는 신청으로 받고, 그 신청은 업체에 배정할 수 없어요.">
      <div className="rc-site">
        <div><span>상담 신청</span><ControlStatus tone={site.paused ? 'warning' : 'success'}>{site.paused ? '받지 않음' : '받는 중'}</ControlStatus>
          <button type="button" className="btn secondary" disabled={busy} onClick={toggleSite}>{site.paused ? '신청 받기 켜기' : '신청 받기 끄기'}</button></div>
        <div><span>제휴 업체</span>
          {partners.map(p => <label key={p.id} className="rc-partner"><input type="checkbox" checked={p.active} disabled={busy} onChange={() => void togglePartner(p)} />{p.name}</label>)}
          <form onSubmit={e => { e.preventDefault(); void addPartner(); }}>
            <input aria-label="새 업체 이름" placeholder="정확한 사업자 이름" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
            <button type="submit" className="btn secondary" disabled={busy || !name.trim()}>업체 등록</button>
          </form></div>
      </div>
    </ControlPanel>
  );
}

/** 전화 등으로 받은 신청을 직접 추가 */
function AddLead({ onAdded }: { onAdded: (l: Lead) => void }) {
  const [form, setForm] = useState({ name: '', phone: '', car: '', memo: '' });
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof form, label: string, placeholder = '') => (
    <label>{label}<input value={form[key]} placeholder={placeholder} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} /></label>
  );
  const submit = async () => {
    setBusy(true);
    try { onAdded(await apiFetch<Lead>('/rentcar/leads', json('POST', form))); } catch (e) { showToast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <form className="rc-add" onSubmit={e => { e.preventDefault(); void submit(); }}>
      {field('name', '이름')}{field('phone', '연락처', '010-0000-0000')}{field('car', '차량', '예: BMW X3')}{field('memo', '메모')}
      <button type="submit" className="btn primary" disabled={busy || !form.name.trim() || !form.phone.trim() || !form.car.trim()}>추가</button>
      <small>고객에게 개인정보를 받아도 된다는 동의를 얻은 신청만 추가해 주세요.</small>
    </form>
  );
}
