import { describe, expect, it } from 'vitest';
import {
  LOGIN_ACTIONS,
  SECURITY_LOG_INDEX_SQL,
  SECURITY_LOG_PAGE_SIZE,
  SYNC_ACTIONS,
  buildSecurityLogQuery,
  describeSecurityLog,
  idsInSecurityLogs,
  campaignLogsNeedingNames,
  inferScheduledLogs,
  securityLogActor,
  targetKey,
  normalizeSecurityLogKind,
  normalizeSecurityLogResult,
  securityLogActions,
} from '../../lib/securityLogs.mjs';

const T = '00000000-0000-0000-0000-000000000001';
const U1 = '11111111-1111-1111-1111-111111111111';
const A1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

describe('접속 보안 기록: 종류·결과 필터', () => {
  it('종류는 sync/login/admin만, 결과는 기본 all', () => {
    expect(normalizeSecurityLogKind('sync')).toBe('sync');
    expect(normalizeSecurityLogKind('drop table')).toBeNull();
    expect(normalizeSecurityLogResult('failed')).toBe('failed');
    expect(normalizeSecurityLogResult('x')).toBe('all');
  });
  it('동기화 성공만 = 동기화 성공 + 계정 연결, 실패만 = 동기화 실패', () => {
    expect(securityLogActions('sync', 'success').include).toEqual(['sync_success', 'channel_connected']);
    expect(securityLogActions('sync', 'failed').include).toEqual(['sync_failed']);
    expect(securityLogActions('sync').include).toEqual(SYNC_ACTIONS);
  });
  it('관리 변경은 동기화·로그인 기록을 뺀 나머지 전부', () => {
    const a = securityLogActions('admin');
    expect(a.include).toBeNull();
    expect(a.exclude).toEqual([...SYNC_ACTIONS, ...LOGIN_ACTIONS]);
  });
});

describe('접속 보안 기록: 한 쪽씩 읽는 SQL', () => {
  it('최신순(id DESC) + 한 쪽 줄 수 제한, 전체 건수 SQL은 커서 없이', () => {
    const q = buildSecurityLogQuery({ tenantId: T, kind: 'sync', beforeId: '120', limit: SECURITY_LOG_PAGE_SIZE + 1 });
    expect(q.text).toMatch(/ORDER BY id DESC LIMIT \$4$/);
    expect(q.text).toContain('id < $3::bigint');
    expect(q.values).toEqual([T, SYNC_ACTIONS, '120', SECURITY_LOG_PAGE_SIZE + 1]);
    expect(q.countText).not.toContain('id <');
    expect(q.countValues).toEqual([T, SYNC_ACTIONS]);
  });
  it('광고주 범위가 정해진 계정은 그 광고주 기록만', () => {
    const q = buildSecurityLogQuery({ tenantId: T, kind: 'admin', scope: [A1] });
    expect(q.text).toContain('action <> ALL($2::text[])');
    expect(q.text).toContain(`(data->>'advertiserId') = ANY($3::text[])`);
    expect(q.values[2]).toEqual([A1]);
  });
  it('한 번에 읽는 줄 수는 최대 201', () => {
    const q = buildSecurityLogQuery({ tenantId: T, kind: 'login', limit: 100000 });
    expect(q.values[q.values.length - 1]).toBe(201);
  });
  it('종류별 조회 색인을 만든다', () => {
    expect(SECURITY_LOG_INDEX_SQL.join(' ')).toContain('activity_logs (tenant_id, action, id DESC)');
  });
});

describe('접속 보안 기록: 화면 한 줄', () => {
  it('동기화 성공/실패', () => {
    const ok = describeSecurityLog({ id: 5, action: 'sync_success', data: { advertiserName: '땡큐파머스', channel: 'naver', count: 12 }, createdAt: '2026-12-18T00:00:00Z' });
    expect(ok).toMatchObject({ id: '5', label: '동기화 성공', advertiser: '땡큐파머스', channel: '네이버', detail: '12건', result: 'success' });
    const bad = describeSecurityLog({ id: 6, action: 'sync_failed', data: { advertiserId: A1, channel: 'meta', error: '토큰 만료' } }, { advertiserNames: { [A1]: '리얼메타' } });
    expect(bad).toMatchObject({ label: '동기화 실패', advertiser: '리얼메타', detail: '토큰 만료', result: 'fail' });
  });
  it('로그인: 계정과 IP', () => {
    const r = describeSecurityLog({ id: 7, action: 'login_failed', data: { email: 'a@b.co', ip: '1.2.3.4', result: 'fail' } });
    expect(r).toMatchObject({ label: '로그인 실패', target: 'a@b.co', detail: '1.2.3.4', result: 'fail' });
  });
  it('관리 변경: 처리자·대상 이름을 찾아 붙인다', () => {
    const rows = [{ id: 8, action: 'user_disabled', data: { targetUserId: U1, actorId: 'owner' } }];
    expect(idsInSecurityLogs(rows)).toEqual({ userIds: [U1], advertiserIds: [] });
    const r = describeSecurityLog(rows[0], { names: { owner: '대표', [U1]: '김팀원' } });
    expect(r).toMatchObject({ label: '팀원 사용 중지', target: '김팀원', actor: '대표', result: 'success' });
  });
  it('캠페인 켜기·끄기 실패는 실패로', () => {
    const r = describeSecurityLog({ id: 9, action: 'campaign_toggle', data: { advertiserId: A1, targetType: 'campaign', result: 'fail', error: '권한 없음', data: { targetStatus: 'off' } } });
    expect(r.result).toBe('fail');
    expect(r.detail).toBe('캠페인 끔 · 권한 없음');
  });
  it('모르는 기록은 이름 그대로', () => {
    expect(describeSecurityLog({ id: 10, action: 'something_new', data: {} }).label).toBe('something_new');
  });
});

