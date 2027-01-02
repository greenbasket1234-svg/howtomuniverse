/**
 * 설정 > 내 정보·보안 > 접속 보안 기록 (/admin/security)
 * ------------------------------------------------------------------
 * 서버 activity_logs(추가만 가능, 수정·삭제 불가)에서 세 가지 기록을 나눠 최신순으로 읽습니다.
 *   - sync  : 매체 연동·동기화(동기화 성공/실패, 광고계정 연결/해제)
 *   - login : 로그인 성공/실패
 *   - admin : 그 밖의 관리 변경·작업(팀원·권한·계약·캠페인 변경, 시트 보내기 등)
 * 예전에는 전체 기록 중 최근 500줄을 한 번에 내려받아 브라우저에서 나눴기 때문에, 동기화 기록이
 * 쌓일수록 표가 끝없이 길어지고 로그인 기록은 500줄 밖으로 밀려 안 보였습니다. 이제 종류별로
 * 서버에서 한 쪽(20줄)씩 읽고, 더 보기로 이어서 읽습니다.
 */

export const SECURITY_LOG_PAGE_SIZE = 20;
export const SECURITY_LOG_KINDS = ['sync', 'login', 'admin'];
export const SECURITY_LOG_RESULTS = ['all', 'success', 'failed'];

export const SYNC_ACTIONS = ['sync_success', 'sync_failed', 'channel_connected', 'channel_disconnected'];
export const LOGIN_ACTIONS = ['login_success', 'login_failed'];

