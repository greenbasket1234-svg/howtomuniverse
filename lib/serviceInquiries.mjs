/**
 * serviceInquiries.mjs – 유니버스 안 서비스 소개 화면(플러스 서비스 > AI 생성형 홈페이지 만들기)의 "매니저에게 문의" 입력 검사
 * 저장은 홈페이지 문의와 같은 homepage_inquiries 테이블에 하고(service 칸으로 구분), 설정 > 홈페이지 문의에서 같이 처리합니다.
 */
export const SERVICE_INQUIRY_LABELS = { 'ai-homepage': 'AI 생성형 홈페이지 만들기' };

const oneLine = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export function parseServiceInquiry(body) {
  const src = body && typeof body === 'object' ? body : {};
  const service = oneLine(src.service, 40);
  if (!Object.hasOwn(SERVICE_INQUIRY_LABELS, service)) return { error: '문의할 서비스를 확인해 주세요.' };
  const advertiserId = oneLine(src.advertiserId, 60);
  if (!advertiserId) return { error: '광고주를 골라 주세요.' };
  const phone = oneLine(src.phone, 40);
  if (!/^[0-9+\-\s()]{8,20}$/.test(phone) || phone.replace(/\D/g, '').length < 8) return { error: '연락받을 전화번호를 확인해 주세요.' };
  const message = (typeof src.message === 'string' ? src.message : '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 2000) || null;
  return { value: { service, label: SERVICE_INQUIRY_LABELS[service], advertiserId, phone, message } };
}
