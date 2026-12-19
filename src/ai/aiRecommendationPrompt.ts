import type { Recommendation } from '../analytics/recommendations/recommendationTypes';
import { guessCampaignTypeGroup, resolveCampaignTypeRules } from './campaignTypeRules';

// AI 심층 분석은 광고 RAW 데이터를 통째로 보내지 않습니다. HOWTOM 추천 엔진이 이미
// 정리한 신호·근거·현재 추천만 구조화해서 전달합니다 - 토큰 비용을 줄이고, 모델이
// 근거 없는 숫자를 만들어내지 않도록 입력 자체를 제한하기 위해서입니다.
// 단, 구체적인 광고주명·캠페인명(소재명·키워드명)·매체명·수치는 반드시 포함해야
// AI가 "여러 캠페인이..." 같은 뭉뚱그린 문장 대신 실제로 어떤 캠페인/소재/키워드를
// 말하는지 짚어줄 수 있습니다 - 예전엔 이 필드들이 통째로 빠져 있었습니다.

export type AIRecommendationContext = {
  advertiser: string;
  period: string;
  recommendations: Pick<Recommendation, 'title' | 'summary' | 'type' | 'priorityLabel' | 'evidence' | 'confidence' | 'advertiserName' | 'targetLabel' | 'targetType' | 'mediaName' | 'metrics' | 'campaignType' | 'campaignName' | 'adgroupName' | 'items' | 'itemsTitle'>[];
};

export function buildAIRecommendationContext(
  advertiser: string,
  period: string,
  recommendations: Recommendation[],
  guidelines?: AIGuidelinesConfig,
): AIRecommendationContext & { guidelines?: AIGuidelinesConfig } {
  return {
    advertiser,
    period,
    recommendations: recommendations.map(({ title, summary, type, priorityLabel, evidence, confidence, advertiserName, targetLabel, targetType, mediaName, campaignType, campaignName, adgroupName, metrics, items, itemsTitle }) => ({
      title, summary, type, priorityLabel, evidence, confidence, advertiserName, targetLabel, targetType, mediaName,
      // campaignType을 포함해야 AI가 트래픽·전환 구분 기준을 올바르게 적용할 수 있습니다.
      campaignType, campaignName, adgroupName, metrics,
      // 광고그룹 단위로 묶은 키워드·소재 추천은 어떤 항목이 걸렸는지 함께 넘깁니다.
      ...(items?.length ? { items: items.slice(0, 10), itemsTitle } : {}),
    })),
    guidelines,
  };
}

/**
 * 실제 연동 시 시스템 프롬프트에 그대로 사용할 규칙.
 * 스펙에서 명시한 4가지 제약을 그대로 유지합니다 - 특히 "근거 없는 원인을 확정하지 않는다"가
 * 핵심입니다.
 */
export const AI_RECOMMENDATION_SYSTEM_RULES = [
  '제공되지 않은 수치를 만들지 않는다.',
  '근거 없는 원인을 확정하지 않는다.',
  '추정은 추정이라고 표시한다.',
  '광고비 조정은 검토안으로만 제시하고, 즉시 실행 가능한 것처럼 말하지 않는다.',
  '각 발견 사항의 제목이나 설명에 반드시 구체적인 광고주명·캠페인명(또는 소재명·키워드명)과 매체명(네이버/메타 등)을 함께 명시한다 - "여러 캠페인이" 같이 뭉뚱그린 표현은 쓰지 않는다.',
  '제공된 목록에 캠페인·소재·키워드가 섞여 있으면, findings가 한 유형에만 쏠리지 않도록 최대한 각 유형에서 최소 1개씩은 다루도록 노력한다.',
] as const;

const TARGET_TYPE_LABEL: Record<string, string> = { campaign: '캠페인', creative: '소재', keyword: '키워드' };

export type AIGuidelinesConfig = {
  customRules?: string[];
  campaignTypeRules?: Record<string, string>;
};

/** 서버가 사용자 프롬프트를 이 길이에서 자르므로(server.mjs), 넘치면 우선순위 낮은 항목부터 덜어냅니다. */
export const AI_PROMPT_MAX_CHARS = 19000;

