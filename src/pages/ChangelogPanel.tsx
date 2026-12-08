import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { ControlEmpty, ControlPanel } from '../control/ControlUi';
import { CHANGELOG_TYPES, changelogEntries, type ChangelogType } from '../data/changelog';
import '../styles/changelog.css';

const TYPE_CLASS: Record<ChangelogType, string> = { 추가: 'add', 변경: 'change', 개선: 'improve', 수정: 'fix' };
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function formatDate(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return `${y}년 ${m}월 ${d}일 (${WEEKDAYS[day]})`;
}

/** 설정 > 시스템 > 업데이트 기록. 데이터는 src/data/changelog.ts에 쌓습니다. */
export function ChangelogPanel() {
  const [type, setType] = useState<ChangelogType | 'all'>('all');
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = changelogEntries
      .filter(entry => type === 'all' || entry.type === type)
      .filter(entry => !q || [entry.title, entry.area, ...entry.details].some(text => text.toLowerCase().includes(q)))
      .sort((a, b) => `${b.date} ${b.time ?? ''}`.localeCompare(`${a.date} ${a.time ?? ''}`));
    const byDate = new Map<string, typeof rows>();
    rows.forEach(row => byDate.set(row.date, [...(byDate.get(row.date) ?? []), row]));
    return [...byDate.entries()];
  }, [type, query]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: changelogEntries.length };
    changelogEntries.forEach(entry => { map[entry.type] = (map[entry.type] ?? 0) + 1; });
    return map;
  }, []);

  return (
    <ControlPanel title="업데이트 기록" description="기능이 추가되거나 바뀔 때마다 날짜별로 쌓이는 변경 내역입니다.">
      <div className="clog-toolbar">
        <div className="clog-filters" role="tablist">
          {(['all', ...CHANGELOG_TYPES] as const).map(key => (
            <button key={key} type="button" role="tab" aria-selected={type === key} className={`clog-chip ${type === key ? 'active' : ''}`} onClick={() => setType(key)}>
              {key === 'all' ? '전체' : key}<span>{counts[key] ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="clog-search">
          <Search size={15} aria-hidden />
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="기록 검색" />
        </label>
      </div>
      {!groups.length && <ControlEmpty>조건에 맞는 기록이 없습니다.</ControlEmpty>}
      <div className="clog-timeline">
        {groups.map(([date, rows]) => (
          <section key={date} className="clog-day">
            <h4 className="clog-date">{formatDate(date)}</h4>
            <ol className="clog-list">
              {rows.map(entry => (
                <li key={entry.id} className="clog-item">
                  <div className="clog-item-head">
                    <span className={`clog-type ${TYPE_CLASS[entry.type]}`}>{entry.type}</span>
                    <strong>{entry.title}</strong>
                    <span className="clog-meta">{entry.area}{entry.time ? ` · ${entry.time}` : ''}</span>
                  </div>
                  <ul className="clog-details">
                    {entry.details.map(text => <li key={text}>{text}</li>)}
                  </ul>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </ControlPanel>
  );
}
