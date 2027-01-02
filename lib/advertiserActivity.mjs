/**
 * 광고주 > 활동 기록
 * ------------------------------------------------------------------
 * 광고주와 관련된 권한·담당자·계약(승인)·연동 변경을 서버 activity_logs에서 읽어
 * 화면에 보여줄 한 줄짜리 기록으로 바꿉니다. activity_logs는 DB 트리거로 추가만 되고
 * 수정·삭제는 막혀 있습니다(ACTIVITY_LOG_APPEND_ONLY_SQL).
 *
 * 기록 한 줄은 항상 data.advertiserId 하나에 묶입니다. 여러 광고주에 걸친 변경(팀원 담당 범위 등)은
 * 광고주마다 한 줄씩 남기고, "전체 광고주"로 바뀐 경우만 advertiserId '*'로 한 줄 남깁니다.
 */

/** 이 화면이 보여주는 기록 종류(activity_logs.action) */
export const ADVERTISER_ACTIVITY_ACTIONS = [
  'advertiser_manager_assigned',
  'advertiser_manager_removed',
  'advertiser_contact_created',
  'advertiser_contact_updated',
  'advertiser_contact_deleted',
  'advertiser_account_create',
  'signup_approved',
  'advertiser_invited',
  'advertiser_invite_reissued',
  'advertiser_invite_accepted',
  'advertiser_account_disabled',
  'advertiser_account_enabled',
  'advertiser_account_password_reset',
  'advertiser_account_deleted',
  'user_scope_changed',
  'subscription_request',
  'advertiser_subscription_changed',
  'advertiser_approval_requested',
  'advertiser_approval_approved',
  'advertiser_approval_revision_requested',
  'ad_talk_created',
  'ad_talk_status',
  'asset_shared',
  'asset_unshared',
  'channel_connected',
  'channel_disconnected',
  'advertiser_ai_key_connect',
  'advertiser_ai_key_disconnect',
  'ad_ledger_linked',
  'ad_ledger_unlinked',
];

/** 전체 광고주에 걸친 기록의 advertiserId */
export const ALL_ADVERTISERS = '*';

export const ACTIVITY_PAGE_SIZE = 50;

/** 서버 시작 때 적용: activity_logs를 추가만 되게(수정·삭제·비우기 불가) 하고, 광고주별 조회 색인을 만듭니다. */
export const ACTIVITY_LOG_APPEND_ONLY_SQL = [
  `CREATE OR REPLACE FUNCTION activity_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'activity_logs는 추가만 할 수 있어요(수정·삭제 불가)';
END
$fn$`,
  `DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_activity_logs_no_update_delete' AND tgrelid = 'activity_logs'::regclass) THEN
    CREATE TRIGGER trg_activity_logs_no_update_delete BEFORE UPDATE OR DELETE ON activity_logs
      FOR EACH ROW EXECUTE FUNCTION activity_logs_append_only();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_activity_logs_no_truncate' AND tgrelid = 'activity_logs'::regclass) THEN
    CREATE TRIGGER trg_activity_logs_no_truncate BEFORE TRUNCATE ON activity_logs
      FOR EACH STATEMENT EXECUTE FUNCTION activity_logs_append_only();
  END IF;
END
$do$`,
  `CREATE INDEX IF NOT EXISTS idx_activity_logs_advertiser ON activity_logs (tenant_id, (data->>'advertiserId'), id DESC)`,
];

/** 광고주 한 곳의 기록 조회 SQL. 파라미터: tenantId, actions, advertiserId, beforeId(없으면 null), limit */
export const ADVERTISER_ACTIVITY_SQL = `SELECT id, action, data, created_at AS "createdAt"
  FROM activity_logs
 WHERE tenant_id = $1 AND action = ANY($2::text[])
   AND (data->>'advertiserId') IN ($3, '${ALL_ADVERTISERS}')
   AND ($4::bigint IS NULL OR id < $4::bigint)
 ORDER BY id DESC
 LIMIT $5`;

/** 다음 쪽 커서: 숫자만 받습니다. */
export function parseBeforeId(value) {
  const s = String(value ?? '').trim();
  return /^\d{1,18}$/.test(s) ? s : null;
}

function idList(value) {
  return Array.isArray(value) ? [...new Set(value.map(v => String(v)).filter(Boolean))] : [];
}

