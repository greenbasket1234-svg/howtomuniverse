// 구글 광고 계정 예산(MCC 결제의 "계정 예산") 잔여액 확인 - 읽기 전용입니다.
// 잔여예산 = 조정된 한도(adjusted_spending_limit) - 사용액(amount_served).
// 한도가 무제한이거나 계정 예산이 없는 광고주는 금액이 없으므로(null) 0원으로 보이지 않게 상태로 구분합니다.

/** 30분마다. 비즈머니(5·35), 리드 시트(10·40), 오늘 성과(20·50)와 겹치지 않게 15분·45분에 확인합니다. */
export const GOOGLE_BUDGET_MINUTES = [15, 45];

export const GOOGLE_CUSTOMER_QUERY = 'SELECT customer.id, customer.currency_code, customer.time_zone FROM customer';
export const GOOGLE_BUDGET_QUERY = `
  SELECT account_budget.id, account_budget.name, account_budget.status,
         account_budget.approved_start_date_time, account_budget.approved_end_date_time, account_budget.approved_end_time_type,
         account_budget.adjusted_spending_limit_micros, account_budget.adjusted_spending_limit_type,
         account_budget.amount_served_micros
    FROM account_budget
   WHERE account_budget.status = 'APPROVED'`;

/** 구글 예산 시각은 계정 시간대의 'yyyy-MM-dd HH:mm:ss'라서, 지금 시각도 같은 모양으로 바꿔 비교합니다. */
export function accountLocalTime(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: timeZone || 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(now);
}

const microsToMoney = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n / 10_000) / 100 : null;
};

/**
 * 지금 적용 중인 계정 예산 하나를 골라 정리합니다.
 * - limited: 한도가 있음(remaining은 금액) · unlimited: 한도 무제한 · none: 지금 적용 중인 계정 예산 없음
 * 한도를 읽을 수 없는 응답이면 0원으로 추측하지 않고 오류를 냅니다.
 */
export function summarizeGoogleBudget(rows, localNow) {
  const current = (rows || [])
    .map(r => r.accountBudget || {})
    .filter(b => b.status === 'APPROVED')
    .filter(b => !b.approvedStartDateTime || b.approvedStartDateTime <= localNow)
    .filter(b => b.approvedEndTimeType === 'FOREVER' || !b.approvedEndDateTime || b.approvedEndDateTime > localNow)
    .sort((a, b) => String(b.approvedStartDateTime || '').localeCompare(String(a.approvedStartDateTime || '')))[0];
  if (!current) return { state: 'none', limit: null, used: null, remaining: null };
  // 아직 쓴 금액이 없으면 구글이 이 칸을 비워 보냅니다.
  const used = microsToMoney(current.amountServedMicros ?? 0);
  if (current.adjustedSpendingLimitType === 'INFINITE') return { state: 'unlimited', limit: null, used, remaining: null };
  const limit = microsToMoney(current.adjustedSpendingLimitMicros);
  if (limit === null || used === null) throw new Error('구글 계정 예산의 한도를 읽지 못했습니다.');
  return { state: 'limited', limit, used, remaining: Math.round((limit - used) * 100) / 100 };
}

export const GOOGLE_BUDGET_ACCOUNTS_SQL = `
  SELECT m.tenant_id::text AS tenant_id, m.advertiser_id::text AS advertiser_id, m.account_id, a.name AS advertiser_name
    FROM media_accounts m JOIN advertisers a ON a.id = m.advertiser_id
   WHERE m.channel = 'google' AND m.status = 'connected' AND COALESCE(m.account_id, '') <> ''`;

export const GOOGLE_BUDGET_UPSERT_SQL = `
  INSERT INTO google_budget_status (tenant_id, advertiser_id, account_id, state, currency, limit_amount, used_amount, remaining_amount, checked_at, last_error)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), NULL)
  ON CONFLICT (advertiser_id, account_id) DO UPDATE SET
    state = EXCLUDED.state, currency = EXCLUDED.currency, limit_amount = EXCLUDED.limit_amount,
    used_amount = EXCLUDED.used_amount, remaining_amount = EXCLUDED.remaining_amount, checked_at = now(), last_error = NULL`;

/** 실패하면 마지막으로 읽은 금액과 그 시각(checked_at)은 그대로 두고 오류만 남깁니다. */
export const GOOGLE_BUDGET_ERROR_SQL = `
  INSERT INTO google_budget_status (tenant_id, advertiser_id, account_id, last_error)
  VALUES ($1, $2, $3, $4)
  ON CONFLICT (advertiser_id, account_id) DO UPDATE SET last_error = EXCLUDED.last_error`;
