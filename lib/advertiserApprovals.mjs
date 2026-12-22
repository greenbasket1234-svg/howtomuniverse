/**
 * 광고주 > 승인 요청
 * ------------------------------------------------------------------
 * 보고서·제안서·콘텐츠처럼 사람의 확인이 필요한 항목을 광고주별로 서버에 저장합니다.
 * (예전에는 브라우저 localStorage에만 있어 다른 기기·직원에게 안 보였어요.)
 * 요청은 지우지 않고 상태만 바꿉니다: 확인 대기 → 승인 / 수정 요청.
 * 만들기·승인·수정 요청은 activity_logs(추가만 가능)에 남아 광고주 > 활동 기록에 보입니다.
 */

export const APPROVAL_TARGET_TYPES = ['monthly-report', 'proposal', 'creative', 'copy', 'blog', 'document'];
export const APPROVAL_TARGET_LABEL = {
  'monthly-report': '월간 보고서',
  proposal: '제안서',
  creative: '소재',
  copy: '문구',
  blog: '블로그',
  document: '문서',
};
/** 확인 대기에서 바꿀 수 있는 상태 */
export const APPROVAL_DECISIONS = ['approved', 'revision_requested'];
export const APPROVAL_STATUS_LABEL = { pending: '확인 대기', approved: '승인', revision_requested: '수정 요청', cancelled: '취소' };

export const APPROVAL_TITLE_MAX = 200;
export const APPROVAL_NOTE_MAX = 1000;
export const APPROVAL_LIST_LIMIT = 300;

export const ADVERTISER_APPROVALS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS advertiser_approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL DEFAULT 'monthly-report',
  title TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','revision_requested','cancelled')),
  requested_by TEXT,
  requested_by_name TEXT,
  decided_by TEXT,
  decided_by_name TEXT,
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_advertiser_approvals_advertiser ON advertiser_approval_requests(tenant_id, advertiser_id, created_at DESC);
`;

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanNote = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

/** 새 요청 입력 검사. { error } 또는 { value } */
export function parseApprovalCreate(body = {}) {
  const advertiserId = clean(body.advertiserId, 120);
  if (!advertiserId) return { error: 'advertiserId가 필요합니다.' };
  const title = clean(body.title, APPROVAL_TITLE_MAX);
  if (!title) return { error: '검토 요청 제목을 입력하세요.' };
  const targetType = body.targetType == null || body.targetType === '' ? 'monthly-report' : String(body.targetType);
  if (!APPROVAL_TARGET_TYPES.includes(targetType)) return { error: '요청 종류가 올바르지 않습니다.' };
  return { value: { advertiserId, title, targetType, note: cleanNote(body.note, APPROVAL_NOTE_MAX) || null } };
}

/** 승인·수정 요청 입력 검사. 지금 상태가 확인 대기일 때만 바꿀 수 있어요. */
export function parseApprovalDecision(body = {}, currentStatus) {
  const status = String(body.status || '');
  if (!APPROVAL_DECISIONS.includes(status)) return { error: '승인 또는 수정 요청만 할 수 있습니다.' };
  if (currentStatus !== 'pending') return { error: '이미 처리된 요청이에요. 화면을 새로 고쳐 주세요.', conflict: true };
  return { value: { status, decisionNote: cleanNote(body.note, APPROVAL_NOTE_MAX) || null } };
}

/** DB 행 → 화면용 */
export function approvalRowToJson(row) {
  return {
    approvalId: String(row.id),
    advertiserId: String(row.advertiser_id),
    targetType: row.target_type,
    targetLabel: APPROVAL_TARGET_LABEL[row.target_type] || row.target_type,
    title: row.title,
    note: row.note || '',
    status: row.status,
    requestedByName: row.requested_by_name || '',
    decidedByName: row.decided_by_name || '',
    decisionNote: row.decision_note || '',
    decidedAt: row.decided_at ? new Date(row.decided_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}
