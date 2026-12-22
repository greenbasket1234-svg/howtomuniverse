// 홈·캠페인 관리의 "오늘" 숫자를 가볍게 최신으로 유지하는 규칙 모음(2026-12-17).
// - 서버가 30분마다(8시~23시대, 매시 20분·50분) 모든 광고주의 "오늘 하루 · 계정+캠페인" 성과만
//   매체에서 받아 덮어씁니다. 소재·키워드까지 받는 3일치 전체 동기화는 그대로 하루 2번(9시·18시)입니다.
// - 20분·50분은 다른 예약 작업(정각 전체 동기화, 5·35분 비즈머니, 10·40분 리드 시트)과 겹치지 않게 고른 시각입니다.
// - 홈의 "새로고침" 버튼은 같은 오늘치 동기화를 광고주별로 5분에 한 번만 돌립니다.

export const TODAY_SYNC_MINUTES = [20, 50];
export const TODAY_SYNC_FIRST_HOUR_KST = 8;
export const TODAY_SYNC_LAST_HOUR_KST = 23;
export const TODAY_SYNC_COOLDOWN_MS = 5 * 60_000;

/** 한국시간 hour:minute가 자동 오늘치 동기화 시각이면 true. */
export function isTodaySyncSlot(hour, minute) {
  const h = Number(hour), m = Number(minute);
  return Number.isInteger(h) && Number.isInteger(m)
    && h >= TODAY_SYNC_FIRST_HOUR_KST && h <= TODAY_SYNC_LAST_HOUR_KST
    && TODAY_SYNC_MINUTES.includes(m);
}

/**
 * 자동 전체 동기화(9시·18시)에서 계정 하나를 기다려 주는 최대 시간.
 * 네이버 큰 계정(예: 키워드 5만 개, 광고그룹 300개)은 3일치 수집에 4~5분이 걸려서,
 * 예전 3분 제한에 걸려 "실패"로 기록되고 끝나지도 않은 채 다음 네이버 계정이 겹쳐 시작됐습니다.
 * 겹치면 네이버가 요청 수 초과(429)를 돌려줘서 더 느려지므로, 네이버는 10분까지 기다립니다.
 */
export function scheduledSyncTimeoutMs(channel) {
  return channel === 'naver' ? 600_000 : 180_000;
}

/** 새로고침 버튼 쿨다운: 마지막 실행 후 남은 밀리초(0이면 바로 가능). */
export function cooldownRemainingMs(lastRunAtMs, nowMs = Date.now(), cooldownMs = TODAY_SYNC_COOLDOWN_MS) {
  if (!Number.isFinite(lastRunAtMs)) return 0;
  return Math.max(0, lastRunAtMs + cooldownMs - nowMs);
}

/**
 * 네이버 키워드 성과를 오늘(한국 시간 0시 이후) 이미 저장했는지 확인하는 쿼리입니다. $1 tenant, $2 광고주.
 * 자동 동기화는 최근 3일치를 받으므로 최근 날짜 행만 보면 됩니다(인덱스: advertiser_id, date).
 */
export const NAVER_KEYWORDS_COLLECTED_TODAY_SQL = `SELECT 1 FROM keyword_daily_metrics
  WHERE tenant_id=$1 AND advertiser_id=$2 AND channel='naver'
    AND date >= (now() AT TIME ZONE 'Asia/Seoul')::date - 3
    AND updated_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'
  LIMIT 1`;
