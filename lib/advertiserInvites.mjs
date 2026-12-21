// ============================================================
// 광고주 이메일 초대 (광고주 > 광고주 목록 > 광고주 등록)
// ------------------------------------------------------------
// - 직원은 광고주 이메일(과 알아보기용 가칭)만 넣습니다. 서버는 광고주를 '정보 입력 대기'
//   (advertisers.onboarding_status='invited')로 만들고, 그 광고주 1곳만 보는 광고주 포털 계정을
//   status='invited'로 만들어 1회용 초대 링크를 돌려줍니다(팀원 초대와 같은 링크·7일 유효).
// - 광고주가 링크를 열어 상호·사업자등록번호·담당자·연락처 등을 넣고 비밀번호를 정하면,
//   광고주 정보가 채워지고(onboarding_status='active') 포털 계정이 활성화됩니다.
// - 월 예산·브랜드 색상·매체 연동처럼 직원이 정할 값은 이 양식에 없습니다.
// ============================================================

export const ONBOARDING_INVITED = 'invited';
export const ONBOARDING_ACTIVE = 'active';

/** 광고주가 고를 수 있는 업종(광고주 등록 창과 같은 목록). 서버도 이 목록 밖의 값은 받지 않습니다. */
export const ADVERTISER_INDUSTRIES = [
  '병원·의료기관', '치과', '한의원', '동물병원', '세무사·세무법인', '학원·교육', '자동차·렌트·리스',
  '이사업체', '식품·쇼핑몰', '부동산', '법률', '일반 서비스업',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(input) {
  const email = String(input ?? '').trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 200 ? email : null;
}

/** 사업자등록번호: 숫자 10자리면 123-45-67890 모양으로, 아니면 null. */
export function normalizeBusinessRegNo(input) {
  const digits = String(input ?? '').replace(/\D/g, '');
  if (digits.length !== 10) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

/** 연락처: 숫자가 8~15자리면 받아 두고(하이픈 등 입력 모양 그대로), 아니면 null. */
export function normalizePhone(input) {
  const raw = String(input ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  if (!/^[0-9+\-()\s.]+$/.test(raw)) return null;
  return raw.slice(0, 40);
}

/** 홈페이지: 비면 '', 앞에 http(s)://가 없으면 https://를 붙입니다. 이상한 값은 null. */
export function normalizeWebsite(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return '';
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) return null;
    return withScheme.slice(0, 500);
  } catch {
    return null;
  }
}

function clean(input, max) {
  return String(input ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * 광고주가 초대 링크에서 낸 정보를 검사합니다.
 * @returns {{ ok: true, values: object } | { ok: false, error: string }}
 */
export function validateAdvertiserOnboarding(body = {}) {
  const companyName = clean(body.companyName, 120);
  if (!companyName) return { ok: false, error: '상호(광고주명)를 입력해 주세요.' };
  const businessRegNo = normalizeBusinessRegNo(body.businessRegNo);
  if (!businessRegNo) return { ok: false, error: '사업자등록번호는 숫자 10자리로 입력해 주세요.' };
  const contactName = clean(body.contactName, 100);
  if (!contactName) return { ok: false, error: '담당자 이름을 입력해 주세요.' };
  const phone = normalizePhone(body.phone);
  if (!phone) return { ok: false, error: '연락처를 전화번호 형식으로 입력해 주세요.' };
  const website = normalizeWebsite(body.website);
  if (website === null) return { ok: false, error: '홈페이지 주소가 올바르지 않아요. 예: https://example.com' };
  const industryIn = clean(body.industry, 120);
  if (industryIn && !ADVERTISER_INDUSTRIES.includes(industryIn)) return { ok: false, error: '업종을 목록에서 골라 주세요.' };
  const address = clean(body.address, 300);
  const password = String(body.password ?? '');
  if (password.length < 8) return { ok: false, error: '비밀번호는 8자 이상이어야 합니다.' };
  return { ok: true, values: { companyName, businessRegNo, contactName, phone, website, industry: industryIn, address, password } };
}

/** 직원이 넣은 가칭. 비우면 이메일을 목록 이름으로 씁니다(광고주가 상호를 넣으면 바뀜). */
export function draftAdvertiserName(draftName, email) {
  return clean(draftName, 120) || email;
}
