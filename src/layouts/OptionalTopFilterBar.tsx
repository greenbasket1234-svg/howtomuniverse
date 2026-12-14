import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { shouldShowFilterBar } from '../data/sidebarMenuItems';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { useAuth } from '../context/AuthContext';
import { useOwnAdvertiser } from '../hooks/useOwnAdvertiser';

export function OptionalTopFilterBar() {
  const { pathname }                        = useLocation();
  const [advertisers]                       = useAdvertisers();
  const { filterValue, setFilter, clearFilter } = useAdvertiserFilter();
  const { isAdmin }                         = useAuth();
  const ownAdvertiser                       = useOwnAdvertiser(advertisers);

  const knownAdvertisers = useMemo(
    () => advertisers.map(a => a.name).sort((a, b) => a.localeCompare(b, 'ko')),
    [advertisers],
  );

  if (!shouldShowFilterBar(pathname)) return null;

  // 볼 수 있는 광고주가 1곳뿐인 계정(광고주 계정·담당 1곳 팀원): 그 광고주만 선택된 상태로 보여줍니다("전체 보기" 없음).
  if (ownAdvertiser) {
    return (
      <div className="global-advertiser-filter">
        <div className="global-advertiser-filter-main">
          <select className="global-advertiser-select advertiser-select-locked" value={ownAdvertiser.name} disabled title="이 계정은 이 광고주만 볼 수 있습니다">
            <option value={ownAdvertiser.name}>{ownAdvertiser.name}</option>
          </select>
        </div>
      </div>
    );
  }

  // 비어드민(담당 광고주가 정해진 직원): 전체 보기 + 담당 광고주 목록 드롭다운
  if (!isAdmin) {
    return (
      <div className="global-advertiser-filter">
        <div className="global-advertiser-filter-main">
          <select
            className="global-advertiser-select"
            value={knownAdvertisers.includes(filterValue) ? filterValue : ''}
            onChange={e => setFilter(e.target.value)}
          >
            <option value="">전체 보기</option>
            {knownAdvertisers.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      </div>
    );
  }

  return (
    <div className="global-advertiser-filter">
      <div className="global-advertiser-filter-main">
        <div className="global-advertiser-search">
          <Search size={16} />
          <input
            placeholder="광고주 이름 검색"
            list="global-advertiser-options"
            value={filterValue}
            onChange={e => setFilter(e.target.value)}
          />
          {filterValue && (
            <button
              type="button"
              className="global-filter-clear"
              onClick={clearFilter}
              aria-label="광고주 필터 해제"
            >
              <X size={14} />
            </button>
          )}
          <datalist id="global-advertiser-options">
            {knownAdvertisers.map(name => <option key={name} value={name} />)}
          </datalist>
        </div>

        <select
          className="global-advertiser-select"
          value={knownAdvertisers.includes(filterValue) ? filterValue : ''}
          onChange={e => setFilter(e.target.value)}
        >
          <option value="">광고주 목록</option>
          {knownAdvertisers.map(name => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      </div>

    </div>
  );
}
