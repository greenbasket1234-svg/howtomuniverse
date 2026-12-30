// 부업(추천 파트너) 시스템의 순수 로직. DB·HTTP와 떨어뜨려 테스트합니다.
// 수수료 조건은 파트너마다 다릅니다: 정액(fixed, 계약 건당 원) 또는 정률(rate, 회사 수수료의 %).
import { randomBytes } from 'node:crypto';

/** 추천 링크 코드 형식: 영문 소문자·숫자로 시작, 소문자·숫자·_·- 3~30자 */
export const REF_CODE_RE = /^[a-z0-9][a-z0-9_-]{2,29}$/;
export const isValidRefCode = code => typeof code === 'string' && REF_CODE_RE.test(code);

/** 귀속 기간: 링크를 눌러 쿠키가 생긴 뒤 30일 안에 신청하면 그 파트너 것으로 봅니다. */
export const REF_COOKIE_DAYS = 30;

/**
 * 수수료 조건 검사. 통과하면 { type, value } (value는 숫자), 아니면 { error }.
 * 정액은 0~1,000만 원(원 단위 정수), 정률은 0~100%(소수 둘째 자리까지).
 */
export function parseCommission(type, value) {
  if (type !== 'fixed' && type !== 'rate') return { error: '수수료 방식은 정액(fixed) 또는 정률(rate)이어야 해요.' };
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return { error: '수수료 값을 확인해 주세요.' };
  if (type === 'fixed') {
    if (!Number.isInteger(n) || n > 10_000_000) return { error: '정액은 0원부터 1,000만 원까지 원 단위로 입력해 주세요.' };
  } else if (n > 100 || Math.round(n * 100) !== n * 100) {
    return { error: '정률은 0%부터 100%까지, 소수 둘째 자리까지 입력해 주세요.' };
  }
  return { type, value: n };
}

/** 계약 확정 시 지급액(원). 정률은 회사 수수료에 비율을 곱해 원 단위로 반올림합니다. */
export function payoutAmount(type, value, companyCommission) {
  if (type === 'fixed') return Math.round(Number(value));
  return Math.round(Number(companyCommission || 0) * Number(value) / 100);
}

/** 위아래 조건 차이(정률은 %p, 정액은 원). 소수 계산 오차를 소수 둘째 자리에서 정리합니다. */
export const valueGap = (parentValue, childValue) => Math.max(0, Math.round((Number(parentValue) - Number(childValue)) * 100) / 100);

/**
 * 아래 파트너 계약의 몫 나누기. 위 파트너는 전체 몫에서 아래 파트너 몫을 뺀 만큼 받아,
 * 반올림이 있어도 두 사람 합계가 위 파트너 조건으로 계산한 금액과 같습니다. 방식(정액·정률)은 두 사람이 같습니다.
 */
export function splitPayout(type, childValue, parentValue, companyCommission) {
  const child = payoutAmount(type, childValue, companyCommission);
  const total = payoutAmount(type, parentValue, companyCommission);
  return { child, parent: Math.max(0, total - child), parentValue: valueGap(parentValue, childValue) };
}

/** 안내 문구에 쓰는 몫 표시 */
const valueText = (type, value) => (type === 'fixed' ? `${Number(value).toLocaleString('ko-KR')}원` : `${Number(value)}%`);

/** 아래 파트너를 둘 수 있는지: 사용 중인 파트너이고(정액·정률 모두), 본인이 다른 파트너 아래가 아니어야 합니다(한 단계까지만). */
export const canHaveChildren = p => Boolean(p?.active && !p.parent_id && Number(p.commission_value) > 0);

/** 아래 파트너 몫 검사: 위 파트너와 같은 방식으로, 0보다 크고 위 파트너 몫 이하 */
export function parseChildValue(type, value, parentValue) {
  const c = parseCommission(type, value);
  if (c.error) return c;
  if (c.value <= 0) return { error: '아래 파트너 몫은 0보다 크게 입력해 주세요.' };
  if (c.value > Number(parentValue)) return { error: `위 파트너 몫인 ${valueText(type, parentValue)}까지만 정할 수 있어요.` };
  return c;
}

/** 회사 수수료 입력 검사(원, 0~1억). 정액 파트너는 기준이 필요 없어 0으로 둬도 됩니다. */
export function parseCompanyCommission(value) {
  if (value === undefined || value === null || value === '') return { value: 0 };
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 100_000_000) return { error: '회사 수수료는 0원부터 1억 원까지 원 단위로 입력해 주세요.' };
  return { value: n };
}

