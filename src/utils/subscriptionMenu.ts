import { defaultAdvertiserMenuKeys, readMenuKeys } from '../data/advertiserMenu';
import { tierFromPlanName } from '../pages/AdvertiserMenuAccess';

export const META_LEADS_MENU_KEY = 'meta-leads';

/** 광고주 계정의 메타 잠재고객 메뉴가 열려 있는지(entitlements.menuKeys에 'meta-leads'). */
export function metaLeadsOpen(entitlements: unknown): boolean {
  return Boolean(readMenuKeys(entitlements)?.includes(META_LEADS_MENU_KEY));
}
/** 메타 잠재고객 켜고 끌 때 저장할 메뉴 목록. 메뉴를 한 번도 고르지 않았으면 등급 기본 메뉴에서 시작합니다. */
export function menuKeysWithMetaLeads(entitlements: unknown, planName: string | null | undefined, on: boolean): string[] {
  const base = readMenuKeys(entitlements) ?? defaultAdvertiserMenuKeys(tierFromPlanName(planName));
  const rest = base.filter(key => key !== META_LEADS_MENU_KEY);
  return on ? [...rest, META_LEADS_MENU_KEY] : rest;
}

