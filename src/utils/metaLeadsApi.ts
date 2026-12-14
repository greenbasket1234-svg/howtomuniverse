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

const q = (params: Record<string, string>) => new URLSearchParams(params).toString();

export const metaLeadsApi = {
  status: () => apiFetch<MetaLeadsStatus>('/meta-leads/status'),
  forms: (advertiserId: string, fresh = false) => apiFetch<MetaLeadFormsResponse>(`/meta-leads/forms?${q({ advertiserId, ...(fresh ? { fresh: '1' } : {}) })}`),
  leads: (advertiserId: string, formId: string, from: string, to: string) => apiFetch<MetaLeadsResponse>(`/meta-leads/leads?${q({ advertiserId, formId, from, to })}`),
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
