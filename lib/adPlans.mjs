import { adPlanAiState } from './adPlanAi.mjs';

/**
 * adPlans.mjs – 보고서 > 운영 기획안
 *
 * 직원이 광고주별 운영 기획안을 서버에 저장하고, '광고주에게 공개'를 누르면 그 순간의 제목·본문을 따로 남깁니다.
 * 광고주 계정은 공개한 내용만 봅니다. 공개한 뒤 고친 내용과 내부 메모는 다시 공개하기 전까지 광고주에게 보내지 않습니다.
 */
/** 카톡은 주소별로 미리보기를 저장해 둡니다. 다시 공개하거나 미리보기 그림을 바꾸면 주소 끝(?v=)이 달라져 새로 읽습니다. 예전 주소도 그대로 열립니다. */
const SHARE_PREVIEW_VERSION = 'b';
export const AD_PLAN_TITLE_MAX = 120;
export const AD_PLAN_CONTENT_MAX = 60_000;
export const AD_PLAN_NOTE_MAX = 10_000;

/** 테이블. db/schema.sql에도 같은 내용이 있고, 서버가 처음 쓸 때 한 번 더 확인합니다(전부 IF NOT EXISTS). */
export const AD_PLAN_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS ad_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  internal_note TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_title TEXT,
  published_content TEXT,
  published_revision INTEGER,
  published_by TEXT,
  published_at TIMESTAMPTZ,
  ai_status TEXT,
  ai_request TEXT,
  ai_error TEXT,
  ai_started_at TIMESTAMPTZ,
  previous JSONB
);
CREATE INDEX IF NOT EXISTS idx_ad_plans_adv ON ad_plans(tenant_id, advertiser_id, updated_at DESC);
-- 로그인 없이 보는 공유 링크(/plan/<토큰>). 비어 있으면 링크가 없습니다.
ALTER TABLE ad_plans ADD COLUMN IF NOT EXISTS share_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ad_plans_share ON ad_plans(share_token) WHERE share_token IS NOT NULL;
`;

const allowed = (user, keys) => Boolean(user && !user.isAdvertiserAccount && (user.isOwner || keys.some(key => user.permissionKeys?.includes(key))));

/** 보기: 광고주 계정(공개한 것만, 광고주 범위는 서버가 따로 확인) 또는 보고서 권한이 있는 직원 */
export function canReadAdPlans(user) {
  return Boolean(user?.isAdvertiserAccount) || allowed(user, ['reports.view', 'reports.proposal', 'reports.generate']);
}
/** 작성·수정·삭제: 제안서 또는 보고서 생성 권한이 있는 직원 */
export function canEditAdPlans(user) {
  return allowed(user, ['reports.proposal', 'reports.generate']);
}
/** 광고주에게 공개·공개 취소: 확정 보고서와 같이 보고서 생성 권한이 있는 직원 */
export function canPublishAdPlans(user) {
  return allowed(user, ['reports.generate']);
}

/** 줄바꿈은 살리고 나머지 제어 문자는 지웁니다. */
const multiline = value => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();

export function normalizeAdPlan(body) {
  const title = String(body?.title ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  const content = multiline(body?.content);
  const internalNote = multiline(body?.internalNote);
  if (!title) return { error: '기획안 제목을 적어 주세요.' };
  // 길면 몰래 자르지 않고 알려서, 저장한 내용이 빠지는 일이 없게 합니다.
  if (title.length > AD_PLAN_TITLE_MAX) return { error: `제목은 ${AD_PLAN_TITLE_MAX}자까지 쓸 수 있어요.` };
  if (content.length > AD_PLAN_CONTENT_MAX) return { error: `본문은 ${AD_PLAN_CONTENT_MAX.toLocaleString('ko-KR')}자까지 쓸 수 있어요.` };
  if (internalNote.length > AD_PLAN_NOTE_MAX) return { error: `내부 메모는 ${AD_PLAN_NOTE_MAX.toLocaleString('ko-KR')}자까지 쓸 수 있어요.` };
  return { value: { title, content, internalNote } };
}

/**
 * DB 한 줄을 화면에 보낼 모양으로 바꿉니다. 광고주 계정에는 공개한 제목·본문·시각만 담습니다
 * (고치는 중인 내용, 내부 메모, 직원 이름은 넣지 않아요). 공개하지 않은 기획안이면 null입니다.
 */
export function adPlanForViewer(row, user, { withContent = false } = {}) {
  if (!row) return null;
  const base = { id: row.id, advertiserId: row.advertiser_id, advertiserName: row.advertiser_name };
  if (!user || user.isAdvertiserAccount) {
    if (!row.published_at) return null;
    return { ...base, title: row.published_title, publishedAt: row.published_at, ...(withContent ? { content: row.published_content } : {}) };
  }
  const ai = adPlanAiState(row);
  return {
    ...base, aiStatus: ai.status, aiError: ai.error, aiRequest: row.ai_request || null, title: row.title, revision: row.revision, updatedAt: row.updated_at, updatedBy: row.updated_by,
    publishedAt: row.published_at, publishedBy: row.published_by,
    hasUnpublishedChanges: Boolean(row.published_at) && row.published_revision !== row.revision,
    ...(withContent ? { content: row.content, internalNote: row.internal_note, canRestore: Boolean(row.previous), sharePath: row.published_at && row.share_token ? `/plan/${row.share_token}?v=${row.published_revision}${SHARE_PREVIEW_VERSION}` : null } : {}),
  };
}