/** 소개 인사에 쓰는 값. 전용 화면(partner.html)의 버튼 값과 같아야 합니다. */
export const GENDERS = ['여성', '남성', '밝히지 않음'];
export const AGE_GROUPS = ['20대 이하', '30대', '40대', '50대', '60대 이상'];

/** 소개 인사 저장 요청 검사. 동의를 거두면(agree=false) 성별과 나이대도 지웁니다. */
export function parseIntro(d) {
  if (d?.agree === false) return { value: { gender: null, ageGroup: null, agree: false } };
  if (d?.agree !== true) return { error: '정보 제공 동의를 확인해 주세요.' };
  if (!GENDERS.includes(d.gender)) return { error: '성별을 골라 주세요.' };
  if (!AGE_GROUPS.includes(d.ageGroup)) return { error: '나이대를 골라 주세요.' };
  return { value: { gender: d.gender, ageGroup: d.ageGroup, agree: true } };
}

/** 전화번호를 숫자만으로. +82로 시작하면 0으로 바꿉니다. */
export const digitsPhone = v => {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('82')) d = '0' + d.slice(2);
  return d;
};
export const isValidPhone = v => /^01\d{8,9}$/.test(digitsPhone(v));

/** 자기 신청 방지: 신청자 번호가 파트너 본인 번호와 같으면 그 파트너 것으로 세지 않습니다. */
export const isSelfReferral = (leadPhone, partnerPhone) => digitsPhone(leadPhone) === digitsPhone(partnerPhone);

/** 코드를 입력하지 않았을 때 자동 생성. 헷갈리는 글자(0,o,1,l)는 뺍니다. */
export function generateRefCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return [...randomBytes(8)].map(b => chars[b % chars.length]).join('');
}

/** 파트너 본인 조회용 비밀 토큰 */
export const generatePartnerToken = () => randomBytes(24).toString('base64url');

/** 요청 쿠키에서 ref_code를 읽습니다. */
export function refCodeFromCookie(cookieHeader) {
  for (const part of String(cookieHeader || '').split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === 'ref_code') {
      try { return decodeURIComponent(rest.join('=')); } catch { return rest.join('='); }
    }
  }
  return null;
}

/** ref 쿠키 헤더 값. 프론트(common.js)가 읽어야 해서 HttpOnly는 붙이지 않습니다. */
export const refCookieHeader = code =>
  `ref_code=${encodeURIComponent(code)}; Path=/; Max-Age=${REF_COOKIE_DAYS * 24 * 3600}; SameSite=Lax`;

/* ── DB를 쓰는 공통 처리 ── 견적 사이트(rentcar/server.mjs)와 유니버스(server.mjs)가 같은 규칙을 쓰도록 여기에 둡니다.
   db는 pg Pool입니다. 실패는 { status, error }로 돌려줍니다. */

/** 파트너와 실적. 지급액에는 아래 파트너 계약에서 받는 차액이 들어 있고, parent_* 값은 그중 차액만입니다. */
export const PARTNER_LIST_SQL = `SELECT p.*, up.name AS parent_name,
    (SELECT count(*)::int FROM referral_clicks c WHERE c.partner_id = p.id) AS clicks,
    (SELECT count(*)::int FROM rentcar_leads l WHERE l.ref_partner_id = p.id) AS leads,
    (SELECT count(*)::int FROM referral_contracts c WHERE c.partner_id = p.id AND c.status <> 'cancelled') AS contracts,
    (own.pending + kid.pending)::bigint AS pending_amount, (own.paid + kid.paid)::bigint AS paid_amount,
    kid.pending::bigint AS share_pending, kid.paid::bigint AS share_paid
  FROM referral_partners p LEFT JOIN referral_partners up ON up.id = p.parent_id
  CROSS JOIN LATERAL (SELECT coalesce(sum(payout_amount) FILTER (WHERE status = 'pending'), 0) AS pending,
      coalesce(sum(payout_amount) FILTER (WHERE status = 'paid'), 0) AS paid FROM referral_contracts WHERE partner_id = p.id) own
  CROSS JOIN LATERAL (SELECT coalesce(sum(parent_payout_amount) FILTER (WHERE parent_status = 'pending'), 0) AS pending,
      coalesce(sum(parent_payout_amount) FILTER (WHERE parent_status = 'paid'), 0) AS paid FROM referral_contracts WHERE parent_partner_id = p.id) kid
  ORDER BY coalesce(p.parent_id, p.id), p.parent_id NULLS FIRST, p.id`;

