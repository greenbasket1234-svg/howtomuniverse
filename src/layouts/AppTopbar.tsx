import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, ExternalLink, Search } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { findUniverseMenuLocation, HQ_GROUP_KEY, HQ_NAME, isHqGroupKey } from '../data/universeMenu';
import { useVisibleMenuGroups } from './useVisibleMenuGroups';
import { OptionalTopFilterBar } from './OptionalTopFilterBar';
import { AppSwitcher } from './AppSwitcher';
import { ChatTopbarButton } from '../features/chat/ChatTopbarButton';

type SearchEntry = { key: string; label: string; context: string; path: string; external?: boolean };

const cleanLabel = (label: string) => label.replace(/\s*↗\s*$/, '');

/** 메뉴 이름으로 화면을 바로 찾아 이동하는 검색창입니다(Ctrl+K / ⌘K). */
function MenuSearch() {
  const groups = useVisibleMenuGroups();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);

  const entries = useMemo<SearchEntry[]>(() => {
    const list: SearchEntry[] = [];
    const seen = new Set<string>();
    for (const group of groups) {
      // HQ 화면은 새 이름으로도, 예전 이름(회사 업무)으로도 찾을 수 있게 둘 다 적어요.
      // 서비스(하우투카·HOWTO PLAY·그린바스켓)도 HQ 아래에 있어서 'HOWTOM HQ · 하우투카'처럼 적어요.
      const groupLabel = isHqGroupKey(group.key) ? `${HQ_NAME} · ${group.label}` : group.label;
      for (const item of group.items) {
        const itemLabel = cleanLabel(item.label);
        if (!seen.has(item.path)) {
          seen.add(item.path);
          list.push({ key: `${group.key}:${item.key}`, label: itemLabel, context: groupLabel, path: item.path, external: item.external });
        }
        for (const tab of item.tabs ?? []) {
          if (seen.has(tab.path)) continue;
          seen.add(tab.path);
          list.push({ key: `${group.key}:${item.key}:${tab.key}`, label: tab.label, context: `${groupLabel} · ${itemLabel}`, path: tab.path });
        }
      }
    }
    return list;
  }, [groups]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, '');
    if (!q) return [];
    return entries
      .filter(entry => `${entry.label}${entry.context}`.toLowerCase().replace(/\s+/g, '').includes(q))
      .slice(0, 8);
  }, [entries, query]);

  useEffect(() => { setCursor(0); }, [query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (entry: SearchEntry) => {
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
    if (entry.external) window.open(entry.path, '_blank', 'noopener,noreferrer');
    else navigate(entry.path);
  };

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="hx-search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <Search size={15} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        placeholder="메뉴 검색"
        aria-label="메뉴 검색"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls="hx-search-results"
        aria-autocomplete="list"
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(c + 1, results.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => Math.max(c - 1, 0)); }
          else if (e.key === 'Enter' && results[cursor]) { e.preventDefault(); go(results[cursor]); }
          else if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur(); }
        }}
      />
      {!query && <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>}
      {open && query.trim() && (
        <ul className="hx-search-results" id="hx-search-results" role="listbox">
          {results.length === 0 && <li className="hx-search-empty">일치하는 메뉴가 없습니다</li>}
          {results.map((entry, index) => (
            <li key={entry.key} role="option" aria-selected={index === cursor}>
              <button
                type="button"
                className={index === cursor ? 'is-active' : ''}
                onMouseEnter={() => setCursor(index)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(entry)}
              >
                <span className="hx-search-label">{entry.label}</span>
                <span className="hx-search-context">{entry.context}</span>
                {entry.external && <ExternalLink size={13} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 화면 위치(대메뉴 / 메뉴)를 보여주는 상단 경로 표시입니다. */
function Breadcrumb() {
  const { pathname } = useLocation();
  const location = findUniverseMenuLocation(pathname);
  if (pathname === '/home' || !location) {
    return <nav className="hx-crumbs" aria-label="현재 위치"><strong>{pathname === '/home' ? '홈' : 'HOWTOM 유니버스'}</strong></nav>;
  }
  return (
    <nav className="hx-crumbs" aria-label="현재 위치">
      {/* HQ에서는 바로 왼쪽 앱 전환 버튼에 이름이 있어서 되풀이하지 않아요 */}
      {location.group.key !== HQ_GROUP_KEY && <><span>{location.group.label}</span><ChevronRight size={14} aria-hidden="true" /></>}
      {location.item.external
        ? <strong>{cleanLabel(location.item.label)}</strong>
        : <Link to={location.item.path} aria-current="page"><strong>{cleanLabel(location.item.label)}</strong></Link>}
    </nav>
  );
}

/** 모든 화면 위에 붙는 상단 바: 앱 전환 · 현재 위치 · 광고주 필터 · 메뉴 검색 */
export function AppTopbar() {
  return (
    <header className="hx-topbar">
      <AppSwitcher />
      <Breadcrumb />
      <div className="hx-topbar-actions">
        <OptionalTopFilterBar />
        <MenuSearch />
        <ChatTopbarButton />
      </div>
    </header>
  );
}
