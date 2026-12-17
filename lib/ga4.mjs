// GA4(구글 애널리틱스 4) 일별 구매 매출을 가져오는 데 쓰는 순수 함수들.
// 서버는 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)으로 GA4 Data API를 읽습니다.
// 광고주 GA4 속성에 그 서비스 계정 이메일을 '뷰어'로 추가해야 합니다.

export const GA4_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
export const GA4_NOTE = 'GA4 기준, 취소·환불 미반영';
/** 같은 광고주·월을 이 시간 안에 다시 불러오지 않습니다. */
export const GA4_REFRESH_MS = 30 * 60 * 1000;

/**
 * 속성 ID만 꺼냅니다. '123456789', 'properties/123456789', GA 화면 주소(…/p123456789/…)를 받습니다.
 * 측정 ID(G-XXXX)는 속성 ID가 아니라서 null을 돌려줍니다.
 */
export function normalizeGa4PropertyId(input) {
  const s = String(input ?? '').trim();
  if (!s || /^G-/i.test(s)) return null;
  let m = s.match(/^(?:properties\/)?(\d{5,15})$/);
  if (m) return m[1];
  m = s.match(/[#/]p(\d{5,15})(?:[/?#]|$)/);
  if (m) return m[1];
  return null;
}

/** 'YYYY-MM' 월에서 불러올 기간. 오늘(KST) 이후는 빼고, 이 달이 아직 오지 않았으면 null. */
export function ga4MonthRange(month, todayKst) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month ?? ''))) return null;
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(todayKst ?? '')) ? todayKst : last;
  if (today < from) return null;
  return { from, to: today < last ? today : last };
}

/** runReport 요청: 날짜별 구매 매출과 구매 수 */
export function ga4ReportBody(from, to) {
  return {
    dateRanges: [{ startDate: from, endDate: to }],
    dimensions: [{ name: 'date' }],
    metrics: [{ name: 'purchaseRevenue' }, { name: 'ecommercePurchases' }],
    keepEmptyRows: true,
    limit: 400,
  };
}

/** runReport 응답 → [{ date:'YYYY-MM-DD', revenue, purchases }] (날짜 순) */
export function parseGa4DailyRows(response) {
  const rows = Array.isArray(response?.rows) ? response.rows : [];
  const out = [];
  for (const r of rows) {
    const raw = String(r?.dimensionValues?.[0]?.value ?? '');
    const m = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) continue;
    const revenue = Number(r?.metricValues?.[0]?.value ?? 0);
    const purchases = Number(r?.metricValues?.[1]?.value ?? 0);
    out.push({ date: `${m[1]}-${m[2]}-${m[3]}`, revenue: Number.isFinite(revenue) ? revenue : 0, purchases: Number.isFinite(purchases) ? purchases : 0 });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** GA4 API 오류를 사용자가 할 일로 바꿔 말합니다. */
export function ga4ErrorMessage(status, error, clientEmail) {
  const text = `${error?.status || ''} ${error?.message || ''}`;
  const email = clientEmail || '서비스 계정 이메일';
  if (/SERVICE_DISABLED|has not been used|is disabled/i.test(text)) {
    return '서비스 계정이 속한 구글 클라우드 프로젝트에서 Google Analytics Data API를 켜 주세요. 켠 뒤 몇 분 지나면 돼요.';
  }
  if (status === 403 || /PERMISSION_DENIED/i.test(text)) {
    return `GA4 속성을 읽을 수 없어요. GA4 관리 > 속성 액세스 관리에 ${email}을 뷰어로 추가했는지 확인해 주세요.`;
  }
  if (status === 404 || status === 400) return 'GA4 속성 ID를 확인해 주세요. 측정 ID(G-로 시작)가 아니라 숫자로 된 속성 ID예요.';
  if (status === 429) return 'GA4 조회 한도를 잠시 넘었어요. 조금 뒤 다시 불러와 주세요.';
  return `GA4에서 매출을 가져오지 못했어요${status ? ` (${status})` : ''}.`;
}
