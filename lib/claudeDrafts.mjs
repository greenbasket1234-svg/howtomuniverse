/**
 * claudeDrafts.mjs – 보고서 > 클로드 초안
 *
 * 직원이 Claude에게 부탁해 만든 글(월간 보고서 인사이트 문장, 광고 문구 시안)을 HOWTOM 연결로 저장해 두는 곳입니다.
 * 사이트 AI 키를 쓰지 않습니다. 글은 직원의 Claude가 쓰고, 유니버스는 저장·보여주기만 합니다.
 *  - 광고주 계정은 보지도 쓰지도 못합니다(직원 전용). 광고주에게 보내는 일은 직원이 보고서·광고 화면에서 직접 합니다.
 *  - 고치지 않고 새로 저장합니다. 같은 광고주·같은 종류는 가장 최근 것이 위에 옵니다.
 */

export const CLAUDE_DRAFT_KINDS = ['report-insights', 'ad-copy'];
export const CLAUDE_DRAFT_KIND_LABEL = { 'report-insights': '보고서 문장', 'ad-copy': '광고 문구' };
export const CLAUDE_DRAFT_TITLE_MAX = 120;
export const CLAUDE_DRAFT_NOTE_MAX = 2000;
export const INSIGHT_LINES_MAX = 10;
export const INSIGHT_LINE_MAX = 500;
export const AD_COPY_VARIANTS_MAX = 10;
export const AD_COPY_FIELD_MAX = { headline: 120, description: 300, body: 1500, cta: 40 };

/** 테이블. db/schema.sql에도 같은 내용이 있고, 서버가 처음 쓸 때 한 번 더 확인합니다(전부 IF NOT EXISTS라 기존 표는 건드리지 않음). */
export const CLAUDE_DRAFT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS claude_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('report-insights', 'ad-copy')),
  month TEXT,
  title TEXT NOT NULL,
  body JSONB NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_claude_drafts_adv ON claude_drafts(tenant_id, advertiser_id, kind, created_at DESC);
`;

const allowed = (user, keys) => Boolean(user && !user.isAdvertiserAccount && (user.isOwner || keys.some(key => user.permissionKeys?.includes(key))));

/** 보기: 보고서 권한이 있는 직원(운영 기획안과 같음). 광고주 계정은 안 됩니다. */
export function canReadClaudeDrafts(user) {
  return allowed(user, ['reports.view', 'reports.proposal', 'reports.generate']);
}
/** 저장·삭제: 제안서 또는 보고서 생성 권한이 있는 직원(운영 기획안 작성과 같음) */
export function canEditClaudeDrafts(user) {
  return allowed(user, ['reports.proposal', 'reports.generate']);
}

const oneLine = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const multiline = value => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
const isMonth = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));

/**
 * 받은 값을 확인합니다. 길면 몰래 자르지 않고 알려서, 저장한 내용이 빠지는 일이 없게 합니다.
 * @returns {{ value?: { kind, month, title, body, note }, error?: string }}
 */
export function normalizeClaudeDraft(input) {
  const kind = String(input?.kind ?? '');
  if (!CLAUDE_DRAFT_KINDS.includes(kind)) return { error: `종류를 골라 주세요(${CLAUDE_DRAFT_KINDS.join(', ')}).` };
  const note = multiline(input?.note);
  if (note.length > CLAUDE_DRAFT_NOTE_MAX) return { error: `메모는 ${CLAUDE_DRAFT_NOTE_MAX.toLocaleString('ko-KR')}자까지 쓸 수 있어요.` };
  let title = oneLine(input?.title);
  if (title.length > CLAUDE_DRAFT_TITLE_MAX) return { error: `제목은 ${CLAUDE_DRAFT_TITLE_MAX}자까지 쓸 수 있어요.` };

  if (kind === 'report-insights') {
    const month = String(input?.month ?? '').trim();
    if (!isMonth(month)) return { error: '보고서 달을 YYYY-MM 모양으로 적어 주세요(예: 2026-12).' };
    if (!Array.isArray(input?.lines)) return { error: '문장 목록(lines)이 필요해요.' };
    const lines = input.lines.map(multiline).filter(Boolean);
    if (!lines.length) return { error: '저장할 문장이 없어요.' };
    if (lines.length > INSIGHT_LINES_MAX) return { error: `문장은 ${INSIGHT_LINES_MAX}개까지 저장할 수 있어요.` };
    if (lines.some(l => l.length > INSIGHT_LINE_MAX)) return { error: `문장 하나는 ${INSIGHT_LINE_MAX}자까지 쓸 수 있어요.` };
    if (!title) title = `${Number(month.slice(5))}월 보고서 인사이트`;
    return { value: { kind, month, title, body: { lines }, note } };
  }

  const channel = oneLine(input?.channel);
  const product = oneLine(input?.product);
  if (channel.length > 40) return { error: '매체 이름은 40자까지 쓸 수 있어요.' };
  if (product.length > 120) return { error: '상품·서비스 이름은 120자까지 쓸 수 있어요.' };
  if (!Array.isArray(input?.variants)) return { error: '문구 목록(variants)이 필요해요.' };
  const variants = [];
  for (const raw of input.variants) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: '문구 하나하나는 제목·설명·본문·CTA를 담은 묶음이어야 해요.' };
    const v = {};
    for (const [field, max] of Object.entries(AD_COPY_FIELD_MAX)) {
      const text = field === 'body' ? multiline(raw[field]) : oneLine(raw[field]);
      if (text.length > max) return { error: `${{ headline: '제목', description: '설명', body: '본문', cta: 'CTA' }[field]}은(는) ${max}자까지 쓸 수 있어요.` };
      v[field] = text;
    }
    if (v.headline || v.body) variants.push(v);
  }
  if (!variants.length) return { error: '저장할 문구가 없어요. 제목이나 본문이 있는 문구를 보내 주세요.' };
  if (variants.length > AD_COPY_VARIANTS_MAX) return { error: `문구는 ${AD_COPY_VARIANTS_MAX}개까지 저장할 수 있어요.` };
  if (!title) title = [product, channel, '광고 문구'].filter(Boolean).join(' ');
  return { value: { kind, month: null, title, body: { channel, product, variants }, note } };
}

/** DB 한 줄을 화면에 보낼 모양으로 바꿉니다(직원에게만 보냄). */
export function claudeDraftForViewer(row) {
  if (!row) return null;
  const body = row.body && typeof row.body === 'object' ? row.body : {};
  return {
    id: row.id, advertiserId: row.advertiser_id, advertiserName: row.advertiser_name, kind: row.kind, kindLabel: CLAUDE_DRAFT_KIND_LABEL[row.kind] || row.kind,
    month: row.month || null, title: row.title, note: row.note || '', createdBy: row.created_by || null, createdAt: row.created_at,
    ...(row.kind === 'report-insights'
      ? { lines: Array.isArray(body.lines) ? body.lines : [] }
      : { channel: body.channel || '', product: body.product || '', variants: Array.isArray(body.variants) ? body.variants : [] }),
  };
}
