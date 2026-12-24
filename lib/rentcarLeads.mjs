/**
 * rentcarLeads.mjs – 렌트카 견적 사이트(rentcar/) 상담 신청함(하우투카 > 상담 DB)과 상담 업체 화면용 순수 함수
 *
 * 디비 1건은 한 업체에만 배정합니다. 고객이 동의할 때 화면에 이름이 나온 업체(consent_partners)에만 배정할 수 있습니다.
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

/** 상태·배정·메모 변경 요청 검사. lead는 DB 행입니다. */
export function planLeadUpdate(lead, body) {
  const status = body.status === undefined ? lead.status : String(body.status);
  if (!RENTCAR_LEAD_STATUS.includes(status)) return { error: '알 수 없는 상태예요.' };
  const current = lead.partner_id == null ? null : String(lead.partner_id);
  const partnerId = body.partnerId === undefined ? current : body.partnerId === null || body.partnerId === '' ? null : String(body.partnerId);
  if (partnerId !== current && partnerId !== null) {
    if (lead.erased_at) return { error: '보관 기간이 지난 신청은 배정할 수 없어요.' };
    if (!lead.consent_partners?.length) return { error: '업체 정보 제공에 동의받지 않은 신청이라 배정할 수 없어요. 하우투엠이 직접 상담해 주세요.' };
    if (!(lead.consent_partners || []).some(p => String(p.id) === partnerId)) return { error: '고객이 정보 제공에 동의한 업체가 아니에요.' };
    if (status.startsWith('invalid')) return { error: '무효 디비는 배정할 수 없어요.' };
  }
  return { value: { status, partnerId, assignedChanged: partnerId !== current, memo: body.memo === undefined ? lead.memo : String(body.memo ?? '').slice(0, 2000) } };
}

export function rentcarLeadView(row) {
  return {
    id: String(row.id), name: row.name, phone: row.phone, customerType: row.customer_type, term: row.term, km: row.km, timing: row.timing,
    car: row.car, engine: row.engine, trim: row.trim, options: row.options || [], priceManwon: row.price_manwon, entry: row.entry, need: row.need, check: row.quote_check, source: row.source || {},
    partners: row.consent_partners || [], marketingAgreed: row.marketing_agreed, duplicate: row.duplicate, status: row.status,
    partnerId: row.partner_id == null ? null : String(row.partner_id), assignedAt: row.assigned_at, memo: row.memo,
    handledBy: row.handled_by, handledAt: row.handled_at, createdAt: row.created_at, erased: Boolean(row.erased_at),
    consultStatus: row.consult_status || 'waiting', consultMemo: row.consult_memo || null, consultedAt: row.consulted_at || null,
  };
}

/**
 * 상담 업체에 보여 줄 내용. 고객이 제3자 제공에 동의한 항목(이름, 연락처, 차량과 상담 조건, AI에게 적은 조건, 견적 점검 결과)만 넣습니다.
 * 광고 유입 경로, 하우투엠 내부 메모, 유효 확인 결과, 다른 업체 이름은 넣지 않습니다.
 */
export function rentcarPartnerLeadView(row) {
  return {
    id: String(row.id), name: row.name, phone: row.phone, customerType: row.customer_type, term: row.term, km: row.km, timing: row.timing,
    car: row.car, engine: row.engine, trim: row.trim, options: row.options || [], priceManwon: row.price_manwon, need: row.need, check: row.quote_check,
    assignedAt: row.assigned_at, createdAt: row.created_at, erased: Boolean(row.erased_at),
    consultStatus: row.consult_status || 'waiting', consultMemo: row.consult_memo || null, consultedAt: row.consulted_at || null,
  };
}
