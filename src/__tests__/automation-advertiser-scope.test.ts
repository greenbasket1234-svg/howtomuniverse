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
