import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { CONTENT_STUDIO_URL, universeMenuGroups, type UniverseMenuGroup } from '../data/universeMenu';
import { loadMenuVisibility } from '../control/controlStore';

/** 어드민 전용 메뉴 항목 key 목록 — 비어드민 계정에서는 숨깁니다. */
export const ADMIN_ONLY_ITEM_KEYS = new Set(['advertiser-permission']);

/**
 * 지금 로그인한 계정이 볼 수 있는 대메뉴 목록입니다. 사이드바와 상단 메뉴 검색이 같이 씁니다.
 * - 광고주 계정: 구독 등급(tier)별 메뉴만
 * - 내부 계정: universeMenuGroups 중 관리자 전용·메뉴 노출 설정을 반영한 것
 */
export function useVisibleMenuGroups(): UniverseMenuGroup[] {
  const { isAdmin, user } = useAuth();

  // 관리자 > 메뉴 노출 설정을 실제로 반영합니다. 라우트 자체는 지우지 않고 사이드바
  // 목록에서만 숨기는 방식입니다("노출 정책"이지 "접근 차단"이 아님).
  const [menuRevision, setMenuRevision] = useState(0);
  useEffect(() => {
    const bump = () => setMenuRevision(v => v + 1);
    window.addEventListener('howtom:control-changed', bump);
    return () => window.removeEventListener('howtom:control-changed', bump);
  }, []);
  const menuVisibility = useMemo(() => loadMenuVisibility(), [menuRevision]);

  // 광고주 계정: tier 1(VIEW) → 기본 운영 데이터, tier 2(INSIGHT) → 분석·AI·자동화, tier 3(CONTENT PRO) → 콘텐츠
  const advertiserGroups = useMemo((): UniverseMenuGroup[] => {
    // 구독이 아직 설정되지 않은 광고주(등급 0·미설정)도 기본 운영 메뉴(VIEW 수준)는 보여줍니다.
    // 그렇지 않으면 홈에서는 데이터가 보이는데 좌측 메뉴가 통째로 비어 보입니다.
    // (INSIGHT 이상 기능은 서버에서도 등급을 다시 확인합니다.)
    const tier = Math.max(user?.tier ?? 0, 1);
    const groups: UniverseMenuGroup[] = [];
    if (tier >= 1) {
      groups.push({
        key: 'operations', label: '광고 운영', path: '/dashboard', planet: 'jupiter',
        items: [
          { key: 'dashboard', label: '대시보드', path: '/dashboard', icon: 'dashboard' },
          { key: 'kpi-goals', label: 'KPI 관리', path: '/kpi-goals', icon: 'target' },
          { key: 'campaigns', label: '캠페인 관리', path: '/campaigns', icon: 'campaigns' },
          { key: 'keywords', label: '키워드 관리', path: '/keywords', icon: 'keyword-analysis' },
          { key: 'creatives', label: '소재 관리', path: '/creatives', icon: 'creative-library' },
        ],
      });
    }
    if (tier >= 2) {
      groups.push({
        key: 'insights', label: '분석·AI', path: '/insights', planet: 'neptune',
        items: [
          { key: 'integrated-performance', label: '통합 성과 분석', path: '/insights/performance', icon: 'trend' },
          { key: 'media-analysis', label: '매체별 분석', path: '/insights/media', icon: 'trend' },
          { key: 'campaign-analysis', label: '캠페인 분석', path: '/insights/campaigns', icon: 'campaigns' },
          { key: 'creative-analysis', label: '소재 분석', path: '/insights/creatives', icon: 'creative-library' },
          { key: 'budget-recommendations', label: '예산 추천', path: '/budget-recommendations', icon: 'trend' },
          { key: 'ai-recommendations', label: 'AI 추천', path: '/insights/ai-recommendations', icon: 'automation-rules' },
        ],
      });
    }
    if (tier >= 1) {
      groups.push({
        key: 'reports', label: '보고서', path: '/report-center', planet: 'pluto',
        items: [
          { key: 'report-center', label: '보고서', path: '/report-center', prefixPath: '/report-center', icon: 'reports' },
          { key: 'ad-data', label: '일간 광고 데이터', path: '/reports', icon: 'reports' },
        ],
      });
    }
    if (tier >= 3) {
      groups.push({
        key: 'content', label: '콘텐츠', path: '/content', planet: 'saturn',
        items: [
          { key: 'content-studio', label: '콘텐츠 제작소', path: CONTENT_STUDIO_URL, icon: 'dashboard', external: true },
        ],
      });
    }
    if (tier >= 2) {
      groups.push({
        key: 'automation', label: '자동화', path: '/automation/overview', planet: 'mars',
        items: [
          { key: 'automation-overview', label: '자동화 현황', path: '/automation/overview', icon: 'automation-rules' },
        ],
      });
    }
    return groups;
  }, [user?.tier]);

  return useMemo(() => {
    const groups = user?.isAdvertiserAccount
      ? advertiserGroups
      : universeMenuGroups
        .filter(group => !group.adminOnly || isAdmin)
        .filter(group => menuVisibility[group.label] !== false);
    return groups.map(group => ({
      ...group,
      items: group.items.filter(item => isAdmin || !ADMIN_ONLY_ITEM_KEYS.has(item.key)),
    }));
  }, [isAdmin, menuVisibility, user?.isAdvertiserAccount, advertiserGroups]);
}
