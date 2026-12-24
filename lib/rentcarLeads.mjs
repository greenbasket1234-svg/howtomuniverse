/**
 * rentcarLeads.mjs – 렌트카 견적 사이트(rentcar/) 상담 신청함(플러스 서비스 > 렌트카 디비)용 순수 함수
 *
 * 디비 1건은 한 업체에만 배정합니다. 고객이 동의할 때 화면에 이름이 나온 업체(consent_partners)에만 배정할 수 있습니다.
 */
export const RENTCAR_LEAD_STATUS = ['new', 'valid', 'invalid_number', 'invalid_duplicate', 'invalid_other'];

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
  };
}
