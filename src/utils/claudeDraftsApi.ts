import { apiFetch } from '../hooks/useApi';

/** 보고서 > 클로드 초안(lib/claudeDrafts.mjs). 직원이 Claude(HOWTOM 연결)로 저장한 보고서 문장·광고 문구입니다. 직원에게만 옵니다. */
export type ClaudeDraftKind = 'report-insights' | 'ad-copy';
export type AdCopyVariantDraft = { headline: string; description: string; body: string; cta: string };
export type ClaudeDraft = {
  id: string; advertiserId: string; advertiserName: string; kind: ClaudeDraftKind; kindLabel: string;
  month: string | null; title: string; note: string; createdBy: string | null; createdAt: string;
  lines?: string[]; channel?: string; product?: string; variants?: AdCopyVariantDraft[];
};

export const CLAUDE_DRAFT_KIND_LABEL: Record<ClaudeDraftKind, string> = { 'report-insights': '보고서 문장', 'ad-copy': '광고 문구' };

export const claudeDraftsApi = {
  list: (filter: { advertiserId?: string; kind?: ClaudeDraftKind; month?: string } = {}) => {
    const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
    return apiFetch<{ drafts: ClaudeDraft[] }>(`/claude-drafts${qs ? `?${qs}` : ''}`).then(r => r.drafts);
  },
  remove: (id: string) => apiFetch<{ ok: true }>(`/claude-drafts/${id}`, { method: 'DELETE' }),
};

/** 복사하기 버튼에 넣을 글. 보고서 문장은 줄마다, 광고 문구는 시안마다 빈 줄로 나눕니다. */
export function claudeDraftText(draft: ClaudeDraft): string {
  if (draft.kind === 'report-insights') return (draft.lines || []).join('\n');
  return (draft.variants || []).map((v, i) => [
    `[시안 ${i + 1}]`, v.headline && `제목: ${v.headline}`, v.description && `설명: ${v.description}`, v.body, v.cta && `CTA: ${v.cta}`,
  ].filter(Boolean).join('\n')).join('\n\n');
}

/** 저장 시각을 '1월 2일 오후 7:40'처럼 한국 시간으로 */
export function claudeDraftTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** 월간 보고서 '+ 인사이트 추가'에서 고를 문장: 저장한 초안들(최근 것부터)의 문장을 한 줄씩, 같은 문장은 한 번만. */
export function claudeInsightChoices(drafts: ClaudeDraft[]): { text: string; savedAt: string }[] {
  const seen = new Set<string>();
  const out: { text: string; savedAt: string }[] = [];
  for (const d of drafts) for (const text of d.lines || []) {
    if (!text || seen.has(text)) continue;
    seen.add(text); out.push({ text, savedAt: d.createdAt });
  }
  return out;
}

/** 고른 문장을 끝에 넣습니다. 아직 쓰지 않은 빈 안내 줄은 빼고, 이미 있는 문장은 두 번 넣지 않아요. */
export function addPickedInsight(lines: string[], text: string, placeholder: string): string[] {
  const kept = lines.filter(line => line !== placeholder);
  return kept.includes(text) ? kept : [...kept, text];
}
