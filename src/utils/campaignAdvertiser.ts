import type { Campaign } from '../types/operations';
import { matchesAdvertiserFilter } from './advertiserMatch';

/** 이 캠페인을 가진 광고주 ID 전부(서버가 중복을 한 줄로 합칠 때 sharedAdvertiserIds에 나머지를 담아 줍니다). */
export function campaignAdvertiserIds(row: Pick<Campaign, 'advertiserId' | 'sharedAdvertiserIds'>): string[] {
  const ids = [String(row.advertiserId ?? ''), ...(row.sharedAdvertiserIds || []).map(String)].filter(Boolean);
  return [...new Set(ids)];
}

/**
 * 상단 광고주 검색으로 캠페인 목록을 거릅니다.
 * 같은 광고계정이 광고주 여러 곳에 연결돼 있으면, 검색한 광고주 쪽으로 행을 바꿔서 남깁니다
 * (ON/OFF·예산·동기화가 그 광고주 기준으로 동작하도록).
 */
export function scopeCampaignsToAdvertiserFilter<T extends Campaign>(
  rows: T[],
  nameOf: (advertiserId: string) => string | undefined,
  filterValue: string,
): T[] {
  if (!filterValue.trim()) return rows;
  const out: T[] = [];
  for (const row of rows) {
    const matchId = campaignAdvertiserIds(row).find(id => matchesAdvertiserFilter(nameOf(id), filterValue));
    if (!matchId) continue;
    if (matchId === String(row.advertiserId)) { out.push(row); continue; }
    const oldName = nameOf(String(row.advertiserId)) || '';
    const newName = nameOf(matchId) || '';
    const accountName = oldName && row.accountName?.startsWith(oldName) ? `${newName}${row.accountName.slice(oldName.length)}` : row.accountName;
    out.push({ ...row, advertiserId: matchId, accountName });
  }
  return out;
}
