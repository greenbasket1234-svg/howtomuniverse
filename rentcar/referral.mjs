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
