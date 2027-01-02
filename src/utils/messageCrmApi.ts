import { apiFetch } from '../hooks/useApi';

/** 플러스 서비스 > 카카오 메시지 CRM (서버 /api/message-crm, lib/messageCrm.mjs와 같은 모양) */
export type CrmKind = 'alimtalk' | 'brand' | 'sms' | 'sms_ad';
export const CRM_KIND_SHORT: Record<CrmKind, string> = { alimtalk: '알림톡', brand: '브랜드 메시지', sms: '안내 문자', sms_ad: '광고 문자' };
export const isAdKind = (k: CrmKind) => k === 'brand' || k === 'sms_ad';
export const isSmsKind = (k: CrmKind) => k === 'sms' || k === 'sms_ad';
/** 문자 길이(바이트). 서버 smsBytes와 같은 기준: 90까지 단문, 넘으면 장문 */
export const smsBytes = (text: string) => [...text].reduce((n, ch) => n + ((ch.codePointAt(0) ?? 0) < 128 ? 1 : 2), 0);
export type CrmProviderStatus = { name: string; label: string; configured: boolean; missing: string[] };
export type CrmProviderCheck = { channels: { id: string; channelId: string; name: string; usable: boolean }[]; costs: { alimtalk: number | null; brand: number | null; sms: number | null; lms: number | null }; senders: { number: string; name: string; status: string }[] };
export type CrmSettings = {
  pfId: string; channelName: string; optOutLine: string; optOutValid: boolean;
  alimtalkPrice: number | null; brandPrice: number | null; smsSender: string; smsPrice: number | null; lmsPrice: number | null; updatedAt: string | null;
};
export type CrmOverview = {
  advertiserName: string;
  provider: CrmProviderStatus;
  settings: CrmSettings;
  counts: { total: number; consented: number; opted_out: number };
  canEdit: boolean; canApprove: boolean; isAdvertiser: boolean;
  adWindowOpen: boolean;
  variables: string[];
};
export type CrmCustomer = {
  customerId: string; phone: string; name: string; tags: string[]; source: string;
  marketingConsent: boolean; consentSource: string; consentAt: string | null;
  optedOutAt: string | null; optOutSource: string; consentRecheckDue: boolean; memo: string; createdAt: string | null;
};
export type CrmCustomerList = { items: CrmCustomer[]; total: number; offset: number; pageSize: number; tags: { tag: string; count: number }[] };
export type CrmTemplate = {
  templateId: string; kind: CrmKind; kindLabel: string; name: string; body: string; buttonName: string; buttonUrl: string;
  providerTemplateId: string; reviewStatus: 'draft' | 'requested' | 'approved' | 'rejected'; reviewLabel: string;
  sendable: boolean; archived: boolean; updatedAt: string | null;
};
export type CrmCampaignStatus = 'draft' | 'requested' | 'approved' | 'sending' | 'done' | 'failed' | 'cancelled' | 'rejected';
export type CrmCampaign = {
  campaignId: string; advertiserId: string; templateId: string | null; kind: CrmKind; kindLabel: string; title: string; body: string;
  buttonName: string; buttonUrl: string; tags: string[]; scheduledAt: string | null; status: CrmCampaignStatus; statusLabel: string;
  requestedByName: string; approvedByName: string; approvedAt: string | null; decisionNote: string;
  recipientCount: number; successCount: number; failCount: number; unitPrice: number | null; cost: number | null;
  startedAt: string | null; finishedAt: string | null; lastError: string; createdByName: string; createdAt: string | null;
};
export type CrmRecipient = { recipientId: string; name: string; phone: string; status: string; statusLabel: string; statusCode: string; statusMessage: string; sentAt: string | null };
export type CrmImportResult = { inserted: number; updated: number; consented: number; keptOptOut: number; invalidCount?: number; invalidRows?: number[]; duplicates?: number; consentWithoutSource?: number; noPhone?: number };
export type CrmMetaPreview = { dryRun: true; formName: string; leadCount: number; customerCount: number; noPhone: number; consentKeys: string[]; phoneQuestion: string; consentCount: number };

const q = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
const post = <T,>(path: string, body: Record<string, unknown>, method = 'POST') => apiFetch<T>(path, { method, body: JSON.stringify(body) });

