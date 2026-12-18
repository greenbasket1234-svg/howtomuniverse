/**
 * 광고주마다 "무엇으로 성과를 판단하는지"(핵심 KPI)를 정합니다.
 *  - revenue: 매출·ROAS로 판단 (쇼핑몰 등 커머스형)
 *  - db: DB(리드) 수·DB당 단가로 판단 (이사·렌트카 등 상담형)
 *
 * 우선순위
 *  1) 광고 운영 > KPI·예산(KPI 관리)에 그 광고주 목표가 있으면 그 목표 유형(ROAS → 매출, CPA·CPC → DB)
 *  2) 광고주 설정의 운영 유형(커머스형 → 매출, 상담형 → DB)
 *  3) 둘 다 없으면 데이터로 추정: 매출이 잡히면 매출, 아니면 DB
 *
 * 1)·2)는 지금 브라우저 저장소(localStorage)에 저장돼 있어 같은 키를 그대로 읽습니다
 * (KPI 관리: OperationsCenterPages.tsx의 adcc-kpi-brands-*, 광고주 설정: utils/advertiserSettings.ts).
 */
import { loadAdvertiserSettings } from './advertiserSettings';
import { normalizeAdvertiserName } from './advertiserMatch';

export type KpiMode = 'revenue' | 'db';
export type KpiSource = 'kpi' | 'preset' | 'auto' | 'manual';

const KPI_KEYS = ['adcc-kpi-brands-admin-v1', 'adcc-kpi-brands-v1'];

function sameName(a: string, b: string) {
  const x = normalizeAdvertiserName(a), y = normalizeAdvertiserName(b);
  return !!x && !!y && x === y;
}

function kpiGoalTypeFor(advertiserName: string): string | null {
  for (const key of KPI_KEYS) {
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(list)) continue;
      const hit = list.find((b: { name?: string; goalType?: string }) => b?.name && sameName(b.name, advertiserName));
      if (hit?.goalType) return String(hit.goalType);
    } catch { /* 저장값이 깨져 있으면 무시 */ }
  }
  return null;
}

/** 설정(KPI 목표·광고주 운영 유형)에서 정해진 KPI. 정해진 게 없으면 null */
export function configuredKpiMode(advertiserName: string | undefined | null): { mode: KpiMode; source: KpiSource } | null {
  if (!advertiserName) return null;
  const goal = kpiGoalTypeFor(advertiserName);
  if (goal) return { mode: goal === 'ROAS' ? 'revenue' : 'db', source: 'kpi' };
  const settings = loadAdvertiserSettings();
  const preset = Object.values(settings).find(s => s?.advertiserName && sameName(s.advertiserName, advertiserName))?.preset;
  if (preset === '커머스형') return { mode: 'revenue', source: 'preset' };
  if (preset === '상담형') return { mode: 'db', source: 'preset' };
  return null;
}

/** 설정이 없을 때 데이터로 추정: 매출이 있으면 매출형, 없으면 DB형 */
export function guessKpiMode(revenue: number): KpiMode {
  return revenue > 0 ? 'revenue' : 'db';
}

export const KPI_MODE_LABEL: Record<KpiMode, string> = { revenue: '매출·ROAS', db: 'DB 수·DB당 단가' };
export const KPI_SOURCE_LABEL: Record<KpiSource, string> = { kpi: 'KPI 관리 목표', preset: '광고주 운영 유형', auto: '데이터로 자동 판단', manual: '직접 선택' };

/**
 * 화면에 보이는 광고주들이 모두 DB형인지 판단합니다(대시보드 상단 지표용).
 * 광고비나 매출이 있는 광고주만 봅니다(데이터 없는 광고주가 섞여 판단을 흐리지 않도록).
 * 하나도 없으면 광고주가 하나일 때만 그 광고주로 판단합니다.
 * 모두 DB형이면 {mode:'db'}, 하나라도 매출형이거나 판단할 광고주가 없으면 null(기존 전환·ROAS 화면 유지).
 */
export function scopeDbKpi(
  items: { name: string; spend: number; revenue: number }[],
  configured: (name: string) => { mode: KpiMode; source: KpiSource } | null = configuredKpiMode,
): { mode: 'db'; source: KpiSource | 'mixed'; name: string | null } | null {
  const active = items.filter(i => i.spend > 0 || i.revenue > 0);
  const scope = active.length ? active : items.length === 1 ? items : [];
  if (!scope.length) return null;
  const decided = scope.map(i => configured(i.name) || { mode: guessKpiMode(i.revenue), source: 'auto' as KpiSource });
  if (!decided.every(d => d.mode === 'db')) return null;
  const sources = new Set(decided.map(d => d.source));
  return { mode: 'db', source: sources.size === 1 ? decided[0].source : 'mixed', name: scope.length === 1 ? scope[0].name : null };
}