/** 파트너 등록. parentId가 있으면 그 파트너 아래로 넣고 같은 방식인지, 몫이 위 파트너를 넘지 않는지 봅니다. */
export async function createPartner(db, { name, phone, code, commissionType, commissionValue, parentId }) {
  if (!name) return { status: 400, error: '파트너 이름을 적어 주세요.' };
  if (!isValidPhone(phone)) return { status: 400, error: '휴대폰 번호를 확인해 주세요.' };
  let commission;
  if (parentId) {
    const parent = /^\d{1,18}$/.test(String(parentId)) && (await db.query('SELECT * FROM referral_partners WHERE id=$1', [parentId])).rows[0];
    if (!parent) return { status: 404, error: '위 파트너를 찾지 못했어요.' };
    if (!canHaveChildren(parent)) return { status: 400, error: '이 파트너 아래에는 등록할 수 없어요. 사용 중인 파트너만 한 단계 아래까지 둘 수 있어요.' };
    if (commissionType !== parent.commission_type) return { status: 400, error: '아래 파트너는 위 파트너와 같은 수수료 방식으로만 등록할 수 있어요.' };
    if (isSelfReferral(phone, parent.phone)) return { status: 400, error: '위 파트너와 같은 번호로는 등록할 수 없어요.' };
    commission = parseChildValue(parent.commission_type, commissionValue, parent.commission_value);
  } else commission = parseCommission(commissionType, commissionValue);
  if (commission.error) return { status: 400, error: commission.error };
  const wanted = String(code || '').toLowerCase();
  if (wanted && !isValidRefCode(wanted)) return { status: 400, error: '코드는 영문 소문자·숫자로 시작하는 3~30자(소문자, 숫자, -, _)로 적어 주세요.' };
  // 코드를 비우면 자동으로 만들고, 겹치면 다시 뽑습니다.
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const { rows } = await db.query(
        `INSERT INTO referral_partners (code, name, phone, commission_type, commission_value, token, parent_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [wanted || generateRefCode(), name, digitsPhone(phone), commission.type, commission.value, generatePartnerToken(), parentId || null]);
      return { row: rows[0] };
    } catch (e) {
      if (e.code !== '23505') throw e; // UNIQUE 겹침
      if (wanted) return { status: 409, error: '이미 쓰는 코드예요. 다른 코드를 적어 주세요.' };
    }
  }
  return { status: 500, error: '코드를 만들지 못했어요. 다시 시도해 주세요.' };
}

/** 조건·사용 여부 바꾸기. 위아래 몫이 뒤집히거나 방식이 달라지는 변경은 막습니다. 이미 확정된 지급액은 스냅샷이라 그대로입니다. */
export async function updatePartner(db, id, d) {
  const cur = (await db.query(
    `SELECT p.*, up.commission_type AS parent_type, up.commission_value AS parent_value, (SELECT max(k.commission_value) FROM referral_partners k WHERE k.parent_id = p.id) AS top_child_value
       FROM referral_partners p LEFT JOIN referral_partners up ON up.id = p.parent_id WHERE p.id=$1`, [id])).rows[0];
  if (!cur) return { status: 404, error: '파트너를 찾지 못했어요.' };
  // 조건은 방식과 값을 함께 바꿉니다. 한쪽만 오면 지금 값과 짝지어 검사합니다.
  const commission = parseCommission(d?.commissionType ?? cur.commission_type, d?.commissionValue ?? Number(cur.commission_value));
  if (commission.error) return { status: 400, error: commission.error };
  if (d?.commissionType !== undefined || d?.commissionValue !== undefined) {
    if (cur.parent_id) {
      if (commission.type !== cur.parent_type) return { status: 400, error: '아래 파트너는 위 파트너와 같은 수수료 방식으로만 정할 수 있어요.' };
      const child = parseChildValue(commission.type, commission.value, cur.parent_value);
      if (child.error) return { status: 400, error: child.error };
    }
    if (cur.top_child_value !== null) {
      if (commission.type !== cur.commission_type) return { status: 400, error: '아래 파트너가 있어서 수수료 방식을 바꿀 수 없어요. 값만 바꿔 주세요.' };
      if (commission.value < Number(cur.top_child_value)) {
        return { status: 400, error: `아래 파트너 몫이 ${valueText(cur.commission_type, cur.top_child_value)}이라서 그보다 낮출 수 없어요. 아래 파트너 몫을 먼저 낮춰 주세요.` };
      }
    }
  }
  const { rows } = await db.query('UPDATE referral_partners SET commission_type=$2, commission_value=$3, active=$4 WHERE id=$1 RETURNING *',
    [id, commission.type, commission.value, d?.active === undefined ? cur.active : d.active === true]);
  return { row: rows[0] };
}

/** 계약 확정. 아래 파트너 소개면 위 파트너 차액도 함께 확정합니다. */
export async function confirmContract(db, { leadId, companyCommission, memo }) {
  const company = parseCompanyCommission(companyCommission);
  if (company.error) return { status: 400, error: company.error };
  const lead = (await db.query(
    `SELECT l.ref_partner_id, l.ref_parent_id, p.commission_type, p.commission_value, up.commission_type AS parent_type, up.commission_value AS parent_value
       FROM rentcar_leads l LEFT JOIN referral_partners p ON p.id = l.ref_partner_id LEFT JOIN referral_partners up ON up.id = l.ref_parent_id
      WHERE l.id=$1`, [leadId])).rows[0];
  if (!lead) return { status: 404, error: '신청을 찾지 못했어요.' };
  if (!lead.ref_partner_id) return { status: 400, error: '추천 링크로 들어온 신청이 아니에요.' };
  const split = lead.ref_parent_id && lead.commission_type === lead.parent_type && valueGap(lead.parent_value, lead.commission_value) > 0
    ? splitPayout(lead.commission_type, lead.commission_value, lead.parent_value, company.value) : null;
  try {
    const { rows } = await db.query(
      `INSERT INTO referral_contracts (lead_id, partner_id, company_commission, payout_amount, commission_type, commission_value, memo,
         parent_partner_id, parent_commission_value, parent_payout_amount, parent_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [leadId, lead.ref_partner_id, company.value, split ? split.child : payoutAmount(lead.commission_type, lead.commission_value, company.value),
        lead.commission_type, lead.commission_value, memo || null,
        split ? lead.ref_parent_id : null, split?.parentValue ?? null, split?.parent ?? null, split ? 'pending' : null]);
    return { row: rows[0] };
  } catch (e) {
    if (e.code === '23505') return { status: 409, error: '이미 계약이 확정된 신청이에요.' };
    throw e;
  }
}

