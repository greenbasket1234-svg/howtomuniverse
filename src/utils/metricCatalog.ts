// 보고서 관리(AdvertiserDailyReportPage)의 '지표·매체 관리'에서 고치는 회사 공통 매체·지표 목록입니다.
// 진짜 값은 서버(tenants.report_metric_catalog)에 있고, localStorage는 화면을 바로 그리기 위한 사본입니다.
// 예전에는 설정 > 지표 설정에서 브라우저에만 저장했습니다. 서버에 아직 저장된 적이 없으면
// 이 브라우저에 남아 있던 값을 한 번 서버로 올립니다(권한이 있는 직원일 때만).
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../hooks/useApi';

const CUSTOM_PLATFORMS_KEY = 'adcc-custom-platforms-v1';
const METRIC_LABEL_OVERRIDES_KEY = 'adcc-metric-label-overrides-v1';
const CUSTOM_METRICS_KEY = 'adcc-custom-metrics-v1';

export type CustomMetricDefinition = { id:string; name:string; formula:string; unit:string; description:string; direction?: 'up' | 'down' | 'neutral'; aggregationType?: 'sum' | 'ratio' | 'average' | 'last' };

export function loadCustomPlatforms(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PLATFORMS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export function saveCustomPlatforms(names: string[]) {
  try { localStorage.setItem(CUSTOM_PLATFORMS_KEY, JSON.stringify(names)); } catch { /* ignore */ }
}

export function loadMetricLabelOverrides(): Record<string, string> {
  try {
    const raw = localStorage.getItem(METRIC_LABEL_OVERRIDES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}

export function saveMetricLabelOverrides(overrides: Record<string, string>) {
  try { localStorage.setItem(METRIC_LABEL_OVERRIDES_KEY, JSON.stringify(overrides)); } catch { /* ignore */ }
}


export function loadCustomMetrics(): CustomMetricDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_METRICS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export function saveCustomMetrics(metrics: CustomMetricDefinition[]) {
  try { localStorage.setItem(CUSTOM_METRICS_KEY, JSON.stringify(metrics)); } catch { /* ignore */ }
}

// 커스텀 지표의 수식(예: "revenue / spend * 100")을 안전하게 계산합니다.
// 숫자·괄호·사칙연산·지표 키(영문/숫자/밑줄)만 허용해서, 수식에 다른 코드가 섞여 들어갈 수 없게 막습니다.
export function evaluateFormula(formula: string, values: Record<string, number>): number | null {
  if (!formula || !/^[a-zA-Z0-9_+\-*/().\s]+$/.test(formula)) return null;
  try {
    const keys = Object.keys(values);
    const fn = new Function(...keys, `"use strict"; return (${formula});`);
    const result = fn(...keys.map(k => values[k]));
    return typeof result === 'number' && Number.isFinite(result) ? result : null;
  } catch { return null; }
}

export type ReportMetricCatalog = { platforms: string[]; labelOverrides: Record<string, string>; customMetrics: CustomMetricDefinition[] };
export const REPORT_METRIC_CATALOG_EVENT = 'howtom:report-metric-catalog-changed';

function readLocalCatalog(): ReportMetricCatalog {
  return { platforms: loadCustomPlatforms(), labelOverrides: loadMetricLabelOverrides(), customMetrics: loadCustomMetrics() };
}
function writeLocalCatalog(catalog: ReportMetricCatalog) {
  saveCustomPlatforms(catalog.platforms);
  saveMetricLabelOverrides(catalog.labelOverrides);
  saveCustomMetrics(catalog.customMetrics);
  try { window.dispatchEvent(new CustomEvent(REPORT_METRIC_CATALOG_EVENT, { detail: catalog })); } catch { /* ignore */ }
}
function isEmptyCatalog(c: ReportMetricCatalog) {
  return !c.platforms.length && !Object.keys(c.labelOverrides).length && !c.customMetrics.length;
}
function normalizeCatalog(raw: unknown): ReportMetricCatalog {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ReportMetricCatalog>;
  return {
    platforms: Array.isArray(r.platforms) ? r.platforms.map(String) : [],
    labelOverrides: r.labelOverrides && typeof r.labelOverrides === 'object' ? r.labelOverrides as Record<string, string> : {},
    customMetrics: Array.isArray(r.customMetrics) ? r.customMetrics as CustomMetricDefinition[] : [],
  };
}

type CatalogResponse = { catalog: unknown; canEdit: boolean };

/** 서버에 저장합니다. 성공하면 이 브라우저 사본도 바꾸고 화면들에 알립니다. */
export async function saveReportMetricCatalog(catalog: ReportMetricCatalog): Promise<ReportMetricCatalog> {
  const res = await apiFetch<CatalogResponse>('/api/report-metric-catalog', { method: 'PUT', body: JSON.stringify(catalog) });
  const saved = normalizeCatalog(res.catalog);
  writeLocalCatalog(saved);
  return saved;
}

/**
 * 회사 공통 매체·지표 목록을 서버에서 읽어 옵니다. 읽기 전에는 이 브라우저 사본을 먼저 보여줍니다.
 * canEdit이 false인 사람(광고주 계정 등)은 보기만 할 수 있습니다.
 */
export function useReportMetricCatalog() {
  const [catalog, setCatalog] = useState<ReportMetricCatalog>(() => readLocalCatalog());
  const [canEdit, setCanEdit] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<ReportMetricCatalog>).detail;
      if (detail) setCatalog(detail);
    };
    window.addEventListener(REPORT_METRIC_CATALOG_EVENT, onChange);
    apiFetch<CatalogResponse>('/api/report-metric-catalog')
      .then(async (res) => {
        if (!alive) return;
        setCanEdit(Boolean(res.canEdit));
        if (res.catalog) { const server = normalizeCatalog(res.catalog); writeLocalCatalog(server); setCatalog(server); return; }
        // 서버에 아직 아무것도 없으면, 예전 설정 화면에서 이 브라우저에 저장해 둔 값을 한 번 올립니다.
        const local = readLocalCatalog();
        if (res.canEdit && !isEmptyCatalog(local)) {
          try { const saved = await saveReportMetricCatalog(local); if (alive) setCatalog(saved); } catch { /* 다음에 다시 시도합니다 */ }
        }
      })
      .catch(() => { /* 서버를 못 읽으면 이 브라우저 사본으로 계속 보여줍니다 */ })
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; window.removeEventListener(REPORT_METRIC_CATALOG_EVENT, onChange); };
  }, []);

  const save = useCallback(async (next: ReportMetricCatalog) => {
    const saved = await saveReportMetricCatalog(next);
    setCatalog(saved);
    return saved;
  }, []);

  return { catalog, canEdit, loaded, save };
}
