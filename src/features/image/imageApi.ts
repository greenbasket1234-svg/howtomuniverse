import { apiFetch } from '../../hooks/useApi';

export type ImagePlanInput = {
  visualType?: string;
  subject?: string;
  background?: string;
  mainText?: string;
  ratio?: string;
  extraPrompt?: string;
};

export type GeneratedImage = { url: string | null; base64: string | null; mimeType?: string; revisedPrompt: string };
export type ImageAiStatus = { configured: boolean; provider: string | null; squareOnly?: boolean };

export const imageApi = {
  aiStatus: () => apiFetch<ImageAiStatus>('/images/ai-status'),
  generate: (plan: ImagePlanInput) =>
    apiFetch<{ generator: string; images: GeneratedImage[]; prompt: string }>('/images/generate', {
      method: 'POST',
      body: JSON.stringify(plan),
    }),
};
