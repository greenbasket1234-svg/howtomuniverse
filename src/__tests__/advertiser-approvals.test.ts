import { describe, expect, it } from 'vitest';
import {
  ADVERTISER_APPROVALS_TABLE_SQL,
  APPROVAL_TITLE_MAX,
  approvalRowToJson,
  parseApprovalCreate,
  parseApprovalDecision,
} from '../../lib/advertiserApprovals.mjs';
import { ADVERTISER_ACTIVITY_ACTIONS, describeAdvertiserActivity } from '../../lib/advertiserActivity.mjs';

describe('승인 요청 등록 입력', () => {
  it('제목은 필수, 공백 정리, 종류 기본값은 월간 보고서', () => {
    expect(parseApprovalCreate({ advertiserId: 'a1', title: '  12월   보고서 ' })).toEqual({ value: { advertiserId: 'a1', title: '12월 보고서', targetType: 'monthly-report', note: null } });
    expect(parseApprovalCreate({ advertiserId: 'a1', title: '   ' }).error).toBeTruthy();
    expect(parseApprovalCreate({ title: '보고서' }).error).toBeTruthy();
  });
  it('모르는 종류는 거절, 긴 제목은 자름', () => {
    expect(parseApprovalCreate({ advertiserId: 'a1', title: 'x', targetType: 'invoice' }).error).toBeTruthy();
    expect(parseApprovalCreate({ advertiserId: 'a1', title: 'x', targetType: 'proposal' }).value?.targetType).toBe('proposal');
    expect(parseApprovalCreate({ advertiserId: 'a1', title: 'y'.repeat(500) }).value?.title.length).toBe(APPROVAL_TITLE_MAX);
  });
});

describe('승인·수정 요청 처리', () => {
  it('확인 대기일 때만 승인 또는 수정 요청', () => {
    expect(parseApprovalDecision({ status: 'approved' }, 'pending')).toEqual({ value: { status: 'approved', decisionNote: null } });
    expect(parseApprovalDecision({ status: 'revision_requested', note: ' 숫자 확인 ' }, 'pending').value?.decisionNote).toBe('숫자 확인');
    expect(parseApprovalDecision({ status: 'approved' }, 'approved')).toMatchObject({ conflict: true });
    expect(parseApprovalDecision({ status: 'cancelled' }, 'pending').error).toBeTruthy();
    expect(parseApprovalDecision({ status: 'pending' }, 'pending').error).toBeTruthy();
  });
});

describe('DB 행 → 화면', () => {
  it('종류 이름과 처리자를 같이 돌려줌', () => {
    const j = approvalRowToJson({ id: 'r1', advertiser_id: 'a1', target_type: 'creative', title: '소재 A', note: null, status: 'approved', requested_by_name: '김', decided_by_name: '이', decision_note: null, decided_at: '2026-12-22T01:00:00Z', created_at: '2026-12-21T01:00:00Z', updated_at: '2026-12-22T01:00:00Z' });
    expect(j).toMatchObject({ approvalId: 'r1', advertiserId: 'a1', targetLabel: '소재', status: 'approved', requestedByName: '김', decidedByName: '이', decisionNote: '' });
    expect(j.decidedAt).toBe('2026-12-22T01:00:00.000Z');
  });
  it('테이블은 상태 값을 제한하고 광고주별 색인을 둠', () => {
    expect(ADVERTISER_APPROVALS_TABLE_SQL).toMatch(/CHECK \(status IN \('pending','approved','revision_requested','cancelled'\)\)/);
    expect(ADVERTISER_APPROVALS_TABLE_SQL).toMatch(/CREATE INDEX IF NOT EXISTS idx_advertiser_approvals_advertiser/);
  });
});

describe('활동 기록에 승인 요청이 보임', () => {
  it('등록·승인·수정 요청이 계약·승인 종류로', () => {
    for (const a of ['advertiser_approval_requested', 'advertiser_approval_approved', 'advertiser_approval_revision_requested']) {
      expect(ADVERTISER_ACTIVITY_ACTIONS).toContain(a);
    }
    const req = describeAdvertiserActivity({ id: 1, action: 'advertiser_approval_requested', data: { approvalTitle: '12월 보고서', targetLabel: '월간 보고서', actorName: '김' } });
    expect(req).toMatchObject({ category: 'contract', categoryLabel: '계약·승인', title: '승인 요청 등록: 12월 보고서', detail: '월간 보고서', actor: '김' });
    const rev = describeAdvertiserActivity({ id: 2, action: 'advertiser_approval_revision_requested', data: { approvalTitle: '소재 A', targetLabel: '소재', decisionNote: '로고 크게' } });
    expect(rev).toMatchObject({ title: '수정 요청: 소재 A', detail: '소재 · 로고 크게' });
    expect(describeAdvertiserActivity({ id: 3, action: 'advertiser_approval_approved', data: { approvalTitle: '제안서' } }).title).toBe('승인: 제안서');
  });
});
