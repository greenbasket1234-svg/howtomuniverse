import { describe, expect, it } from 'vitest';
import { buildAutomationAdvertiserScope } from '../automation/advertiserScope';
import type { AutomationRule, AutomationRun } from '../automation/automationApi';

const advs = [{ id: 'a1', name: '리얼메타' }, { id: 'a2', name: '다방이사' }, { id: 'a3', name: '다방플러스' }];
const rule = (advertiser_id: string | null, advertiserName?: string) => ({ id: 'r', tenant_id: 't', type: 'campaign', advertiser_id, name: 'x', config: advertiserName ? { advertiserName } : {}, enabled: true, last_run_at: null, created_at: '', updated_at: '' }) as AutomationRule;
const run = (advertiser_id: string | null) => ({ id: 'u', advertiser_id }) as AutomationRun;

describe('자동화 화면 상단 광고주 선택 따라가기', () => {
  it('상단이 비어 있으면 전부 보임', () => {
    const s = buildAutomationAdvertiserScope('', advs);
    expect(s.active).toBe(false);
    expect(s.rule(rule('a2'))).toBe(true);
    expect(s.rule(rule(null))).toBe(true);
  });
  it('리얼메타를 고르면 리얼메타 규칙·실행 기록만', () => {
    const s = buildAutomationAdvertiserScope('리얼메타', advs);
    expect(s.rule(rule('a1'))).toBe(true);
    expect(s.rule(rule('a2'))).toBe(false);
    expect(s.rule(rule(null))).toBe(false); // 공통 규칙은 숨김
    expect(s.run(run('a1'))).toBe(true);
    expect(s.run(run('a2'))).toBe(false);
  });
  it('정확히 같은 이름이 없으면 이름에 들어간 광고주 모두', () => {
    const s = buildAutomationAdvertiserScope('다방', advs);
    expect(s.rule(rule('a2'))).toBe(true);
    expect(s.rule(rule('a3'))).toBe(true);
    expect(s.rule(rule('a1'))).toBe(false);
  });
  it('정확히 같은 이름이 있으면 그 광고주만', () => {
    const s = buildAutomationAdvertiserScope('다방이사', advs);
    expect(s.rule(rule('a2'))).toBe(true);
    expect(s.rule(rule('a3'))).toBe(false);
  });
  it('광고주 목록에 없는 id는 규칙에 저장된 광고주 이름으로 판단', () => {
    const s = buildAutomationAdvertiserScope('리얼메타', advs);
    expect(s.rule(rule('zz', '리얼메타'))).toBe(true);
    expect(s.rule(rule('zz', '다방이사'))).toBe(false);
  });
});

import { latestRunByRule, ruleState } from '../automation/ruleState';
describe('예약 상태(캠페인 상태와 별개)', () => {
  const base = { id: 'r1', tenant_id: 't', type: 'campaign', advertiser_id: 'a1', name: 'x', created_at: '', updated_at: '' } as const;
  it('켜진 예약은 ON', () => {
    expect(ruleState({ ...base, enabled: true, last_run_at: null, config: { cadence: 'once', action: 'on' } } as AutomationRule).key).toBe('active');
  });
  it('실행이 끝난 1회 예약은 중지가 아니라 실행 완료', () => {
    const st = ruleState({ ...base, enabled: false, last_run_at: '2026-12-20T04:00:05Z', config: { cadence: 'once', action: 'on' } } as AutomationRule);
    expect(st.key).toBe('done');
    expect(st.label).toBe('실행 완료');
  });
  it('마지막 실행이 실패면 실행 실패', () => {
    const r = { ...base, enabled: false, last_run_at: '2026-12-20T04:00:05Z', config: { cadence: 'once' } } as AutomationRule;
    const runs = [{ id: 'u1', rule_id: 'r1', status: 'success', started_at: '2026-12-19T04:00:00Z' }, { id: 'u2', rule_id: 'r1', status: 'failed', started_at: '2026-12-20T04:00:00Z' }] as AutomationRun[];
    expect(ruleState(r, latestRunByRule(runs).get('r1')).key).toBe('failed');
  });
  it('사람이 끈 반복 예약은 중지', () => {
    expect(ruleState({ ...base, enabled: false, last_run_at: '2026-12-19T04:00:00Z', config: { cadence: 'daily' } } as AutomationRule).key).toBe('paused');
  });
});
