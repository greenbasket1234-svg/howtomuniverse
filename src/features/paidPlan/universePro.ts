/**
 * 유료 플랜 이름과 그 플랜으로 열리는 기능 목록(2026-12-31).
 * 화면마다 '유료 플랜', 'AI 광고 관리(PRO)', '유료 플랜(PRO)'처럼 제각각이던 이름을 '유니버스 PRO' 하나로 맞춥니다.
 * 기능 목록은 잠금 안내 창과 구독·플랜 화면이 함께 씁니다. 서버(lib/subscriptionRequests.mjs)의 상품 기능 목록과 같은 이름을 씁니다.
 * 광고주 계정이 쓸 수 있는 기능만 적습니다(직원 전용인 AI 순위 입찰은 빼요).
 */
export const UNIVERSE_PRO = '유니버스 PRO';

export const UNIVERSE_PRO_FEATURES: { key: string; label: string }[] = [
  { key: 'automation.ai-actions', label: 'AI 오늘의 조치 (AI 진단 후보를 바로 조치)' },
  { key: 'automation.ai-scheduler', label: 'AI 예약 비서 (말로 켜기·끄기 예약)' },
  { key: 'automation.budget', label: 'AI 예산 추천' },
  { key: 'automation.rules', label: '자동화 규칙 (예약·알림·보고서 자동화)' },
  { key: 'automation.message-crm', label: '카카오 메시지 CRM (알림톡·브랜드 메시지)' },
  { key: 'automation.competitor', label: '경쟁사 광고 보드 무제한, AI 정리·제작소 보내기·주간 알림' },
  { key: 'automation.leads', label: '잠재고객 양식 자동 연동 (고객 DB)' },
];
