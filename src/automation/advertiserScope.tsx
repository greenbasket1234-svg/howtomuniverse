import { useMemo } from 'react';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserMatcher } from '../analytics/recommendations/recommendationSections';
import type { AutomationNotification, AutomationRule, AutomationRun } from './automationApi';

/**
 * 자동화 화면(현황·예약 작업·작업 흐름·알림·광고 문구·보고서·실행 기록)이 상단 광고주 선택을 따르게 합니다.
 * 예전엔 예약 작업 화면에만 따로 "전체 광고주" 칸이 있었고, 나머지 탭은 광고주를 아예 거르지 않아서
 * 상단에서 리얼메타를 골라도 다른 광고주 예약이 섞여 보였습니다(2026-12-20).
 *
 * 상단 값과 이름이 정확히 같은 광고주가 있으면 그 광고주만, 없으면 이름에 들어간 광고주를 봅니다
 * (AI 추천 점검 후보와 같은 기준). 광고주를 골랐을 때 광고주가 정해지지 않은 공통 규칙·기록은 숨깁니다.
 */
export type AutomationAdvertiserScope = {
  label: string;
  active: boolean;
  matches: (advertiserId?: string | null, advertiserName?: string | null) => boolean;
  rule: (rule: AutomationRule) => boolean;
  run: (run: AutomationRun) => boolean;
  notice: (n: AutomationNotification) => boolean;
};

export function buildAutomationAdvertiserScope(filterValue: string, advertisers: { id: string | number; name: string }[]): AutomationAdvertiserScope {
  const label = (filterValue || '').trim();
  if (!label) {
    const all = () => true;
    return { label: '', active: false, matches: all, rule: all, run: all, notice: all };
  }
  const nameMatch = advertiserMatcher(label, advertisers.map(a => a.name));
  const nameById = new Map(advertisers.map(a => [String(a.id), a.name]));
  const matches = (advertiserId?: string | null, advertiserName?: string | null) => {
    if (advertiserId != null && advertiserId !== '') {
      const known = nameById.get(String(advertiserId));
      if (known !== undefined) return nameMatch(known);
    }
    return !!advertiserName && nameMatch(advertiserName);
  };
  return {
    label,
    active: true,
    matches,
    rule: r => matches(r.advertiser_id, r.config?.advertiserName),
    run: r => matches(r.advertiser_id, null),
    notice: n => matches(n.advertiser_id, null),
  };
}

export function useAutomationAdvertiserScope(): AutomationAdvertiserScope {
  const [advs] = useAdvertisers();
  const { filterValue } = useAdvertiserFilter();
  return useMemo(() => buildAutomationAdvertiserScope(filterValue, advs), [filterValue, advs]);
}

/** 지금 어떤 광고주 기준으로 보고 있는지 알려주는 표시(바꾸기는 상단 광고주 선택에서). */
export function AdvertiserScopeBadge({ scope }: { scope: AutomationAdvertiserScope }) {
  return <span className="ai-rec-advertiser automation-scope-badge" title="상단 광고주 선택에서 바꿀 수 있어요">
    {scope.active ? <>광고주 <b>{scope.label}</b></> : <>광고주 전체 <small>(상단에서 고르면 그 광고주만 보여요)</small></>}
  </span>;
}
