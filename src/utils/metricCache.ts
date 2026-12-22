/**
 * 자주 바뀌지 않는 성과 응답(키워드)을 잠깐 기억해 두는 메모리 보관함입니다.
 * 키워드 성과는 하루 한 번 수집되는데 응답이 커서(수 MB), 홈에 들어올 때마다 다시 읽지 않게 합니다.
 * 로그인 사용자마다 보이는 광고주가 다르므로 로그인한 사람이 바뀌면 전부 버립니다(토큰은 1분마다 갱신되므로 기준으로 쓰지 않습니다). 브라우저를 새로고침해도 비워집니다.
 */
export const KEYWORD_CACHE_MS = 60 * 60_000;

const store = new Map<string, { at: number; value: unknown }>();
let owner = '';

function claimFor(userId: string) {
  if (owner !== userId) { store.clear(); owner = userId; }
}

export function readMetricCache<T>(userId: string, key: string, maxAgeMs: number, now = Date.now()): T | null {
  claimFor(userId);
  const hit = store.get(key);
  if (!hit) return null;
  if (now - hit.at >= maxAgeMs) { store.delete(key); return null; }
  return hit.value as T;
}

export function writeMetricCache(userId: string, key: string, value: unknown, now = Date.now()) {
  claimFor(userId);
  store.delete(key);
  store.set(key, { at: now, value });
  // 기간을 여러 번 바꿔도 메모리가 계속 늘지 않도록 최근 3개만 둡니다.
  while (store.size > 3) store.delete(store.keys().next().value as string);
}

export function clearMetricCache() {
  store.clear();
}

/** 지금 로그인한 사용자의 ID. 알 수 없으면 빈 문자열이고, 이때는 기억해 두지 않습니다. */
export function metricCacheUserId(): string {
  try { return String(JSON.parse(localStorage.getItem('acc_user') || '{}')?.id || ''); } catch { return ''; }
}
