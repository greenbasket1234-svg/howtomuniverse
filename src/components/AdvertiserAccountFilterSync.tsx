import { useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { singleAdvertiserIdOf, useOwnAdvertiser } from '../hooks/useOwnAdvertiser';

/**
 * 볼 수 있는 광고주가 1곳뿐인 계정(광고주 포털 계정, 담당 광고주가 1곳인 팀원 계정)으로
 * 로그인하면 전역 광고주 선택(홈 배너·상단 바)을 "전체 보기" 대신 그 광고주로 자동 지정합니다.
 * 그런 계정에서 로그아웃하면 자동으로 넣었던 값을 지워서, 같은 브라우저로 다른 직원이
 * 로그인했을 때 그 광고주로 걸러진 채 시작하지 않게 합니다.
 */
function SyncForSingleAdvertiser() {
  const [advertisers] = useAdvertisers();
  const own = useOwnAdvertiser(advertisers);
  const { filterValue, setFilter } = useAdvertiserFilter();
  useEffect(() => {
    if (own && filterValue !== own.name) setFilter(own.name);
  }, [own, filterValue, setFilter]);
  return null;
}

export function AdvertiserAccountFilterSync() {
  const { user } = useAuth();
  const { clearFilter } = useAdvertiserFilter();
  const singleId = singleAdvertiserIdOf(user);
  const prevSingleId = useRef<string | null>(null);
  useEffect(() => {
    if (prevSingleId.current && prevSingleId.current !== singleId) clearFilter();
    prevSingleId.current = singleId;
  }, [singleId, clearFilter]);
  return singleId ? <SyncForSingleAdvertiser /> : null;
}
