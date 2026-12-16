/**
 * subscriptionRequests.mjs – 광고주 구독 신청(결제 없이 신청 → 직원 승인 → 적용)용 순수 함수 모음
 *
 * 흐름: 광고주 계정이 '구독·플랜' 화면에서 판매중 상품을 고르고 신청 → 직원이 광고주 > 계약·구독에서
 * 승인하면 그 상품이 광고주 구독에 적용됩니다. 결제는 붙어 있지 않습니다.
 */

export const SUBSCRIPTION_REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];
export const SUBSCRIPTION_REQUEST_ACTION = 'subscription_request';

/** 상품 기능 key → 광고주에게 보여줄 이름 */
export const PLAN_FEATURE_LABELS = {
  automation: 'AI 추천·조치와 자동화',
  clickguard: '부정클릭차단 (네이버·구글 의심 IP 자동 차단)',
  'content.blog': '블로그',
  'content.video-script': '영상 대본',
  'content.document': '문서 작성',
  'content.ad-creation': '광고 제작',
  'ai.content': 'AI 생성 크레딧',
  'content.blog-integration': '블로그 외부 연동',
};

/** 한도 값을 숫자로 읽습니다. 비었거나 숫자가 아니면 null(무제한). */
function limitNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') { const n = Number(value); return Number.isFinite(n) ? n : null; }
  return null;
}

/**
 * 상품 entitlements 배열을 광고주 화면용 기능 목록으로 바꿉니다.
 * 꺼진 기능과 월 한도가 0건인 기능은 뺍니다(쓸 수 없는 항목을 "월 0건"으로 보여주지 않음).
 */
export function planFeatureList(entitlements) {
  const list = Array.isArray(entitlements) ? entitlements : [];
  const out = [];
  for (const key of Object.keys(PLAN_FEATURE_LABELS)) {
    const e = list.find(x => x && x.featureKey === key);
    if (!e || e.enabled === false) continue;
    const limit = limitNumber(e.limit);
    const onOff = key === 'automation' || key === 'clickguard'; // 켜고 끄는 기능(월 한도 없음)
    if (!onOff && limit !== null && limit <= 0) continue;
    out.push({ key, label: PLAN_FEATURE_LABELS[key], limit: onOff ? null : limit });
    // 유료(자동화) 플랜이면 DB 데이터(메타 잠재고객)도 열립니다(2026-12-16). 바로 아래 줄에 함께 보여줍니다.
    if (key === 'automation') out.push({ key: 'automation.leads', label: '잠재고객 양식 자동 연동', limit: null });
  }
  return out;
}

/**
 * 광고주 계정에 보여줄 상품 정보. 판매중(active) 상품만, 내부 값(테넌트, 원본 entitlements)은 빼고 돌려줍니다.
 */
export function publicPlan(plan) {
  if (!plan || plan.status !== 'active') return null;
  const price = plan.monthly_price === null || plan.monthly_price === undefined || plan.monthly_price === '' ? null : Number(plan.monthly_price);
  return {
    id: String(plan.id),
    name: String(plan.name || ''),
    description: plan.description ? String(plan.description) : null,
    monthlyPrice: Number.isFinite(price) ? price : null,
    vatIncluded: plan.vat_included !== false,
    features: planFeatureList(plan.entitlements),
  };
}

/**
 * 상품을 적용할 때 기능 권한을 합칩니다. 상품이 정하는 값은 상품 값으로 바꾸고,
 * 상품과 상관없는 값(광고주에게 보여줄 메뉴, 메타 잠재고객 같은 직접 켠 항목 등)은 그대로 둡니다.
 */
export function mergePlanEntitlements(current, derived) {
  const base = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
  return { ...base, ...(derived || {}) };
}

/** 신청 메모 정리: 앞뒤 공백 제거, 500자까지 */
export function cleanRequestNote(value) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n/g, '\n').trim().slice(0, 500);
  return text || null;
}

/** 신청을 광고주·직원 화면에 내려줄 모양으로 바꿉니다. */
export function requestView(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    advertiserId: String(row.advertiser_id),
    planId: row.plan_id ? String(row.plan_id) : null,
    planName: String(row.plan_name || ''),
    monthlyPrice: row.monthly_price === null || row.monthly_price === undefined ? null : Number(row.monthly_price),
    status: SUBSCRIPTION_REQUEST_STATUSES.includes(row.status) ? row.status : 'pending',
    note: row.note || null,
    requestedByName: row.requested_by_name || null,
    decidedByName: row.decided_by_name || null,
    decisionNote: row.decision_note || null,
    decidedAt: row.decided_at ? new Date(row.decided_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

/**
 * 신청 한 건을 처리(승인·거절)할 수 있는지. 처리할 수 없으면 오류 문구를 돌려줍니다.
 * - 대기 중인 신청만 처리
 * - 승인은 상품이 아직 판매중이어야 함
 */
export function decisionError(request, action, plan) {
  if (!request) return '신청을 찾을 수 없어요.';
  if (request.status !== 'pending') return '이미 처리된 신청이에요.';
  if (action === 'approve') {
    if (!plan) return '신청한 상품이 지워져서 승인할 수 없어요. 거절하고 다른 상품을 적용해 주세요.';
    if (plan.status !== 'active') return '신청한 상품이 지금 판매중이 아니라 승인할 수 없어요.';
  }
  return null;
}
