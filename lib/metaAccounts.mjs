/**
 * 광고주 한 곳에 Meta 광고계정을 여러 개 연결하기(2026-12-17, 서울우리아이치과처럼 계정이 둘인 광고주).
 *
 * 저장 방식
 *  - media_accounts는 광고주·매체마다 한 행입니다(UNIQUE(advertiser_id, channel)). 이 행은 그대로 두고,
 *    첫 번째 계정은 예전처럼 account_id에, 두 번째부터는 extra_account_ids(TEXT[])에 넣습니다.
 *    그래서 계정이 하나인 기존 광고주는 아무것도 바뀌지 않습니다(extra_account_ids = '{}').
 *  - 동기화는 연결된 계정을 전부 읽어서, 계정 레벨 일별 성과는 날짜별로 더해 한 행으로 저장하고
 *    캠페인·소재 행은 그대로 합칩니다(Meta 캠페인·소재 ID는 계정이 달라도 겹치지 않습니다).
 *    그래서 홈·보고서·시트 데일리 보고처럼 daily_metrics를 읽는 화면은 자동으로 두 계정 합계를 봅니다.
 */

/** 한 광고주에 붙일 수 있는 Meta 광고계정 수(실수로 수십 개를 붙여 동기화가 끝나지 않는 일을 막습니다). */
export const MAX_META_ACCOUNTS_PER_ADVERTISER = 10;

/** 'act_123' → '123' (비교용) */
export function bareMetaAccountId(value) {
  return String(value ?? '').trim().replace(/^act_/i, '');
}

/**
 * 화면·요청에서 받은 계정 ID 목록을 정리합니다: 공백 제거, 숫자 계정만, act_ 유무가 달라도 같은 계정은 하나로,
 * 처음 나온 순서 유지, 최대 MAX_META_ACCOUNTS_PER_ADVERTISER개. 저장값은 act_ 없는 숫자로 통일합니다
 * (Meta 목록 API의 account_id 형식, 기존 저장값과 같음).
 */
export function normalizeMetaAccountIdList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const bare = bareMetaAccountId(raw);
    if (!/^\d{3,25}$/.test(bare) || seen.has(bare)) continue;
    seen.add(bare);
    out.push(bare);
    if (out.length >= MAX_META_ACCOUNTS_PER_ADVERTISER) break;
  }
  return out;
}

/** media_accounts 한 행(account_id + extra_account_ids)에서 연결된 계정 ID 전부. 첫 번째가 대표 계정입니다. */
export function accountIdsOfRow(row) {
  if (!row) return [];
  const all = [row.account_id, ...(Array.isArray(row.extra_account_ids) ? row.extra_account_ids : [])];
  const out = [];
  const seen = new Set();
  for (const raw of all) {
    const value = String(raw ?? '').trim();
    const bare = bareMetaAccountId(value);
    if (!bare || seen.has(bare)) continue;
    seen.add(bare);
    out.push(value);
  }
  return out;
}

/** 저장할 값: 목록 → { account_id, extra_account_ids } */
export function splitAccountIds(ids) {
  const list = Array.isArray(ids) ? ids : [];
  return { account_id: list[0] || null, extra_account_ids: list.slice(1) };
}

/**
 * 계정별 계정 레벨 일별 행을 날짜별로 더합니다. date 외의 숫자 칸은 전부 더하고, 숫자가 아닌 칸은
 * 처음 값을 둡니다. 결과는 날짜순입니다.
 * @param {Array<Array<Record<string, unknown>>>} rowLists 계정마다 metaFetchInsights 결과
 */
export function mergeDailyRowsByDate(rowLists) {
  const byDate = new Map();
  for (const rows of Array.isArray(rowLists) ? rowLists : []) {
    for (const row of Array.isArray(rows) ? rows : []) {
      const date = String(row?.date || '').slice(0, 10);
      if (!date) continue;
      const cur = byDate.get(date);
      if (!cur) { byDate.set(date, { ...row, date }); continue; }
      for (const [key, value] of Object.entries(row)) {
        if (key === 'date') continue;
        if (typeof value === 'number' && Number.isFinite(value)) cur[key] = (Number(cur[key]) || 0) + value;
        else if (cur[key] === undefined) cur[key] = value;
      }
    }
  }
  return [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/**
 * 계정이 여러 개인 광고주의 캠페인 목록에서 계정을 구분하는 짧은 이름.
 * 계정이 하나면 예전처럼 "광고주 Meta", 여러 개면 "광고주 Meta · 계정명(끝 4자리)".
 */
export function metaAccountLabel({ advertiserName, accountId, accountName, multiple }) {
  const base = `${advertiserName || ''} Meta`.trim();
  if (!multiple) return base;
  const bare = bareMetaAccountId(accountId);
  const tail = bare.slice(-4);
  const name = String(accountName || '').trim();
  return `${base} · ${name ? `${name} (${tail})` : `계정 …${tail}`}`;
}

/** 동기화 실패 메시지에 어느 계정인지 붙입니다. */
export function accountFailureMessage(accountId, error) {
  const message = error instanceof Error ? error.message : String(error ?? '알 수 없는 오류');
  return `광고계정 ${bareMetaAccountId(accountId)}: ${message}`;
}
