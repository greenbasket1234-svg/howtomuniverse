/**
 * rentcarLeads.mjs – 렌트카 견적 사이트(rentcar/) 상담 신청함(하우투카 > 상담 DB)과 상담 업체 화면용 순수 함수
 *
 * 디비 1건은 한 번에 한 업체에만 배정합니다. 고객이 동의할 때 화면에 이름이 나온 업체(consent_partners)에 배정하고,
 * 관리자는 신청 뒤 따로 동의받은 것을 확인하면(extra_consents에 기록) 다른 업체에도 배정할 수 있습니다.
 */
export const RENTCAR_LEAD_STATUS = ['new', 'valid', 'invalid_number', 'invalid_duplicate', 'invalid_other'];

/** 상담 상태(대기중·부재중·가망고객·저신용·상담거부·심사거절·필요없음·없는번호). 화면 이름은 src/features/howtocar/shared.tsx에 있습니다. */
export const CONSULT_STATUS = ['waiting', 'no_answer', 'prospect', 'low_credit', 'refused', 'credit_denied', 'not_needed', 'wrong_number'];

/** 상담 상태·메모 변경 요청 검사. 보내지 않은 값은 null로 두어 그대로 유지합니다. */
export function planConsultUpdate(body) {
  const status = body?.consultStatus === undefined ? null : String(body.consultStatus);
  const memo = body?.consultMemo === undefined ? null : String(body.consultMemo ?? '').slice(0, 2000);
  if (status === null && memo === null) return { error: '바꿀 내용이 없어요.' };
  if (status !== null && !CONSULT_STATUS.includes(status)) return { error: '알 수 없는 상담 상태예요.' };
  return { value: { status, memo } };
}

const LOGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{3,29}$/;
/** 업체 계정 발급 요청 검사. 아이디는 영문 소문자·숫자 4~30자입니다. */
export function planPartnerAccount(body) {
  const partnerId = String(body?.partnerId ?? '');
  const loginId = String(body?.loginId ?? '').trim().toLowerCase();
  const name = String(body?.name ?? '').trim().slice(0, 100);
  const password = String(body?.password ?? '');
  if (!/^\d{1,18}$/.test(partnerId)) return { error: '상담 업체를 골라 주세요.' };
  if (!LOGIN_ID_RE.test(loginId)) return { error: '아이디는 영문 소문자와 숫자로 4~30자로 적어 주세요.' };
  if (!name) return { error: '담당자 이름을 적어 주세요.' };
  if (password.length < 8 || password.length > 200) return { error: '비밀번호는 8자 이상으로 적어 주세요.' };
  return { value: { partnerId, loginId, name, password } };
}

/** 업체 계정이 부를 수 있는 API인지. 로그인·비밀번호 변경(/api/auth/)은 이 검사보다 먼저 처리됩니다. */
export function rentcarPartnerCanCall(pathname) {
  return pathname.startsWith('/api/rentcar-partner/');
}

/** 업체 화면의 상담 변경 요청 검사. 영업사원 나눠주기(salesUserId)는 업체 관리자만 보낼 수 있습니다. */
export function planPartnerLeadUpdate(body, { isSales }) {
  const assigns = body?.salesUserId !== undefined;
  if (assigns && isSales) return { error: '상담을 나눠주는 일은 업체 관리자만 할 수 있어요.' };
  const salesUserId = assigns && body.salesUserId ? String(body.salesUserId) : null;
  if (salesUserId && !/^[0-9a-f-]{36}$/i.test(salesUserId)) return { error: '영업사원을 다시 골라 주세요.' };
  const touches = body?.consultStatus !== undefined || body?.consultMemo !== undefined;
  const consult = touches || !assigns ? planConsultUpdate(body) : { value: { status: null, memo: null } };
  return consult.error ? consult : { value: { ...consult.value, assigns, salesUserId } };
}

/** 신청할 때 동의한 업체와 신청 뒤 따로 동의받은 업체 */
const consentedPartners = lead => [...(lead.consent_partners || []), ...(lead.extra_consents || [])];

/**
 * 상태·배정·메모 변경 요청 검사. lead는 DB 행입니다.
 * 동의하지 않은 업체는 관리자(isAdmin)가 따로 동의받았다고 확인한 경우(consentConfirmed)에만 배정합니다(newConsent=true면 기록해야 합니다).
 */
export function planLeadUpdate(lead, body, { isAdmin = false } = {}) {
  const status = body.status === undefined ? lead.status : String(body.status);
  if (!RENTCAR_LEAD_STATUS.includes(status)) return { error: '알 수 없는 상태예요.' };
  const current = lead.partner_id == null ? null : String(lead.partner_id);
  const partnerId = body.partnerId === undefined ? current : body.partnerId === null || body.partnerId === '' ? null : String(body.partnerId);
  let newConsent = false;
  if (partnerId !== current && partnerId !== null) {
    if (lead.erased_at) return { error: '보관 기간이 지난 신청은 배정할 수 없어요.' };
    if (status.startsWith('invalid')) return { error: '무효 디비는 배정할 수 없어요.' };
    if (!consentedPartners(lead).some(p => String(p.id) === partnerId)) {
      if (!isAdmin) return { error: '고객이 정보 제공에 동의한 업체가 아니에요. 관리자만 따로 동의를 확인하고 배정할 수 있어요.' };
      if (body.consentConfirmed !== true) return { error: '고객에게 이 업체로 정보를 넘겨도 되는지 동의를 받은 뒤 배정해 주세요.' };
      newConsent = true;
    }
  }
  const inside = planStaffFields(body);
  if (inside.error) return inside;
  return { value: { ...inside.value, status, partnerId, assignedChanged: partnerId !== current, newConsent, memo: body.memo === undefined ? lead.memo : String(body.memo ?? '').slice(0, 2000) } };
}

