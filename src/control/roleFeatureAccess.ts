import type { AppRole } from './teamApi';

/**
 * 설정 > 기능별 이용 권한 표가 "지금 실제로 쓸 수 있는지"를 그대로 보여주기 위한 기준입니다.
 * 권한을 막거나 여는 것은 서버(server.mjs의 hasPermission·denyUnlessPermitted)이고, 여기서는 표시만 합니다.
 * 서버에서 새 권한 key를 검사하기 시작하면 ROLE_CONTROLLED_FEATURES에 추가해 주세요.
 */
export type FeatureRow = { featureKey: string; label: string; note?: string };

/** 서버가 역할 권한으로 실제로 막고 여는 기능. 표에서 눌러 바꿀 수 있습니다. */
export const ROLE_CONTROLLED_FEATURES: FeatureRow[] = [
  { featureKey: 'campaign.edit', label: '캠페인 편집', note: '켜기·끄기, 예산, 예약, 캠페인 만들기' },
  { featureKey: 'reports.view', label: '시트 데일리 보고 보기' },
  { featureKey: 'reports.generate', label: '시트 데일리 보고 수정·반영' },
  { featureKey: 'content.create', label: '백링크 자동화' },
  { featureKey: 'automation.manage', label: '자동화 관리', note: '자동화 규칙 만들기·수정·삭제·실행' },
  { featureKey: 'advertisers.view', label: '광고주 장부 보기' },
  { featureKey: 'advertisers.manage', label: '광고주 관리' },
  { featureKey: 'settlement.manage', label: '정산 보기·관리', note: '지급액·수수료율·영업수당. 전체 광고주를 담당하는 직원만' },
  { featureKey: 'hub.dashboard.view', label: '통합 대시보드 보기', note: '사업 권한이 있는 사업의 건수와 자기 업무만. 매출·비용·이익, 광고비, 결제 금액 같은 금액은 대표·정산 담당만' },
  { featureKey: 'settings.manage', label: '설정 관리' },
  { featureKey: 'admin.users.manage', label: '사용자 관리' },
  { featureKey: 'admin.roles.manage', label: '권한 관리' },
  { featureKey: 'admin.plans.manage', label: '구독 상품 관리' },
  { featureKey: 'admin.system.manage', label: '시스템 관리', note: '관리자 화면 전체가 열립니다' },
];

/** 역할로 막지 않는 기능. 직원은 모두 쓰고, 광고주 계정은 계약·구독에서 열어준 메뉴에 따릅니다. */
export const ROLE_OPEN_FEATURES: FeatureRow[] = [
  { featureKey: 'dashboard.view', label: '대시보드 열람' },
  { featureKey: 'ads.view', label: '광고 데이터 열람' },
  { featureKey: 'campaign.view', label: '캠페인 열람' },
  { featureKey: 'reports.monthly', label: '월간 보고서·다음달 제안서 보기와 만들기' },
  { featureKey: 'insights.view', label: '인사이트 열람' },
  { featureKey: 'insights.ai.use', label: 'AI 추천 보기' },
  { featureKey: 'content.make', label: '콘텐츠 제작', note: '블로그·광고·영상 대본·문서' },
  { featureKey: 'assets.use', label: '자료 열람·업로드' },
  { featureKey: 'automation.view', label: '자동화 현황 열람' },
];

/** 전체 광고주를 담당하는 직원이 역할과 관계없이 늘 갖는 권한. lib/authHelpers.mjs의 STAFF_BASE_PERMISSIONS와 같아야 합니다. */
export const STAFF_BASE_FEATURE_KEYS = ['advertisers.view', 'advertisers.manage', 'settings.manage', 'admin.plans.manage'];

/** 역할에 허용을 넣어도 서버가 광고주 계정이면 무조건 막는 권한 */
export const ADVERTISER_BLOCKED_FEATURE_KEYS = ['reports.view', 'reports.generate', 'content.create', 'advertisers.view', 'settlement.manage', 'hub.dashboard.view'];

export type RoleFeatureStatus =
  | 'allowed'            // 역할에 허용됨
  | 'staff-default'      // 역할에는 없지만 전체 광고주 담당 직원은 늘 쓸 수 있음
  | 'blocked'            // 막힘
  | 'advertiser-blocked'; // 광고주 계정이라 항상 막힘(표에서 바꿔도 열리지 않음)

export function roleFeatureStatus(role: Pick<AppRole, 'scope' | 'permission_keys'>, featureKey: string): RoleFeatureStatus {
  if (role.scope === 'advertiser' && ADVERTISER_BLOCKED_FEATURE_KEYS.includes(featureKey)) return 'advertiser-blocked';
  if ((role.permission_keys || []).includes(featureKey)) return 'allowed';
  if (role.scope !== 'advertiser' && STAFF_BASE_FEATURE_KEYS.includes(featureKey)) return 'staff-default';
  return 'blocked';
}