/** 종류별 조회 색인(서버 시작 때 만듭니다). */
export const SECURITY_LOG_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS idx_activity_logs_action ON activity_logs (tenant_id, action, id DESC)`,
];

export function normalizeSecurityLogKind(value) {
  const s = String(value ?? '').trim();
  return SECURITY_LOG_KINDS.includes(s) ? s : null;
}
export function normalizeSecurityLogResult(value) {
  const s = String(value ?? '').trim();
  return SECURITY_LOG_RESULTS.includes(s) ? s : 'all';
}

/**
 * 종류·결과 필터 → 읽을 action 목록.
 * include: 이 action들만, exclude: 이 action들은 빼고(관리 변경 = 동기화·로그인 외 전부)
 */
export function securityLogActions(kind, result = 'all') {
  if (kind === 'sync') {
    if (result === 'success') return { include: ['sync_success', 'channel_connected'], exclude: null };
    if (result === 'failed') return { include: ['sync_failed'], exclude: null };
    return { include: SYNC_ACTIONS, exclude: null };
  }
  if (kind === 'login') {
    if (result === 'success') return { include: ['login_success'], exclude: null };
    if (result === 'failed') return { include: ['login_failed'], exclude: null };
    return { include: LOGIN_ACTIONS, exclude: null };
  }
  return { include: null, exclude: [...SYNC_ACTIONS, ...LOGIN_ACTIONS] };
}

/**
 * 한 쪽 조회 SQL과 전체 건수 SQL을 만듭니다.
 * scope: null = 전체 광고주, 배열 = 그 광고주들의 기록만(광고주가 없는 기록은 빠짐).
 * ownOnly: { actions, actorId } = 이 action들은 이 사람이 한 것만(다른 직원의 인사 기록 가리기)
 * beforeId: 이 id보다 오래된 기록부터(더 보기 커서), limit: 한 쪽 줄 수(+1로 다음 쪽 유무 확인)
 */
export function buildSecurityLogQuery({ tenantId, kind, result = 'all', scope = null, ownOnly = null, beforeId = null, limit = SECURITY_LOG_PAGE_SIZE + 1 }) {
  const { include, exclude } = securityLogActions(kind, result);
  const where = ['tenant_id = $1'];
  const values = [tenantId];
  if (include) { values.push(include); where.push(`action = ANY($${values.length}::text[])`); }
  if (exclude) { values.push(exclude); where.push(`action <> ALL($${values.length}::text[])`); }
  if (scope !== null) { values.push((scope || []).map(String)); where.push(`(data->>'advertiserId') = ANY($${values.length}::text[])`); }
  if (ownOnly) { values.push(ownOnly.actions, String(ownOnly.actorId || '')); where.push(`(action <> ALL($${values.length - 1}::text[]) OR data->>'actorId' = $${values.length})`); }
  const countText = `SELECT count(*)::int AS total FROM activity_logs WHERE ${where.join(' AND ')}`;
  const countValues = values.slice();
  if (beforeId) { values.push(beforeId); where.push(`id < $${values.length}::bigint`); }
  values.push(Math.max(1, Math.min(Number(limit) || SECURITY_LOG_PAGE_SIZE + 1, 201)));
  const text = `SELECT id, action, data, created_at AS "createdAt" FROM activity_logs WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT $${values.length}`;
  return { text, values, countText, countValues };
}

const CHANNEL_LABEL = { meta: 'Meta', naver: '네이버', google: '구글', kakao: '카카오', kakao_moment: '카카오모먼트', daangn: '당근', tiktok: '틱톡', ga4: 'GA4' };
const TARGET_TYPE_LABEL = { campaign: '캠페인', adgroup: '광고그룹', adset: '광고 세트', ad: '광고', keyword: '키워드' };

export function channelLabel(channel) {
  return CHANNEL_LABEL[channel] || channel || '';
}

/** 관리 변경·작업 기록의 이름 */
const ADMIN_ACTION_LABEL = {
  signup_requested: '가입 신청',
  signup_approved: '가입 승인',
  signup_rejected: '가입 거절',
  invite_created: '팀원 초대',
  invite_reissued: '초대 링크 다시 보냄',
  invite_accepted: '초대 수락',
  password_reset_requested: '비밀번호 재설정 요청',
  kakao_login_linked: '카카오 로그인 연결',
  kakao_login_unlinked: '카카오 로그인 연결 해제',
  kakao_login_link_failed: '카카오 로그인 연결 실패(비밀번호 불일치)',
  google_login_linked: 'Google 로그인 연결',
  google_login_unlinked: 'Google 로그인 연결 해제',
  google_only_enabled: '직원 Google 전용 로그인 켬',
  google_only_disabled: '직원 Google 전용 로그인 끔',
  leave_calendar_on: 'Google 캘린더 연동 켬',
  leave_calendar_off: 'Google 캘린더 연동 끔',
  mail_viewed: '직원 메일 열람(대표)',
  report_drive_saved: '보고 시트 공유 드라이브 설정',
  report_drive_cleared: '보고 시트 공유 드라이브 설정 해제',
  report_sheet_created: '공유 드라이브에 새 보고 시트 만듦',
  company_mail_on: '회사 주소 메일 발송 켬',
  company_mail_off: '회사 주소 메일 발송 끔',
  report_mail_sent: '보고서 메일 보냄',
  report_confirmed: '광고주에게 보고서 확정',
  report_confirm_cancelled: '보고서 확정 취소',
  ad_plan_created: '운영 기획안 만듦',
  ad_plan_ai_requested: '운영 기획안 AI 초안 요청',
  ad_plan_published: '광고주에게 운영 기획안 공개',
  ad_plan_unpublished: '운영 기획안 공개 취소',
  ad_plan_deleted: '운영 기획안 삭제',
  claude_draft_saved: '클로드 초안 저장',
  claude_draft_deleted: '클로드 초안 삭제',
  ad_plan_share_on: '운영 기획안 공유 링크 만듦',
  ad_plan_share_off: '운영 기획안 공유 링크 끔',
  report_mail_failed: '보고서 메일 발송 실패',
  drive_archive_settings: '드라이브 자동 보관 설정',
  drive_archive_saved: '드라이브에 보관',
  drive_archive_failed: '드라이브 보관 실패',
  claude_connected: 'Claude 연결',
  claude_disconnected: 'Claude 연결 해제',
  sessions_revoked: '로그인 강제 종료',
  user_disabled: '팀원 사용 중지',
  user_enabled: '팀원 다시 사용',
  user_deleted: '팀원 삭제',
  user_scope_changed: '담당 광고주 범위 변경',
  advertiser_manager_assigned: '내부 담당자 지정',
  advertiser_manager_removed: '내부 담당자 해제',
  advertiser_contact_created: '광고주 담당자 추가',
  advertiser_contact_updated: '광고주 담당자 수정',
  advertiser_contact_deleted: '광고주 담당자 삭제',
  advertiser_ai_key_connect: '광고주 AI 키 연결',
  advertiser_ai_key_disconnect: '광고주 AI 키 연결 해제',
  advertiser_account_create: '광고주 포털 계정 발급',
  advertiser_invited: '광고주 이메일 초대',
  advertiser_invite_reissued: '광고주 초대 링크 다시 만듦',
  advertiser_invite_accepted: '광고주 초대 수락(정보 입력)',
  advertiser_invite_cancelled: '광고주 초대 취소',
  advertiser_account_disabled: '광고주 포털 계정 사용 중지',
  advertiser_account_enabled: '광고주 포털 계정 다시 사용',
  advertiser_account_password_reset: '광고주 포털 계정 비밀번호 재설정',
  advertiser_account_deleted: '광고주 포털 계정 삭제',
  rentcar_consent_confirmed: '하우투카 고객 추가 동의 확인',
  rentcar_intake_paused: '하우투카 상담 신청 받기 끄기',
  rentcar_intake_resumed: '하우투카 상담 신청 받기 켜기',
  rentcar_account_created: '하우투카 업체 계정 발급',
  rentcar_account_disabled: '하우투카 업체 계정 사용 중지',
  rentcar_account_enabled: '하우투카 업체 계정 다시 사용',
  rentcar_account_password_reset: '하우투카 업체 계정 비밀번호 재설정',
  rentcar_account_deleted: '하우투카 업체 계정 삭제',
  subscription_request: '플랜 신청 처리',
  advertiser_subscription_changed: '계약·구독 변경',
  campaign_toggle: '광고 켜기·끄기',
  campaign_budget_update: '예산 변경',
  naver_campaign_create: '네이버 캠페인 만들기',
  kpi_revenue_basis: 'KPI 매출 기준 변경',
  report_sheet_push: '시트 데일리 보고 보내기',
  store_attribution_ga4: '소재별 자사몰 매출 GA4 연결',
  meta_leads_sheet_sync: '잠재고객 시트 보내기',
  meta_leads_download: '잠재고객 내려받기',
};
const SUBSCRIPTION_EVENT_LABEL = { requested: '플랜 신청', cancelled: '플랜 신청 취소', approved: '플랜 신청 승인', rejected: '플랜 신청 거절' };
const SCOPE_CHANGE_LABEL = { added: '담당 광고주 추가', removed: '담당 광고주에서 뺌', to_all: '전체 광고주로 바꿈', from_all: '일부 광고주로 줄임' };

function personName(id, names, fallback = '') {
  if (id === 'owner') return names?.owner || '대표 계정';
  if (id && names && names[String(id)]) return names[String(id)];
  return fallback;
}

function isFailure(d) {
  return d.result === 'fail' || d.result === 'failed' || d.ok === false || Boolean(d.error);
}

/**
 * activity_logs 한 줄 → 화면 한 줄(종류와 상관없이 같은 모양).
 * names: { [userId]: 이름 }, advertiserNames: { [advertiserId]: 이름 }
 */
const CAMPAIGN_ACTIONS = new Set(['campaign_toggle', 'campaign_budget_update']);

/**
 * 처리자 칸에 보일 이름.
 * 사람이 한 일은 그 사람 이름, 예약·규칙·자동 작업은 무엇이 했는지 알 수 있는 이름을 붙입니다.
 * inferred는 처리자가 안 남아 있던 이전 기록을 예약 실행 기록과 맞춰 본 결과입니다.
 */
export function securityLogActor(action, d, names = {}, inferred = null) {
  const via = d.via || inferred?.via || '';
  const person = d.actorName || personName(d.actorId, names) || d.actor || d.by || '';
  if (via === 'schedule' || via === 'performance') {
    const owner = personName(d.ownerId || inferred?.ownerId, names);
    const kind = via === 'schedule' ? '예약' : '성과 규칙';
    return owner ? `${kind} · ${owner}` : `자동(${via === 'schedule' ? '예약 실행' : '성과 규칙'})`;
  }
  if (person) return via === 'ai' ? `${person} (AI 추천)` : person;
  if (action === 'meta_leads_sheet_sync') return d.trigger === 'scheduled' ? '자동(시트 보내기)' : '';
  if (CAMPAIGN_ACTIONS.has(action)) return '알 수 없음(이전 기록)';
  return '';
}

export function describeSecurityLog(row, { names = {}, advertiserNames = {}, targetNames = {}, inferred = {} } = {}) {
  const d = (row && row.data) || {};
  const action = row?.action || d.action || '';
  const advertiserId = d.advertiserId && d.advertiserId !== '*' ? String(d.advertiserId) : '';
  const advertiser = d.advertiserName || (advertiserId && advertiserNames[advertiserId]) || (d.advertiserId === '*' ? '전체 광고주' : advertiserId);
  const actor = securityLogActor(action, d, names, inferred[String(row?.id ?? '')] || null);
  const campaignTarget = CAMPAIGN_ACTIONS.has(action) ? (targetNames[targetKey(d.channel, d.targetId)] || (d.targetId ? String(d.targetId) : '')) : '';
  const target = d.targetName || campaignTarget || personName(d.targetUserId, names) || d.email || '';
  let label = ADMIN_ACTION_LABEL[action] || action;
  let detail = '';
  let failed = isFailure(d);
  switch (action) {
    case 'sync_success': label = '동기화 성공'; detail = `${Number(d.count) || 0}건${d.note ? ` · ${d.note}` : ''}`; failed = false; break;
    case 'sync_failed': label = '동기화 실패'; detail = d.error || '알 수 없는 오류'; failed = true; break;
    case 'channel_connected': label = '계정 연결'; break;
    case 'channel_disconnected': label = '연결 해제'; break;
    case 'login_success': label = '로그인 성공'; detail = [{ kakao: '카카오', google: 'Google' }[d.method] || '', d.ip].filter(Boolean).join(' · '); failed = false; break;
    case 'login_failed': label = '로그인 실패'; detail = [{ kakao: '카카오', google: 'Google' }[d.method] || '', d.ip].filter(Boolean).join(' · '); failed = true; break;
    case 'report_mail_sent':
    case 'report_mail_failed': detail = [(Array.isArray(d.recipients) ? d.recipients : []).join(', '), d.filename, failed ? d.error : ''].filter(Boolean).join(' · '); break;
    case 'drive_archive_saved':
    case 'drive_archive_failed': detail = [d.filename, failed ? d.error : ''].filter(Boolean).join(' · '); break;
    case 'mail_viewed': detail = { list: '목록', message: '메일 한 통', attachment: '첨부 파일' }[d.kind] || ''; break;
    case 'user_scope_changed': detail = SCOPE_CHANGE_LABEL[d.change] || ''; break;
    case 'subscription_request': label = SUBSCRIPTION_EVENT_LABEL[d.event] || label; detail = d.planName || ''; break;
    case 'advertiser_subscription_changed': detail = Array.isArray(d.changes) ? d.changes.join(' · ') : ''; break;
    case 'campaign_toggle': {
      const to = d.data?.targetStatus;
      detail = [TARGET_TYPE_LABEL[d.targetType] || d.targetType, to === 'on' ? '켬' : to === 'off' ? '끔' : ''].filter(Boolean).join(' ');
      if (failed && d.error) detail = `${detail} · ${d.error}`;
      break;
    }
    case 'campaign_budget_update': {
      const budget = Number(d.data?.budget);
      detail = Number.isFinite(budget) && budget > 0 ? `${Math.round(budget).toLocaleString('ko-KR')}원` : '';
      if (failed && d.error) detail = `${detail} · ${d.error}`;
      break;
    }
    case 'kpi_revenue_basis': detail = d.basis === 'store' ? '자사몰 매출' : d.basis === 'media' ? '매체 전환 매출' : ''; break;
    case 'store_attribution_ga4': detail = d.connected ? `연결 · 속성 ${d.propertyId || ''}`.trim() : '연결 끊음'; break;
    case 'report_confirmed':
    case 'report_confirm_cancelled': detail = [d.from, d.to].filter(Boolean).join(' ~ '); break;
    case 'ad_plan_created':
    case 'ad_plan_ai_requested':
    case 'ad_plan_published':
    case 'ad_plan_unpublished':
    case 'ad_plan_share_on':
    case 'ad_plan_share_off':
    case 'ad_plan_deleted':
    case 'claude_draft_saved':
    case 'claude_draft_deleted': detail = d.title || ''; break;
    case 'report_sheet_push': detail = [d.tabName, Number.isFinite(Number(d.cellCount)) ? `${d.cellCount}칸` : ''].filter(Boolean).join(' · '); break;
    case 'meta_leads_sheet_sync': detail = [d.formName, `${Number(d.count) || 0}건`].filter(Boolean).join(' · '); if (d.trigger === 'scheduled') detail += ' · 자동'; break;
    case 'meta_leads_download': detail = [d.formName, `${Number(d.count ?? d.rowCount) || 0}건`, d.format].filter(Boolean).join(' · '); break;
    case 'advertiser_contact_created':
    case 'advertiser_contact_updated':
    case 'advertiser_contact_deleted': detail = d.contactName || ''; break;
    case 'advertiser_ai_key_connect':
    case 'advertiser_ai_key_disconnect': detail = [d.advertiserName, d.keyHint].filter(Boolean).join(' · '); break;
    default: break;
  }
  return {
    id: String(row?.id ?? ''),
    createdAt: row?.createdAt ?? row?.created_at ?? null,
    action,
    label,
    advertiser: advertiser || '',
    channel: channelLabel(d.channel),
    target: action.startsWith('login_') || action.startsWith('sync_') || action.startsWith('channel_') ? (d.email || '') : target,
    detail: String(detail || '').trim(),
    actor: actor || '',
    result: failed ? 'fail' : 'success',
  };
}

/** 이름을 찾아야 하는 사용자 ID / 광고주 ID 모음 */
/** 캠페인·세트·소재 이름을 찾을 때 쓰는 키(매체마다 ID 체계가 달라 매체를 함께 씁니다). */
export function targetKey(channel, targetId) {
  return `${channel || ''}:${targetId || ''}`;
}

/** 이름이 안 남은 캠페인 변경 기록들의 대상 ID와, 처리자가 안 남은 이전 기록 */
export function campaignLogsNeedingNames(rows) {
  const targets = [];
  const legacy = [];
  for (const r of rows || []) {
    const d = r?.data || {};
    const action = r?.action || d.action || '';
    if (!CAMPAIGN_ACTIONS.has(action) || !d.targetId) continue;
    if (!d.targetName) targets.push({ channel: String(d.channel || ''), targetId: String(d.targetId), targetType: String(d.targetType || d.data?.targetType || 'campaign') });
    if (!d.via && !d.actorId && !d.actorName && !d.actor) legacy.push(r);
  }
  return { targets, legacy };
}

/**
 * 처리자가 없는 이전 캠페인 변경 기록을 예약 실행 기록(automation_runs)과 맞춥니다.
 * 같은 대상을 다루는 예약 규칙이 그 기록 직전 10분 안에 실행됐으면 예약 실행으로 봅니다.
 * runs: [{ ruleName, targetId, ownerId, startedAt }]
 */
export function inferScheduledLogs(legacyRows, runs) {
  const out = {};
  for (const r of legacyRows || []) {
    const d = r?.data || {};
    const at = new Date(r.createdAt ?? r.created_at).getTime();
    if (!Number.isFinite(at)) continue;
    const hit = (runs || []).find(run => {
      const started = new Date(run.startedAt).getTime();
      return String(run.targetId) === String(d.targetId) && Number.isFinite(started) && started <= at + 60_000 && started >= at - 10 * 60_000;
    });
    if (hit) out[String(r.id)] = { via: 'schedule', ruleName: hit.ruleName || '', ownerId: hit.ownerId || '' };
  }
  return out;
}

export function idsInSecurityLogs(rows) {
  const users = new Set();
  const advertisers = new Set();
  for (const r of rows || []) {
    const d = r?.data || {};
    for (const v of [d.actorId, d.targetUserId, d.ownerId]) if (v && v !== 'owner' && /^[0-9a-f-]{36}$/i.test(String(v))) users.add(String(v));
    if (d.advertiserId && !d.advertiserName && /^[0-9a-f-]{36}$/i.test(String(d.advertiserId))) advertisers.add(String(d.advertiserId));
  }
  return { userIds: [...users], advertiserIds: [...advertisers] };
}