describe('관리 변경: 처리자 칸', () => {
  const U2 = '22222222-2222-2222-2222-222222222222';
  it('사람이 직접 한 일은 그 사람 이름', () => {
    expect(securityLogActor('campaign_toggle', { actorId: U2, via: 'manual' }, { [U2]: '박담당' })).toBe('박담당');
    expect(securityLogActor('campaign_toggle', { actorName: '박담당', via: 'ai' })).toBe('박담당 (AI 추천)');
  });
  it('예약 실행은 만든 사람이 있으면 함께, 없으면 자동(예약 실행)', () => {
    expect(securityLogActor('campaign_toggle', { via: 'schedule', ownerId: U2 }, { [U2]: '박담당' })).toBe('예약 · 박담당');
    expect(securityLogActor('campaign_toggle', { via: 'schedule' })).toBe('자동(예약 실행)');
    expect(securityLogActor('campaign_toggle', { via: 'performance' })).toBe('자동(성과 규칙)');
  });
  it('시트 자동 보내기와 이전 기록', () => {
    expect(securityLogActor('meta_leads_sheet_sync', { trigger: 'scheduled', actor: '' })).toBe('자동(시트 보내기)');
    expect(securityLogActor('meta_leads_sheet_sync', { trigger: 'manual', actor: '김팀원' })).toBe('김팀원');
    expect(securityLogActor('campaign_toggle', {})).toBe('알 수 없음(이전 기록)');
    expect(securityLogActor('campaign_toggle', {}, {}, { via: 'schedule', ownerId: '' })).toBe('자동(예약 실행)');
  });
  it('캠페인 대상 이름을 붙이고, 없으면 ID로 구분', () => {
    const row = { id: 11, action: 'campaign_toggle', createdAt: '2026-12-18T15:00:01Z', data: { channel: 'meta', targetId: '120', targetType: 'campaign', data: { targetStatus: 'on' } } };
    expect(describeSecurityLog(row, { targetNames: { [targetKey('meta', '120')]: '신차 리드 캠페인' } }).target).toBe('신차 리드 캠페인');
    expect(describeSecurityLog(row).target).toBe('120');
    expect(describeSecurityLog({ ...row, data: { ...row.data, targetName: '저장된 이름' } }).target).toBe('저장된 이름');
  });
  it('처리자가 없는 이전 기록을 예약 실행과 맞춘다', () => {
    const rows = [
      { id: 21, action: 'campaign_toggle', createdAt: '2026-12-18T15:00:05Z', data: { channel: 'meta', targetId: 'A' } },
      { id: 22, action: 'campaign_toggle', createdAt: '2026-12-18T15:00:06Z', data: { channel: 'meta', targetId: 'B' } },
      { id: 23, action: 'campaign_toggle', createdAt: '2026-12-18T15:00:07Z', data: { channel: 'meta', targetId: 'C', actorId: U2, via: 'manual' } },
    ];
    const { targets, legacy } = campaignLogsNeedingNames(rows);
    expect(targets.map(t => t.targetId)).toEqual(['A', 'B', 'C']);
    expect(legacy.map(r => r.id)).toEqual([21, 22]);
    const inferred = inferScheduledLogs(legacy, [
      { startedAt: '2026-12-18T15:00:00Z', ruleName: '아침 켜기', targetId: 'A', ownerId: U2 },
      { startedAt: '2026-12-18T13:00:00Z', ruleName: '오래된 실행', targetId: 'B', ownerId: '' },
    ]);
    expect(inferred).toEqual({ '21': { via: 'schedule', ruleName: '아침 켜기', ownerId: U2 } });
    expect(describeSecurityLog(rows[0], { inferred, names: { [U2]: '박담당' } }).actor).toBe('예약 · 박담당');
    expect(describeSecurityLog(rows[1], { inferred }).actor).toBe('알 수 없음(이전 기록)');
  });
  it('예약 규칙을 만든 사람 이름도 찾아 둔다', () => {
    expect(idsInSecurityLogs([{ id: 1, action: 'campaign_toggle', data: { ownerId: U2 } }]).userIds).toEqual([U2]);
  });
});
