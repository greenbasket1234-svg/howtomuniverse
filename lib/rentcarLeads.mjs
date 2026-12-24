/**
 * rentcarLeads.mjs – 렌트카 견적 사이트(rentcar/) 상담 신청 시트(플러스 서비스 > 렌트카 디비)용 순수 함수
 *
 * 디비 1건은 한 업체에만 배정합니다. 고객이 동의할 때 화면에 이름이 나온 업체(consent_partners)에만 배정할 수 있습니다.
 */
import { CHOICES } from '../rentcar/public/catalog.js';

export const RENTCAR_LEAD_STATUS = ['new', 'valid', 'invalid_number', 'invalid_duplicate', 'invalid_other'];
/** 상담 진행 단계: 상담 전 / 부재 / 상담 중 / 견적 보냄 / 계약 / 종료 */
export const RENTCAR_LEAD_STAGE = ['todo', 'absent', 'talking', 'quoted', 'won', 'lost'];
/** 직원이 전화 등으로 받아 직접 추가한 신청 */
export const MANUAL_ENTRY = 'manual';

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

/** 화면의 칸 이름 → DB 열과 검사. 검사는 { value } 또는 { error }를 돌려줍니다. */
const FIELDS = {
  name: ['name', v => (text(v, 20) ? { value: text(v, 20) } : { error: '이름은 비울 수 없어요.' })],
  phone: ['phone', v => { const d = String(v ?? '').replace(/\D/g, ''); return /^0\d{8,10}$/.test(d) ? { value: d } : { error: '연락처를 확인해 주세요.' }; }],
  customerType: ['customer_type', v => choice('who', v)],
  term: ['term', v => choice('term', v)],
  km: ['km', v => choice('km', v)],
  timing: ['timing', v => choice('timing', v)],
  status: ['status', v => (RENTCAR_LEAD_STATUS.includes(v) ? { value: v } : { error: '알 수 없는 디비 상태예요.' })],
  stage: ['stage', v => (RENTCAR_LEAD_STAGE.includes(v) ? { value: v } : { error: '알 수 없는 진행 단계예요.' })],
  owner: ['owner', v => ({ value: text(v, 40) || null })],
  nextContact: ['next_contact', v => (!v ? { value: null } : isDate(String(v)) ? { value: String(v) } : { error: '날짜를 확인해 주세요.' })],
  dealCar: ['deal_car', v => ({ value: text(v, 100) || null })],
  dealMonthly: ['deal_monthly', v => (v === null || v === '' ? { value: null } : Number.isInteger(v) && v > 0 && v <= 100_000_000 ? { value: v } : { error: '월 납입금을 확인해 주세요.' })],
  memo: ['memo', v => ({ value: String(v ?? '').slice(0, 2000) || null })],
};
/** 사이트에서 고르는 값만 씁니다. 직접 추가한 신청은 비워 둘 수 있습니다. */
function choice(key, v) {
  const s = String(v ?? '');
  return s === '' || CHOICES[key].includes(s) ? { value: s } : { error: '목록에 있는 값만 넣을 수 있어요.' };
}
/** 보관 기간이 지나 지운 개인정보는 다시 채우지 않습니다. */
const PERSONAL = ['name', 'phone', 'memo'];

/** 시트에서 바꾼 칸 검사. lead는 DB 행이고, value는 { DB 열: 새 값 }입니다(바뀐 열만). */
export function planLeadUpdate(lead, patch) {
  const value = {};
  for (const [key, v] of Object.entries(patch || {})) {
    if (key === 'partnerId') continue;
    if (!Object.hasOwn(FIELDS, key)) return { error: '바꿀 수 없는 칸이에요.' };
    if (lead.erased_at && PERSONAL.includes(key)) return { error: '보관 기간이 지난 신청의 개인정보는 바꿀 수 없어요.' };
    const [column, check] = FIELDS[key];
    const r = check(v);
    if (r.error) return r;
    value[column] = r.value;
  }
  if (patch?.partnerId !== undefined) {
    const current = lead.partner_id == null ? null : String(lead.partner_id);
    const partnerId = patch.partnerId === null || patch.partnerId === '' ? null : String(patch.partnerId);
    if (partnerId !== current) {
      if (partnerId !== null) {
        if (lead.erased_at) return { error: '보관 기간이 지난 신청은 배정할 수 없어요.' };
        if (!lead.consent_partners?.length) return { error: '업체 정보 제공에 동의받지 않은 신청이라 배정할 수 없어요. 하우투엠이 직접 상담해 주세요.' };
        if (!lead.consent_partners.some(p => String(p.id) === partnerId)) return { error: '고객이 정보 제공에 동의한 업체가 아니에요.' };
        if ((value.status || lead.status).startsWith('invalid')) return { error: '무효 디비는 배정할 수 없어요.' };
      }
      value.partner_id = partnerId;
    }
  }
  return { value };
}

/** 직접 추가하는 신청 검사. 이름과 연락처는 꼭 필요합니다. */
export function planManualLead(body) {
  const { name, phone, car, ...rest } = body || {};
  const carText = text(car, 100);
  if (!carText) return { error: '차량을 적어 주세요.' };
  const plan = planLeadUpdate({}, { name, phone, customerType: '', term: '', km: '', timing: '', ...rest, partnerId: undefined });
  return plan.error ? plan : { value: { ...plan.value, car: carText } };
}

export function rentcarLeadView(row) {
  return {
    id: String(row.id), name: row.name, phone: row.phone, customerType: row.customer_type, term: row.term, km: row.km, timing: row.timing,
    car: row.car, engine: row.engine, trim: row.trim, options: row.options || [], priceManwon: row.price_manwon, entry: row.entry, need: row.need, check: row.quote_check, source: row.source || {},
    partners: row.consent_partners || [], marketingAgreed: row.marketing_agreed, duplicate: row.duplicate, status: row.status, stage: row.stage, owner: row.owner,
    nextContact: row.next_contact_text ?? null, dealCar: row.deal_car, dealMonthly: row.deal_monthly,
    partnerId: row.partner_id == null ? null : String(row.partner_id), assignedAt: row.assigned_at, memo: row.memo,
    handledBy: row.handled_by, handledAt: row.handled_at, createdAt: row.created_at, erased: Boolean(row.erased_at),
  };
}
