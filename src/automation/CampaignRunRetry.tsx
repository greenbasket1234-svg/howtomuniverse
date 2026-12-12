import { useState } from 'react';
import { automationApi, type AutomationRule, type AutomationRun } from './automationApi';

const UNIT_LABEL: Record<string, string> = { campaign: '캠페인', adset: '세트', creative: '소재', keyword: '키워드' };

function fmtShort(value: string) {
  const d = new Date(value);
  return Number.isNaN(+d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * 실패했거나 예약 시각을 놓친 캠페인 ON/OFF 실행에 "지금 끄기/켜기" 버튼을 보여줍니다.
 * 누르면 확인 창으로 한 번 더 묻고, 승인하면 그 예약 규칙을 지금 바로 실행합니다(수동 실행으로 기록).
 * 같은 규칙이 그 뒤에 이미 성공했으면 버튼 대신 처리됐다고만 보여줍니다.
 */
export function CampaignRunRetry({ run, rules, runs, onDone, compact = false }: {
  run: AutomationRun;
  rules: AutomationRule[];
  runs: AutomationRun[];
  onDone?: () => void;
  compact?: boolean;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  if (run.rule_type !== 'campaign' || run.status !== 'failed' || !run.rule_id) return null;
  const rule = rules.find(r => r.id === run.rule_id);
  const action = rule?.config?.action;
  if (!rule || (action !== 'on' && action !== 'off')) return null;

  const verb = action === 'off' ? '끄기' : '켜기';
  const later = runs.find(r => r.rule_id === run.rule_id && r.status === 'success' && +new Date(r.started_at) > +new Date(run.started_at));
  if (later || state === 'done') {
    return <div className="auto-retry-done">{later ? `${fmtShort(later.started_at)}에 ${verb}가 완료됐어요.` : `${verb}를 실행했어요.`}</div>;
  }

  const unit = UNIT_LABEL[rule.config?.targetType] || '캠페인';
  const target = rule.config?.targetName || rule.config?.campaignName || rule.name;
  const missed = Boolean(run.result?.missed);
  const run_ = async () => {
    const question = `${unit} "${target}"을(를) 지금 ${action === 'off' ? '끌까요' : '켤까요'}?\n${missed ? '예약 시각을 놓쳐 실행되지 않은 작업입니다. ' : ''}광고 계정에 바로 반영됩니다.`;
    if (!window.confirm(question)) return;
    setState('busy'); setError('');
    try {
      await automationApi.rules.runNow(rule.id);
      setState('done');
      onDone?.();
    } catch (e) {
      setState('error');
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return <div className={`auto-retry${compact ? ' compact' : ''}`}>
    {!compact && <span>{missed ? `예약한 ${verb}가 실행되지 않았어요. 지금 실행할까요?` : `${verb}에 실패했어요. 다시 실행할까요?`}</span>}
    <button type="button" className="btn primary mini" disabled={state === 'busy'} onClick={run_}>{state === 'busy' ? '실행 중' : `지금 ${verb}`}</button>
    {state === 'error' && <small className="auto-retry-error">{error}</small>}
  </div>;
}