export const messageCrmApi = {
  overview: (advertiserId: string) => apiFetch<CrmOverview>(`/message-crm/overview?${q({ advertiserId })}`),
  providerCheck: (advertiserId: string) => apiFetch<CrmProviderCheck>(`/message-crm/provider-check?${q({ advertiserId })}`),
  saveSettings: (advertiserId: string, settings: Partial<Record<keyof CrmSettings, unknown>>) =>
    post<{ settings: CrmSettings }>('/message-crm/settings', { advertiserId, ...settings }, 'PUT'),
  customers: (advertiserId: string, filter: { q?: string; tag?: string; consent?: string; offset?: number } = {}) =>
    apiFetch<CrmCustomerList>(`/message-crm/customers?${q({ advertiserId, ...filter })}`),
  addCustomer: (advertiserId: string, c: { phone: string; name?: string; tags?: string; marketingConsent?: boolean; consentSource?: string; memo?: string }) =>
    post<{ ok: true }>('/message-crm/customers', { advertiserId, ...c }),
  importCustomers: (advertiserId: string, payload: { rows: Record<string, unknown>[]; columns: { phone: string; name?: string; consent?: string; tags?: string }; consentSource?: string; tags?: string }) =>
    post<CrmImportResult>('/message-crm/customers/import', { advertiserId, ...payload }),
  importMeta: (advertiserId: string, payload: { formId: string; from?: string; to?: string; consentKey?: string; dryRun: boolean }) =>
    post<CrmMetaPreview & CrmImportResult>('/message-crm/customers/import-meta', { advertiserId, ...payload }),
  updateCustomer: (advertiserId: string, id: string, patch: { name?: string; tags?: string[]; memo?: string }) =>
    post<{ customer: CrmCustomer }>(`/message-crm/customers/${id}`, { advertiserId, ...patch }, 'PATCH'),
  setConsent: (advertiserId: string, id: string, action: 'opt_in' | 'opt_out', source: string) =>
    post<{ customer: CrmCustomer }>(`/message-crm/customers/${id}/consent`, { advertiserId, action, source }),
  deleteCustomer: (advertiserId: string, id: string) => apiFetch<{ ok: true }>(`/message-crm/customers/${id}?${q({ advertiserId })}`, { method: 'DELETE' }),
  templates: (advertiserId: string, archived = false) => apiFetch<{ items: CrmTemplate[] }>(`/message-crm/templates?${q({ advertiserId, archived: archived ? 1 : undefined })}`),
  saveTemplate: (advertiserId: string, t: Partial<CrmTemplate> & { kind?: CrmKind }, id?: string) =>
    id ? post<{ template: CrmTemplate }>(`/message-crm/templates/${id}`, { advertiserId, ...t }, 'PATCH')
      : post<{ template: CrmTemplate }>('/message-crm/templates', { advertiserId, ...t }),
  archiveTemplate: (advertiserId: string, id: string, archived: boolean) => post<{ template: CrmTemplate }>(`/message-crm/templates/${id}`, { advertiserId, archived }, 'PATCH'),
  audienceCount: (advertiserId: string, kind: CrmKind, tags: string[]) => apiFetch<{ count: number }>(`/message-crm/audience-count?${q({ advertiserId, kind, tags: tags.join(',') })}`),
  campaigns: (advertiserId: string) => apiFetch<{ items: CrmCampaign[] }>(`/message-crm/campaigns?${q({ advertiserId })}`),
  campaign: (advertiserId: string, id: string) => apiFetch<{ campaign: CrmCampaign; recipients: CrmRecipient[]; statusCounts: Record<string, number> }>(`/message-crm/campaigns/${id}?${q({ advertiserId })}`),
  requestCampaign: (advertiserId: string, c: { templateId: string; title?: string; tags: string[]; scheduledAt?: string | null }) =>
    post<{ campaign: CrmCampaign }>('/message-crm/campaigns', { advertiserId, ...c }),
  campaignAction: (advertiserId: string, id: string, action: 'approve' | 'reject' | 'cancel' | 'refresh', note?: string) =>
    post<{ campaign: CrmCampaign }>(`/message-crm/campaigns/${id}/${action}`, { advertiserId, note }),
};

export function isCrmPlanError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { status?: number }).status === 402);
}

/** 한국 시간 기준 광고 발송 가능 시각인지(서버 adSendAllowedAt과 같은 기준: 08:00~20:50) */
export function adWindowOk(date: Date): boolean {
  const kst = new Date(date.getTime() + 9 * 3600 * 1000);
  const m = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  return m >= 8 * 60 && m <= 20 * 60 + 50;
}