/** 지급 상태 바꾸기. 지급은 target('partner' 또는 'parent')만, 취소와 취소 되돌리기는 두 사람 몫을 함께 바꿉니다. */
export async function setContractStatus(db, id, status, target = 'partner') {
  if (!['pending', 'paid', 'cancelled'].includes(status)) return { status: 400, error: '상태는 pending, paid, cancelled 중 하나예요.' };
  if (!['partner', 'parent'].includes(target)) return { status: 400, error: '지급 대상을 확인해 주세요.' };
  const cur = (await db.query('SELECT * FROM referral_contracts WHERE id=$1', [id])).rows[0];
  if (!cur) return { status: 404, error: '계약을 찾지 못했어요.' };
  if (target === 'parent' && !cur.parent_partner_id) return { status: 400, error: '위 파트너 몫이 없는 계약이에요.' };
  if (status === 'paid' && cur.status === 'cancelled') return { status: 400, error: '취소된 계약이에요. 먼저 되돌려 주세요.' };
  if (status === 'cancelled' && cur.parent_partner_id && (cur.status === 'paid' || cur.parent_status === 'paid')) {
    return { status: 400, error: '이미 지급한 몫이 있어요. 지급 완료를 먼저 되돌린 뒤 취소해 주세요.' };
  }
  const both = status === 'cancelled' || cur.status === 'cancelled';
  // 읽은 뒤 다른 사람이 먼저 바꿨으면 덮어쓰지 않습니다.
  const { rows } = await db.query(
    `UPDATE referral_contracts SET
       status = CASE WHEN $3 THEN $2 ELSE status END,
       paid_at = CASE WHEN $3 AND $2 = 'paid' THEN coalesce(paid_at, now()) ELSE paid_at END,
       parent_status = CASE WHEN $4 AND parent_partner_id IS NOT NULL THEN $2 ELSE parent_status END,
       parent_paid_at = CASE WHEN $4 AND $2 = 'paid' THEN coalesce(parent_paid_at, now()) ELSE parent_paid_at END
     WHERE id=$1 AND status = $5 AND parent_status IS NOT DISTINCT FROM $6 RETURNING *`,
    [id, status, both || target === 'partner', both || target === 'parent', cur.status, cur.parent_status]);
  return rows[0] ? { row: rows[0] } : { status: 409, error: '다른 사람이 방금 바꿨어요. 새로고침한 뒤 다시 해 주세요.' };
}
