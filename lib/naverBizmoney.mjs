// 네이버 검색광고 비즈머니 감시 - 잔액이 0원이 되면(광고가 더 노출되지 않음) 처리 기록에 남깁니다.
// 서버(server.mjs)가 30분마다 연결된 네이버 계정마다 GET /billing/bizmoney를 부르고,
// 직전 상태와 비교해 "바뀐 순간"에만 기록합니다(같은 0원을 30분마다 반복해 남기지 않음).

export const NAVER_BIZMONEY_RUN_TYPE = 'naver_bizmoney';
export const NAVER_BIZMONEY_RULE_NAME = '네이버 비즈머니';

/** 30분마다, 정각 동기화(9시·18시 0분)와 겹치지 않게 5분·35분에 확인합니다. */
export const BIZMONEY_CHECK_MINUTES = [5, 35];

const toInt = (v) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

/** 네이버 응답 { bizmoney, budgetLock, refundLock, customerId }를 정리합니다. 잔액을 읽을 수 없으면 null. */
export function parseBizmoneyResponse(data) {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') return null;
  const balance = toInt(row.bizmoney);
  if (balance === null) return null;
  return { balance, budgetLock: Boolean(row.budgetLock), refundLock: Boolean(row.refundLock) };
}

/** 잔액이 0원 이하면 "비즈머니 없음"입니다. */
export function isBizmoneyEmpty(balance) {
  return toInt(balance) !== null && toInt(balance) <= 0;
}

/**
 * 직전 상태(prev: { exhausted } 또는 null=처음 확인)와 이번 잔액을 비교합니다.
 * - 'exhausted': 이번에 처음 0원이 됨(처음 확인했는데 이미 0원인 경우 포함) → 기록
 * - 'recovered': 0원이었다가 충전됨 → 기록
 * - 'none': 바뀐 것 없음 → 기록 안 함
 */
export function bizmoneyTransition(prev, balance) {
  const empty = isBizmoneyEmpty(balance);
  const wasEmpty = Boolean(prev?.exhausted);
  if (empty && !wasEmpty) return 'exhausted';
  if (!empty && wasEmpty) return 'recovered';
  return 'none';
}

const won = (n) => `₩${Math.round(Number(n) || 0).toLocaleString('ko-KR')}`;

/** 처리 기록(automation_runs)에 넣을 한 줄 */
export function bizmoneyRunRecord({ event, balance, advertiserName, accountId }) {
  const name = String(advertiserName || '광고주').slice(0, 120);
  if (event === 'exhausted') {
    return {
      status: 'failed',
      ruleName: `${NAVER_BIZMONEY_RULE_NAME} · ${name}`,
      error: `네이버 비즈머니 잔액이 ${won(balance)}이라 광고가 노출되지 않아요. 비즈머니를 충전해야 해요.`,
      result: { event: 'exhausted', balance: toInt(balance), accountId: accountId || null, advertiserName: name },
    };
  }
  return {
    status: 'success',
    ruleName: `${NAVER_BIZMONEY_RULE_NAME} · ${name}`,
    error: null,
    result: { event: 'recovered', balance: toInt(balance), accountId: accountId || null, advertiserName: name },
  };
}

/** 연결된 네이버 계정 목록(자격 증명은 server.mjs에서 복호화) */
export const NAVER_BIZMONEY_ACCOUNTS_SQL = `
  SELECT m.tenant_id::text AS tenant_id, m.advertiser_id::text AS advertiser_id, m.account_id,
         m.api_key_encrypted, m.secret_key_encrypted, a.name AS advertiser_name,
         s.exhausted, s.balance AS last_balance
    FROM media_accounts m
    JOIN advertisers a ON a.id = m.advertiser_id
    LEFT JOIN naver_bizmoney_status s ON s.advertiser_id = m.advertiser_id AND s.account_id = m.account_id
   WHERE m.channel = 'naver' AND m.status = 'connected'
     AND COALESCE(m.account_id, '') <> '' AND m.api_key_encrypted IS NOT NULL AND m.secret_key_encrypted IS NOT NULL`;

export const NAVER_BIZMONEY_UPSERT_SQL = `
  INSERT INTO naver_bizmoney_status (tenant_id, advertiser_id, account_id, balance, budget_lock, exhausted, exhausted_since, checked_at, last_error)
  VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 THEN now() ELSE NULL END, now(), NULL)
  ON CONFLICT (advertiser_id, account_id) DO UPDATE SET
    balance = EXCLUDED.balance,
    budget_lock = EXCLUDED.budget_lock,
    exhausted_since = CASE WHEN EXCLUDED.exhausted AND naver_bizmoney_status.exhausted THEN naver_bizmoney_status.exhausted_since
                           WHEN EXCLUDED.exhausted THEN now() ELSE NULL END,
    exhausted = EXCLUDED.exhausted,
    checked_at = now(),
    last_error = NULL`;

export const NAVER_BIZMONEY_ERROR_SQL = `
  INSERT INTO naver_bizmoney_status (tenant_id, advertiser_id, account_id, checked_at, last_error)
  VALUES ($1, $2, $3, now(), $4)
  ON CONFLICT (advertiser_id, account_id) DO UPDATE SET checked_at = now(), last_error = EXCLUDED.last_error`;
