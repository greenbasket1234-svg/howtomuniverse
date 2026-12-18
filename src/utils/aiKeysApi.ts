import { apiFetch } from '../hooks/useApi';

export type AiKeyProvider = 'openai' | 'anthropic';

export type AdvertiserAiKeyRow = {
  advertiserId: string;
  advertiserName: string;
  connected: boolean;
  provider?: AiKeyProvider;
  providerLabel?: string;
  /** 앞부분 + 끝 4자리. 키 원문은 서버가 절대 돌려주지 않습니다. */
  keyHint?: string;
  model?: string;
  defaultModel?: string;
  lastCheckedAt?: string | null;
  lastError?: string | null;
  updatedAt?: string;
  updatedByName?: string | null;
  ok?: boolean;
};

export type AiKeysList = {
  encryptionReady: boolean;
  company: { configured: boolean; provider: AiKeyProvider };
  defaultModels: Record<AiKeyProvider, string>;
  items: AdvertiserAiKeyRow[];
};

export type AiUsageRow = {
  advertiserId: string | null;
  advertiserName: string;
  calls: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  advertiserKeyCalls: number;
  companyKeyCalls: number;
  providers: string[];
  features: { label: string; calls: number }[];
};

const enc = encodeURIComponent;

export const aiKeysApi = {
  list: () => apiFetch<AiKeysList>('/ai-keys'),
  connect: (advertiserId: string, input: { provider: AiKeyProvider; apiKey: string; model?: string }) =>
    apiFetch<AdvertiserAiKeyRow>(`/ai-keys/${enc(advertiserId)}`, { method: 'PUT', body: JSON.stringify(input) }),
  check: (advertiserId: string) => apiFetch<AdvertiserAiKeyRow>(`/ai-keys/${enc(advertiserId)}/check`, { method: 'POST' }),
  disconnect: (advertiserId: string) => apiFetch<AdvertiserAiKeyRow>(`/ai-keys/${enc(advertiserId)}`, { method: 'DELETE' }),
  usageByAdvertiser: (days = 30) => apiFetch<{ days: number; items: AiUsageRow[] }>(`/ai-usage/by-advertiser?days=${days}`),
};
