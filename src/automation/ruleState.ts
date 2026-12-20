import type { AutomationRule, AutomationRun } from './automationApi';

/**
 * 예약(자동화 규칙)의 "예약 상태"입니다 - 캠페인이 켜졌는지(운영 중)와는 다른 값이에요.
 * 1회 예약은 정해진 시각에 실행되고 나면 서버가 규칙을 끄기 때문에, 예전엔 실행이 끝난 예약도
 * "중지"로 보여서 캠페인이 꺼진 것처럼 읽혔습니다(2026-12-20 리얼메타 13:00 켜기 예약).
 * 이제는 실행이 끝난 1회 예약을 "실행 완료"(실패했으면 "실행 실패")로 보여줍니다.
 */
export type RuleStateKey = 'active' | 'done' | 'failed' | 'paused';
export type RuleState = { key: RuleStateKey; label: string; at: Date | null };

export function latestRunByRule(runs: AutomationRun[]): Map<string, AutomationRun> {
  const map = new Map<string, AutomationRun>();
  for (const run of runs) {
    if (!run.rule_id) continue;
    const prev = map.get(run.rule_id);
    if (!prev || +new Date(run.started_at) > +new Date(prev.started_at)) map.set(run.rule_id, run);
  }
  return map;
}

export function ruleState(rule: AutomationRule, lastRun?: AutomationRun | null): RuleState {
  if (rule.enabled) return { key: 'active', label: 'ON', at: null };
  const ranOnce = rule.type === 'campaign' && rule.config?.cadence === 'once' && (rule.last_run_at || lastRun);
  if (ranOnce) {
    const atRaw = lastRun?.started_at || rule.last_run_at;
    const at = atRaw ? new Date(atRaw) : null;
    const when = at && !Number.isNaN(+at) ? at : null;
    if (lastRun?.status === 'failed') return { key: 'failed', label: '실행 실패', at: when };
    return { key: 'done', label: '실행 완료', at: when };
  }
  return { key: 'paused', label: '중지', at: null };
}

export function ruleActionLabel(rule: AutomationRule): string {
  if (rule.type !== 'campaign') return '';
  const a = rule.config?.action;
  return a === 'on' ? '켜기' : a === 'off' ? '끄기' : a === 'budget_change' ? '예산 변경' : '';
}