export function buildAIRecommendationPrompt(context: AIRecommendationContext, guidelines?: AIGuidelinesConfig, maxChars = AI_PROMPT_MAX_CHARS): string {
  const customRules = guidelines?.customRules?.map(r => String(r || '').trim()).filter(Boolean) ?? [];
  // 저장된 기준이 없거나 예전 기본값 그대로면 새 기본 기준을 씁니다(설정 화면과 같은 규칙).
  const campaignTypeRules = resolveCampaignTypeRules(guidelines?.campaignTypeRules);

  const lines = [
    `광고주: ${context.advertiser}`,
    `기간: ${context.period}`,
    '',
    '아래는 HOWTOM 추천 엔진이 이미 계산한 추천 목록입니다. 이걸 다시 계산하지 말고,',
    '1) 데이터에서 확인되는 사실 2) 가능성이 높은 원인 3) 우선 확인할 항목',
    '4) 권장 액션 5) 주의할 사항 순서로 종합해 주세요.',
    '각 발견 사항을 쓸 때는 반드시 아래 목록에 있는 실제 광고주명·캠페인/소재/키워드 이름·매체명·수치를',
    '그대로 인용하세요. "여러 캠페인", "일부 소재"처럼 뭉뚱그리지 말고 이름을 명시하세요.',
  ];

  // 캠페인 유형별 분석 기준 (관리자 설정)
  lines.push(
    '',
    '[캠페인 유형별 분석 기준 — 아래 기준을 우선 적용하세요]',
    '- 각 항목의 "캠페인 유형"과 캠페인명을 보고 아래 기준 중 가장 가까운 것을 골라 적용하세요. "추정 분류"는 참고용 추정입니다.',
    '- 어느 기준에 해당하는지 분명하지 않으면 그렇다고 적고, 전환 목적 기준으로 단정해 평가하지 마세요.',
    '- 기준에 적힌 숫자는 팀이 정한 시작값입니다. 광고주 목표(CPA·ROAS·DB 단가)가 제공되면 그 값을 먼저 쓰세요.',
    '- 기준에 나온 지표가 목록에 없으면 그 지표로 판단하지 말고 "데이터 없음"으로 적으세요.',
  );
  for (const [type, rule] of Object.entries(campaignTypeRules)) {
    lines.push(`■ ${type}`);
    for (const ruleLine of String(rule).split(/\r?\n/).map(l => l.trim()).filter(Boolean)) lines.push(`  - ${ruleLine.replace(/^[-•·]\s*/, '')}`);
  }

  // 관리자 커스텀 규칙
  if (customRules.length > 0) {
    lines.push('', '[추가 분석 지침 — 반드시 아래 규칙을 따르세요]');
    customRules.forEach((rule, i) => lines.push(`${i + 1}. ${rule}`));
  }

  lines.push('', '[추천 목록 — 우선순위 높은 순]');
  const header = lines.join('\n');
  const items = context.recommendations.map(formatRecommendation);
  // 서버가 일정 길이에서 프롬프트를 자르면 뒤쪽 항목이 소리 없이 사라집니다. 그래서 여기서
  // 우선순위 낮은 항목부터 덜어내고, 몇 건을 뺐는지 AI에게 알려 줍니다.
  const kept: string[] = [];
  let length = header.length;
  const reserve = 120;
  for (const item of items) {
    if (length + item.length + 1 + reserve > maxChars) break;
    kept.push(item); length += item.length + 1;
  }
  const omitted = items.length - kept.length;
  const tail = omitted > 0 ? [`(우선순위가 낮은 추천 ${omitted}건은 길이 제한으로 생략했습니다. 생략된 항목은 언급하지 마세요.)`] : [];
  return [header, ...kept, ...tail].join('\n');
}

function formatRecommendation(rec: AIRecommendationContext['recommendations'][number]): string {
  const targetKind = rec.targetType ? TARGET_TYPE_LABEL[rec.targetType] || rec.targetType : '';
  const grouped = !!rec.items?.length && rec.targetType !== 'campaign';
  const target = grouped
    ? `${rec.adgroupName ? `광고그룹 "${rec.adgroupName}" ` : ''}${rec.targetLabel}`
    : rec.targetLabel ? `${targetKind ? `${targetKind} "` : ''}${rec.targetLabel}${targetKind ? '"' : ''}` : '';
  const media = rec.mediaName ? ` (${rec.mediaName})` : '';
  const metricsText = rec.metrics?.length ? rec.metrics.map(m => `${m.label}=${m.detail}`).join(', ') : '';
  const campaignName = rec.campaignName || (rec.targetType === 'campaign' ? rec.targetLabel : '');
  const guess = guessCampaignTypeGroup(rec.campaignType, campaignName, rec.mediaName);
  const typeParts = [
    rec.targetType !== 'campaign' && rec.campaignName ? `소속 캠페인 "${rec.campaignName}"` : '',
    `캠페인 유형: ${rec.campaignType || '정보 없음'}`,
    guess ? `추정 분류: ${guess}` : '',
    rec.confidence?.label ? `신뢰도: ${rec.confidence.label}` : '',
  ].filter(Boolean).join(' / ');
  return [
    `- [${rec.priorityLabel}] 광고주 "${rec.advertiserName}"${target ? ` / ${target}${media}` : media}`,
    `  ${rec.title}: ${rec.summary}`,
    `  ${typeParts}`,
    metricsText ? `  지표: ${metricsText}` : '',
    `  근거: ${rec.evidence.join(' / ')}`,
    rec.items?.length ? `  ${rec.itemsTitle || '포함 항목'}: ${rec.items.map(i => `${i.label}(${i.detail})`).join('; ')}` : '',
  ].filter(Boolean).join('\n');
}