/** 신청서의 연락 방법, 예산, 고객이 본 추정, 함께 추천받은 차. 동의서의 '상담 조건'에 들어가므로 업체에도 보냅니다. */
const callConditions = row => ({
  contactChannel: row.contact_channel || null, contactTime: row.contact_time || null, monthlyBudget: row.monthly_budget || null, prepayPlan: row.prepay_plan || null, estimateSeen: row.estimate_seen || null,
  aiPicks: row.ai_picks || null, contractType: row.contract_type || null,
  // 함께 추천받은 차가 어디서 왔는지: AI 채팅(ai) 또는 첫 화면 조건 찾기(site)
  picksFrom: row.entry === 'ai' ? 'ai' : 'site',
});

/** 이 버전부터 고객 동의서에 '소개한 분'이 들어 있습니다. 버전은 날짜로 시작해 글자 순서로 비교할 수 있습니다. */
const REFERRER_CONSENT_FROM = '2026-12-25-referrer';
/** 소개한 분. agreed는 본인이 카매니저에게 이름·성별·나이대를 알려도 된다고 전용 화면에서 동의했는지입니다. */
function referrerOf(row) {
  if (!row.ref_partner_name || row.erased_at) return null;
  const agreed = Boolean(row.ref_intro_agreed_at);
  return { name: row.ref_partner_name, gender: agreed ? row.ref_gender : null, ageGroup: agreed ? row.ref_age_group : null, agreed };
}
/** 업체에는 소개한 분과 고객이 모두 동의했을 때만 보냅니다. */
const sharedReferrer = row => (row.ref_intro_agreed_at && String(row.consent_version || '') >= REFERRER_CONSENT_FROM ? referrerOf(row) : null);

const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
/** 직원만 쓰는 칸(담당자, 다음 연락일, 월 납입금) 검사. extra는 { rentcar_leads 열: 새 값 }이고 보낸 칸만 들어갑니다. */
function planStaffFields(body) {
  const extra = {};
  if (body.owner !== undefined) extra.owner = String(body.owner ?? '').trim().slice(0, 40) || null;
  if (body.nextContact !== undefined) {
    extra.next_contact = body.nextContact || null;
    if (extra.next_contact && !isDate(String(extra.next_contact))) return { error: '날짜를 확인해 주세요.' };
  }
  if (body.dealMonthly !== undefined) {
    extra.deal_monthly = body.dealMonthly;
    if (body.dealMonthly !== null && !(Number.isInteger(body.dealMonthly) && body.dealMonthly > 0 && body.dealMonthly <= 100_000_000)) return { error: '월 납입금을 확인해 주세요.' };
  }
  return { value: { extra } };
}

export function rentcarLeadView(row) {
  return {
    id: String(row.id), name: row.name, phone: row.phone, customerType: row.customer_type, term: row.term, km: row.km, timing: row.timing,
    car: row.car, engine: row.engine, trim: row.trim, options: row.options || [], priceManwon: row.price_manwon, entry: row.entry, need: row.need, check: row.quote_check, source: row.source || {},
    partners: consentedPartners(row).map(p => ({ id: String(p.id), name: p.name })), marketingAgreed: row.marketing_agreed, duplicate: row.duplicate, status: row.status,
    partnerId: row.partner_id == null ? null : String(row.partner_id), assignedAt: row.assigned_at, memo: row.memo,
    handledBy: row.handled_by, handledAt: row.handled_at, salesName: row.sales_name || null, referrer: referrerOf(row), owner: row.owner || null, nextContact: row.next_contact_text || null, dealMonthly: row.deal_monthly ?? null, createdAt: row.created_at, erased: Boolean(row.erased_at),
    ...callConditions(row),
    consultStatus: row.consult_status || 'waiting', consultMemo: row.consult_memo || null, consultedAt: row.consulted_at || null,
    // 회사 직원만 보는 것: 첫 화면에서 고른 조건, 신청할 때 보낸 AI 대화, 광고 유입(최초·최종). 업체 화면에는 넣지 않습니다.
    finder: row.finder || null, aiTalk: row.erased_at ? null : row.ai_talk || null, touches: { first: row.touch_first || null, last: row.touch_last || null },
  };
}

/**
 * 상담 업체에 보여 줄 내용. 고객이 제3자 제공에 동의한 항목(이름, 연락처, 차량과 상담 조건, AI에게 적은 조건, 견적 점검 결과)만 넣습니다.
 * 소개한 분은 본인과 고객이 모두 동의한 신청에만 넣습니다. 광고 유입 경로, 하우투엠 내부 메모, 유효 확인 결과, 다른 업체 이름은 넣지 않습니다.
 */
export function rentcarPartnerLeadView(row) {
  return {
    id: String(row.id), name: row.name, phone: row.phone, customerType: row.customer_type, term: row.term, km: row.km, timing: row.timing,
    car: row.car, engine: row.engine, trim: row.trim, options: row.options || [], priceManwon: row.price_manwon, need: row.need, check: row.quote_check,
    assignedAt: row.assigned_at, salesUserId: row.sales_user_id || null, referrer: sharedReferrer(row), createdAt: row.created_at, erased: Boolean(row.erased_at),
    ...callConditions(row),
    consultStatus: row.consult_status || 'waiting', consultMemo: row.consult_memo || null, consultedAt: row.consulted_at || null,
  };
}