/**
 * 팀원 담당 광고주 범위 변경을 광고주별 기록으로 나눕니다.
 * before/after: null = 전체 광고주, 배열 = 그 광고주들. 새 계정은 before를 []로 넘깁니다.
 * 돌려주는 값: [{ advertiserId, change: 'added'|'removed'|'to_all'|'from_all', advertiserIdsAfter? }]
 */
export function scopeChangeEntries(before, after) {
  const beforeAll = before === null;
  const afterAll = after === null;
  if (beforeAll && afterAll) return [];
  if (afterAll) return [{ advertiserId: ALL_ADVERTISERS, change: 'to_all' }];
  const afterIds = idList(after);
  if (beforeAll) return [{ advertiserId: ALL_ADVERTISERS, change: 'from_all', advertiserIdsAfter: afterIds }];
  const beforeIds = idList(before);
  return [
    ...afterIds.filter(id => !beforeIds.includes(id)).map(id => ({ advertiserId: id, change: 'added' })),
    ...beforeIds.filter(id => !afterIds.includes(id)).map(id => ({ advertiserId: id, change: 'removed' })),
  ];
}

const SUBSCRIPTION_STATUS_LABEL = { trial: '체험', active: '사용 중', past_due: '결제 지연', paused: '일시중지', cancelled: '해지' };
const ENTITLEMENT_LABEL = {
  automationEnabled: '자동화 사용',
  blogEnabled: '블로그 사용',
  blogPostsPerMonth: '블로그 월 한도',
  videoScriptsPerMonth: '영상 대본 월 한도',
  documentsPerMonth: '문서 월 한도',
  adCreationsPerMonth: '광고 제작 월 한도',
  aiCreditsPerMonth: 'AI 크레딧 월 한도',
  blogIntegrations: '블로그 연동 수',
  clickGuardEnabled: '부정클릭차단 사용',
};
const META_LEADS_MENU_KEY = 'meta-leads';

function sameValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
function onOff(v) { return v ? '켬' : '끔'; }
function limitText(v) { return v === null || v === undefined ? '제한 없음' : String(v); }

/**
 * 계약·구독 변경 전후를 비교해 사람이 읽을 변경 목록을 만듭니다(바뀐 것만).
 * before/after: advertiser_subscriptions 행(plan_name, status, renews_at, note, entitlements)
 */
export function subscriptionChanges(before, after) {
  const b = before || {};
  const a = after || {};
  const out = [];
  if (!sameValue(b.plan_name, a.plan_name)) out.push(`상품 ${b.plan_name || '미설정'} → ${a.plan_name || '미설정'}`);
  if (!sameValue(b.status, a.status)) out.push(`상태 ${SUBSCRIPTION_STATUS_LABEL[b.status] || b.status || '-'} → ${SUBSCRIPTION_STATUS_LABEL[a.status] || a.status || '-'}`);
  const day = v => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');
  if (day(b.renews_at) !== day(a.renews_at)) out.push(`갱신일 ${day(b.renews_at) || '-'} → ${day(a.renews_at) || '-'}`);
  if (!sameValue(b.note, a.note)) out.push('메모 변경');
  const be = b.entitlements || {};
  const ae = a.entitlements || {};
  for (const key of Object.keys(ENTITLEMENT_LABEL)) {
    if (sameValue(be[key], ae[key])) continue;
    const isFlag = typeof ae[key] === 'boolean' || typeof be[key] === 'boolean';
    out.push(isFlag ? `${ENTITLEMENT_LABEL[key]} ${onOff(ae[key])}` : `${ENTITLEMENT_LABEL[key]} ${limitText(be[key])} → ${limitText(ae[key])}`);
  }
  if (!sameValue(be.menuKeys, ae.menuKeys)) {
    const bm = Array.isArray(be.menuKeys) ? be.menuKeys : [];
    const am = Array.isArray(ae.menuKeys) ? ae.menuKeys : [];
    const leadsBefore = bm.includes(META_LEADS_MENU_KEY);
    const leadsAfter = am.includes(META_LEADS_MENU_KEY);
    if (leadsBefore !== leadsAfter) out.push(`메타 잠재고객 메뉴 ${leadsAfter ? '열림' : '닫힘'}`);
    const others = list => list.filter(k => k !== META_LEADS_MENU_KEY).slice().sort().join(',');
    if (others(bm) !== others(am)) out.push('광고주 메뉴 구성 변경');
  }
  return out;
}

