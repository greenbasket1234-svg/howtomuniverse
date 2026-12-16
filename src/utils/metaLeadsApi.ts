import { apiFetch } from '../hooks/useApi';
import { API_BASE } from '../config/runtime';

/** 광고 운영 > DB 데이터 > 메타 잠재고객 (서버 /api/meta-leads, lib/metaLeads.mjs와 같은 모양) */
export type MetaLeadForm = {
  id: string;
  name: string;
  status: string;
  createdTime: string | null;
  leadsCount: number | null;
  pageId: string;
  pageName: string;
  questions: { key: string; label: string; type: string }[];
};

export type MetaLeadFormsResponse = { forms: MetaLeadForm[]; pages: { id: string; name: string }[]; errors: string[]; noAccount: boolean };

export type MetaLeadsResponse = {
  form: { id: string; name: string; pageName: string; status: string };
  from: string;
  to: string;
  header: string[];
  rows: string[][];
  count: number;
  truncated: boolean;
  adFieldsMissing: boolean;
  max: number;
};

export type MetaLeadsStatus = { configured: boolean; checked: boolean; required?: string[]; missing?: string[]; error?: string };

export type MetaLeadDownload = { id: string; createdAt: string; actor: string; formName: string; rowCount: number; format: string; from: string; to: string };

export type MetaLeadSheetSync = {
  id: string; formId: string; formName: string; spreadsheetId: string; spreadsheetTitle: string; sheetName: string; columns: string[];
  startDate: string; enabled: boolean; lastRunAt: string | null; lastTriedAt: string | null; lastSent: number; totalSent: number; lastError: string | null;
  mode: 'columns' | 'match'; matchHeader: string[]; matchMapping: (string | null)[]; matchFormats: MetaLeadMatchFormats;
};
export type MetaLeadMatchFormats = { created: 'h' | 'hh' | 'date'; platform: 'code' | 'ko'; phone: 'digits' | 'plus' | 'local' | 'local-dash' };
export type MetaLeadSheetHeaderResponse = {
  title: string; tabs: string[]; tabFound: boolean; sheetName?: string; header?: string[]; mapping?: (string | null)[];
  formats?: MetaLeadMatchFormats; nextRow?: number; filledRows?: number; error?: string;
};
export type MetaLeadSheetSyncsResponse = { configured: boolean; serviceAccountEmail: string; canManage: boolean; syncs: MetaLeadSheetSync[] };
export type MetaLeadSheetRunResult = { sent: number; error: string | null; skipped?: boolean };
export type MetaLeadSheetSyncInput = {
  formId: string; sheetUrl: string; sheetName: string; columns: string[]; startDate: string;
  mode?: 'columns' | 'match'; mapping?: (string | null)[]; formats?: MetaLeadMatchFormats; sendNow?: boolean;
};

/** 시트에 보낼 수 있는 열(서버 lib/metaLeadSheets.mjs의 sheetColumnOptions와 같은 순서·key) */
export function sheetColumnOptions(questions: MetaLeadForm['questions']): { key: string; label: string }[] {
  const q = questions.filter(x => x.key).map(x => ({ key: `q:${x.key}`, label: x.label || x.key }));
  return [
    { key: 'created', label: '접수 시각' }, ...q,
    { key: 'campaign', label: '캠페인' }, { key: 'adset', label: '광고 세트' }, { key: 'ad', label: '광고' },
    { key: 'organic', label: '유입' }, { key: 'platform', label: '플랫폼' }, { key: 'lead_id', label: '리드 ID' },
  ];
}

const q = (params: Record<string, string>) => new URLSearchParams(params).toString();

export const metaLeadsApi = {
  status: () => apiFetch<MetaLeadsStatus>('/meta-leads/status'),
  forms: (advertiserId: string, fresh = false) => apiFetch<MetaLeadFormsResponse>(`/meta-leads/forms?${q({ advertiserId, ...(fresh ? { fresh: '1' } : {}) })}`),
  leads: (advertiserId: string, formId: string, from: string, to: string) => apiFetch<MetaLeadsResponse>(`/meta-leads/leads?${q({ advertiserId, formId, from, to })}`),
  sheetSyncs: (advertiserId: string) => apiFetch<MetaLeadSheetSyncsResponse>(`/meta-leads/sheet-syncs?${q({ advertiserId })}`),
  saveSheetSync: (advertiserId: string, input: MetaLeadSheetSyncInput) =>
    apiFetch<{ sync: MetaLeadSheetSync; result: MetaLeadSheetRunResult }>(`/meta-leads/sheet-syncs?${q({ advertiserId })}`, { method: 'POST', body: JSON.stringify(input) }),
  readSheetHeader: (advertiserId: string, input: { formId: string; sheetUrl: string; sheetName: string }) =>
    apiFetch<MetaLeadSheetHeaderResponse>(`/meta-leads/sheet-syncs/header?${q({ advertiserId })}`, { method: 'POST', body: JSON.stringify(input) }),
  runSheetSync: (advertiserId: string, id: string) =>
    apiFetch<{ sync: MetaLeadSheetSync; result: MetaLeadSheetRunResult }>(`/meta-leads/sheet-syncs/run?${q({ advertiserId, id })}`, { method: 'POST' }),
  setSheetSyncEnabled: (advertiserId: string, id: string, enabled: boolean) =>
    apiFetch<{ sync: MetaLeadSheetSync }>(`/meta-leads/sheet-syncs/enabled?${q({ advertiserId, id })}`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  deleteSheetSync: (advertiserId: string, id: string) => apiFetch<{ ok: true }>(`/meta-leads/sheet-syncs?${q({ advertiserId, id })}`, { method: 'DELETE' }),
  downloads: (advertiserId: string) => apiFetch<MetaLeadDownload[]>(`/meta-leads/downloads?${q({ advertiserId })}`),
  /** 서버가 파일을 만들고 내려받기 기록을 남깁니다. 브라우저에 파일로 저장합니다. */
  async download(advertiserId: string, formId: string, from: string, to: string, format: 'xlsx' | 'csv') {
    let token: string | null = null;
    try { token = localStorage.getItem('acc_token'); } catch { token = null; }
    const res = await fetch(`${API_BASE}/meta-leads/export?${q({ advertiserId, formId, from, to, format })}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      throw new Error(data.error || '내려받지 못했어요.');
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const name = match ? decodeURIComponent(match[1]) : `meta-leads.${format}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
