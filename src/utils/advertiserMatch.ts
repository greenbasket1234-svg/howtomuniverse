/**
 * 광고주 필터 부분 검색 유틸리티
 *
 * 이전에는 페이지마다 `row.advertiser === filterValue` 처럼
 * "정확히 일치"하는 조건으로 필터링하는 곳이 많았습니다.
 * 상단 검색창에 "서울"만 입력해도 "광고주명"가 걸러지는 게
 * 사용자에게 자연스러운 동작이므로, 부분 검색(포함) 기준으로 통일합니다.
 *
 * 광고주를 "선택"(드롭다운 등)하는 경우는 정확히 일치가 맞으므로
 * 그 경우엔 그대로 두고, "검색 입력값으로 필터링"하는 로직에서는
 * 이 함수를 사용합니다.
 */
export function normalizeAdvertiserName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

/** name(행의 광고주명)이 filterValue(검색어)에 부분 일치하는지 확인합니다. */
export function matchesAdvertiserFilter(name: string | undefined | null, filterValue: string): boolean {
  if (!filterValue.trim()) return true; // 필터가 비어 있으면 전체 표시
  if (!name) return false;
  return normalizeAdvertiserName(name).includes(normalizeAdvertiserName(filterValue));
}

/** 배열을 광고주 필터 기준으로 걸러줍니다. getName으로 각 항목의 광고주명을 뽑아냅니다. */
export function filterByAdvertiser<T>(
  items: T[],
  filterValue: string,
  getName: (item: T) => string | undefined | null,
): T[] {
  if (!filterValue.trim()) return items;
  return items.filter(item => matchesAdvertiserFilter(getName(item), filterValue));
}

/**
 * 상단 광고주 필터 값에 해당하는 광고주 한 곳을 고릅니다.
 * 이름이 정확히 같은 광고주가 있으면 그곳, 없으면 이름에 필터 값이 들어간 광고주가 딱 한 곳일 때만 그곳을 돌려줍니다.
 */
export function advertiserForFilter<T extends { name: string }>(advertisers: T[], filterValue: string): T | null {
  const q = normalizeAdvertiserName(filterValue);
  if (!q) return null;
  const exact = advertisers.find(a => normalizeAdvertiserName(a.name) === q);
  if (exact) return exact;
  const partial = advertisers.filter(a => normalizeAdvertiserName(a.name).includes(q));
  return partial.length === 1 ? partial[0] : null;
}