const CHANNEL_LABEL = { meta: 'Meta', naver: '네이버', google: '구글', kakao: '카카오', kakao_moment: '카카오모먼트', daangn: '당근', tiktok: '틱톡', ga4: 'GA4' };
const CATEGORY_LABEL = { manager: '담당자', permission: '권한', contract: '계약·승인', share: '공유 자료', connection: '연동' };
const AI_PROVIDER_LABEL = { openai: 'ChatGPT', anthropic: 'Claude' };
const REQUEST_EVENT_LABEL = { requested: '플랜 신청', cancelled: '플랜 신청 취소', approved: '플랜 신청 승인', rejected: '플랜 신청 거절' };

function personName(id, names, fallback) {
  if (id === 'owner') return names?.owner || '대표 계정';
  if (id && names && names[String(id)]) return names[String(id)];
  return fallback || '';
}

/**
 * activity_logs 한 줄 → 화면 한 줄.
 * viewerAdvertiserId: 지금 보고 있는 광고주(전체 범위 변경 기록의 문장을 그 광고주 기준으로 만듭니다).
 * names: { [userId]: 이름 } (actorId·targetUserId 이름 찾기)
 */
export function describeAdvertiserActivity(row, { viewerAdvertiserId = '', names = {} } = {}) {
  const d = (row && row.data) || {};
  const action = row?.action || d.action || '';
  const actor = d.actorName || personName(d.actorId, names, '') || d.actor || d.by || '';
  const target = d.targetName || personName(d.targetUserId, names, '') || d.email || '팀원';
  let category = 'permission';
  let title = action;
  let detail = '';
  switch (action) {
    case 'advertiser_manager_assigned':
      category = 'manager'; title = `${target}님을 내부 담당자로 지정`;
      if (d.scopeWidened) detail = '담당 광고주 범위에도 이 광고주를 추가했어요.';
      break;
    case 'advertiser_manager_removed':
      category = 'manager'; title = `${target}님을 내부 담당자에서 뺌`; break;
    case 'advertiser_contact_created':
      category = 'manager'; title = `광고주 담당자 ${d.contactName || ''} 추가`; break;
    case 'advertiser_contact_updated':
      category = 'manager'; title = `광고주 담당자 ${d.contactName || ''} 정보 수정`; break;
    case 'advertiser_contact_deleted':
      category = 'manager'; title = `광고주 담당자 ${d.contactName || ''} 삭제`; break;
    case 'advertiser_account_create':
      title = '광고주 포털 계정 발급'; detail = d.email || ''; break;
    case 'signup_approved':
      title = '가입 신청을 광고주 포털 계정으로 승인'; detail = d.email || ''; break;
    case 'advertiser_invited':
      title = '광고주 이메일 초대'; detail = d.email ? `${d.email} · 광고주가 정보를 입력하기 전` : ''; break;
    case 'advertiser_invite_reissued':
      title = '광고주 초대 링크 다시 만듦'; detail = d.email ? `${d.email} · 이전 링크는 못 씀` : '이전 링크는 못 씀'; break;
    case 'advertiser_invite_accepted':
      title = '광고주가 초대 링크에서 정보 입력을 마침'; detail = [d.advertiserName, d.targetName, d.email].filter(Boolean).join(' · '); break;
    case 'advertiser_account_disabled':
      title = '광고주 포털 계정 사용 중지'; detail = d.email ? `${d.email} · 로그인 즉시 끊김` : '로그인 즉시 끊김'; break;
    case 'advertiser_account_enabled':
      title = '광고주 포털 계정 다시 사용'; detail = d.email || ''; break;
    case 'advertiser_account_password_reset':
      title = '광고주 포털 계정 비밀번호 재설정'; detail = d.email || ''; break;
    case 'advertiser_account_deleted':
      title = '광고주 포털 계정 삭제'; detail = d.email || ''; break;
    case 'user_scope_changed': {
      const via = d.via === 'invite' ? '초대하면서 ' : d.via === 'signup' ? '가입 승인하면서 ' : '';
      if (d.change === 'added') {
        title = `${target}님이 이 광고주를 볼 수 있게 됨`;
        detail = `${via}담당 광고주 범위에 추가`;
      } else if (d.change === 'removed') {
        title = `${target}님의 담당 범위에서 이 광고주를 뺌`;
      } else if (d.change === 'to_all') {
        title = `${target}님의 담당 범위를 전체 광고주로 바꿈`;
        detail = via ? `${via}전체 광고주로 지정` : '';
      } else if (d.change === 'from_all') {
        const keeps = idList(d.advertiserIdsAfter).includes(String(viewerAdvertiserId));
        title = keeps ? `${target}님의 담당 범위를 일부 광고주로 줄임` : `${target}님의 담당 범위에서 이 광고주가 빠짐`;
        detail = keeps ? '이 광고주는 계속 볼 수 있어요.' : '전체 광고주에서 일부 광고주로 바뀌었어요.';
      }
      break;
    }
    case 'subscription_request':
      category = 'contract'; title = REQUEST_EVENT_LABEL[d.event] || '플랜 신청 처리'; detail = d.planName || ''; break;
    case 'advertiser_subscription_changed':
      category = 'contract'; title = '계약·구독 변경'; detail = Array.isArray(d.changes) ? d.changes.join(' · ') : ''; break;
    case 'advertiser_approval_requested':
      category = 'contract'; title = `승인 요청 등록: ${d.approvalTitle || ''}`; detail = d.targetLabel || ''; break;
    case 'advertiser_approval_approved':
      category = 'contract'; title = `${d.byAdvertiser ? '광고주가 ' : ''}승인: ${d.approvalTitle || ''}`; detail = [d.targetLabel, d.decisionNote].filter(Boolean).join(' · '); break;
    case 'advertiser_approval_revision_requested':
      category = 'contract'; title = `${d.byAdvertiser ? '광고주가 ' : ''}수정 요청: ${d.approvalTitle || ''}`; detail = [d.targetLabel, d.decisionNote].filter(Boolean).join(' · '); break;
    case 'ad_talk_created':
      category = 'contract'; title = `${d.byAdvertiser ? '광고주가 ' : ''}소통방 요청 등록: ${d.title || ''}`; detail = d.kindLabel || ''; break;
    case 'ad_talk_status':
      category = 'contract'; title = `${d.byAdvertiser ? '광고주가 ' : ''}소통방 요청 '${d.statusLabel || ''}': ${d.title || ''}`; detail = d.note || ''; break;
    case 'asset_shared':
      category = 'share'; title = `자료 공유: ${d.assetName || ''}`; detail = d.assetTypeLabel || ''; break;
    case 'asset_unshared':
      category = 'share'; title = `자료 공유 해제: ${d.assetName || ''}`; detail = d.assetTypeLabel || ''; break;
    case 'channel_connected':
      category = 'connection'; title = `${CHANNEL_LABEL[d.channel] || d.channel || '매체'} 광고계정 연결`; break;
    case 'channel_disconnected':
      category = 'connection'; title = `${CHANNEL_LABEL[d.channel] || d.channel || '매체'} 광고계정 연결 해제`; break;
    case 'advertiser_ai_key_connect':
      category = 'connection'; title = `${AI_PROVIDER_LABEL[d.provider] || 'AI'} 키 연결`; detail = [d.keyHint, d.model].filter(Boolean).join(' · '); break;
    case 'advertiser_ai_key_disconnect':
      category = 'connection'; title = `${AI_PROVIDER_LABEL[d.provider] || 'AI'} 키 연결 해제`; detail = d.keyHint || ''; break;
    case 'ad_ledger_linked':
      category = 'connection'; title = '광고계정 장부와 연결'; detail = [d.media, d.advertiserName, d.accountNo].filter(Boolean).join(' · '); break;
    case 'ad_ledger_unlinked':
      category = 'connection'; title = '광고계정 장부 연결 해제'; detail = [d.media, d.advertiserName, d.accountNo].filter(Boolean).join(' · '); break;
    default:
      break;
  }
  return {
    id: String(row?.id ?? ''),
    createdAt: row?.createdAt ?? row?.created_at ?? d.at ?? null,
    action,
    category,
    categoryLabel: CATEGORY_LABEL[category],
    title: title.replace(/\s{2,}/g, ' ').trim(),
    detail,
    actor: actor || '시스템',
    result: d.result === 'fail' ? 'fail' : 'success',
  };
}

/** 이름을 찾아야 하는 사용자 ID 모음 */
export function userIdsInActivity(rows) {
  const ids = new Set();
  for (const r of rows || []) {
    const d = r?.data || {};
    for (const v of [d.actorId, d.targetUserId]) if (v && v !== 'owner' && /^[0-9a-f-]{36}$/i.test(String(v))) ids.add(String(v));
  }
  return [...ids];
}
