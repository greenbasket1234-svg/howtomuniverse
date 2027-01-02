/**
 * 플러스 서비스 > 카카오 메시지 CRM
 * ------------------------------------------------------------------
 * 광고주가 자기 고객에게 카카오 알림톡(정보성)과 브랜드 메시지(광고)를 보내는 기능의 규칙·SQL 모음입니다.
 * 실제 발송은 카카오 공식 딜러사 API(lib/messageCrmProvider.mjs, 센드온)를 거칩니다.
 *
 * 지키는 규칙
 * - 전화번호는 개인정보입니다. 목록에는 가린 번호만 보여 주고, 로그·activity_logs에는 번호를 남기지 않습니다.
 *   발송이 끝난 수신자 행의 번호는 지웁니다(고객 명단에만 남음).
 * - 광고(브랜드 메시지)는 광고 수신에 동의했고 수신거부하지 않은 고객에게만, (광고) 표시와 무료 수신거부 문구가
 *   있을 때만, 한국 시간 08:00~20:50에만 보냅니다(카카오 브랜드 메시지 발송 가능 시간, 야간 광고 금지 21~08시보다 좁음).
 * - 알림톡은 카카오 심사를 통과한 템플릿(템플릿 ID가 있는 것)만 보냅니다. 수신거부한 고객은 알림톡도 빼요.
 * - 한 발송 안에서 같은 고객에게 두 번 가지 않게 수신자는 (발송, 고객) 하나만 만들고, 보낼 때 한 묶음씩
 *   'sending'으로 바꾼 뒤 보냅니다. 발송사 응답을 못 받은 묶음은 '확인 필요'로 두고 자동으로 다시 보내지 않습니다.
 */

export const CRM_KINDS = ['alimtalk', 'brand', 'sms', 'sms_ad'];
/** 광고라서 수신 동의·(광고) 표시·수신거부 문구·발송 시간을 지켜야 하는 종류 */
export const isAdKind = kind => kind === 'brand' || kind === 'sms_ad';
export const isSmsKind = kind => kind === 'sms' || kind === 'sms_ad';
export const CRM_KIND_LABEL = { alimtalk: '알림톡(정보성)', brand: '브랜드 메시지(광고)', sms: '안내 문자(정보성)', sms_ad: '광고 문자' };
export const CRM_TEMPLATE_REVIEW = ['draft', 'requested', 'approved', 'rejected'];
export const CRM_TEMPLATE_REVIEW_LABEL = { draft: '작성 중', requested: '카카오 심사 중', approved: '승인됨', rejected: '반려됨' };
export const CRM_CAMPAIGN_STATUS_LABEL = {
  draft: '작성 중', requested: '승인 대기', approved: '발송 예약', sending: '보내는 중', done: '발송 끝',
  failed: '실패', cancelled: '취소', rejected: '반려',
};
export const CRM_RECIPIENT_STATUS_LABEL = {
  pending: '대기', sending: '보내는 중', accepted: '접수', success: '성공', failed: '실패', skipped: '제외', unknown: '확인 필요',
};
/** 지원하는 치환 문구. 템플릿에 #{이름}을 쓰면 고객 이름(없으면 '고객')으로 바뀌어요. */
export const CRM_VARIABLES = ['#{이름}'];
export const CRM_AD_PREFIX = '(광고)';
export const CRM_BODY_MAX = { alimtalk: 1000, brand: 1300, sms: 1000, sms_ad: 1000 };
/** 문자 길이 기준(바이트, 한글 2바이트): 90까지 단문(SMS), 2,000까지 장문(LMS) */
export const SMS_MAX_BYTES = 90;
export const LMS_MAX_BYTES = 2000;
export const CRM_IMPORT_MAX = 5000;
export const CRM_SEND_BATCH = 500;
export const CRM_CUSTOMER_PAGE = 200;
/** 브랜드 메시지(광고)를 보낼 수 있는 한국 시간(분 단위, 08:00 ~ 20:50) */
export const CRM_AD_WINDOW = { startMin: 8 * 60, endMin: 20 * 60 + 50 };
export const CRM_PLAN_REQUIRED = '카카오 메시지 CRM은 유료 플랜에서 쓸 수 있어요. 담당 매니저에게 문의해 주세요.';

export const MESSAGE_CRM_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS crm_settings (
  advertiser_id UUID PRIMARY KEY REFERENCES advertisers(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  pf_id TEXT,
  channel_name TEXT,
  opt_out_line TEXT,
  alimtalk_price NUMERIC(10,2),
  brand_price NUMERIC(10,2),
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS crm_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  name TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'manual',
  source_ref TEXT,
  marketing_consent BOOLEAN NOT NULL DEFAULT false,
  consent_source TEXT,
  consent_at TIMESTAMPTZ,
  opted_out_at TIMESTAMPTZ,
  opt_out_source TEXT,
  memo TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_crm_customers_adv ON crm_customers(tenant_id, advertiser_id, created_at DESC);
CREATE TABLE IF NOT EXISTS crm_consent_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES crm_customers(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('opt_in','opt_out','revoke')),
  source TEXT,
  actor TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_consent_events_customer ON crm_consent_events(customer_id, created_at DESC);
CREATE TABLE IF NOT EXISTS crm_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('alimtalk','brand')),
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  button_name TEXT,
  button_url TEXT,
  provider_template_id TEXT,
  review_status TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft','requested','approved','rejected')),
  archived BOOLEAN NOT NULL DEFAULT false,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_templates_adv ON crm_templates(tenant_id, advertiser_id, created_at DESC);
CREATE TABLE IF NOT EXISTS crm_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  template_id UUID REFERENCES crm_templates(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('alimtalk','brand')),
  title TEXT NOT NULL,
  body_snapshot TEXT NOT NULL,
  button_name TEXT,
  button_url TEXT,
  provider_template_id TEXT,
  audience JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','requested','approved','sending','done','failed','cancelled','rejected')),
  requested_by TEXT,
  requested_by_name TEXT,
  approved_by TEXT,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  decision_note TEXT,
  provider TEXT,
  provider_group_ids TEXT[] NOT NULL DEFAULT '{}',
  recipient_count INT NOT NULL DEFAULT 0,
  success_count INT NOT NULL DEFAULT 0,
  fail_count INT NOT NULL DEFAULT 0,
  unit_price NUMERIC(10,2),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ,
  last_error TEXT,
  created_by TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_campaigns_adv ON crm_campaigns(tenant_id, advertiser_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_campaigns_due ON crm_campaigns(status, scheduled_at);
CREATE TABLE IF NOT EXISTS crm_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES crm_campaigns(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES crm_customers(id) ON DELETE SET NULL,
  phone TEXT,
  name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','accepted','success','failed','skipped','unknown')),
  provider_message_id TEXT,
  status_code TEXT,
  status_message TEXT,
  sent_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, customer_id)
);
CREATE INDEX IF NOT EXISTS idx_crm_recipients_campaign ON crm_recipients(campaign_id, status);
`;

/** 이미 만들어진 테이블에 문자 발송용 칸과 종류를 더합니다. 여러 번 돌려도 같아요. */
export const MESSAGE_CRM_SMS_MIGRATION_SQL = `
ALTER TABLE crm_settings ADD COLUMN IF NOT EXISTS sms_sender TEXT;
ALTER TABLE crm_settings ADD COLUMN IF NOT EXISTS sms_price NUMERIC(10,2);
ALTER TABLE crm_settings ADD COLUMN IF NOT EXISTS lms_price NUMERIC(10,2);
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_templates','crm_campaigns'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = t::regclass AND conname = t || '_kind_check' AND pg_get_constraintdef(oid) LIKE '%sms_ad%') THEN
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, t || '_kind_check');
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (kind IN (''alimtalk'',''brand'',''sms'',''sms_ad''))', t, t || '_kind_check');
    END IF;
  END LOOP;
END $$;
`;

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanBody = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

/* ── 전화번호 ─────────────────────────────────────────────── */

/**
 * 휴대폰 번호를 '01012345678' 형태로 바꿉니다. +82·82로 시작해도 받습니다. 휴대폰 번호가 아니면 null.
 */
export function normalizePhone(value) {
  let d = String(value ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+82')) d = '0' + d.slice(3);
  else if (d.startsWith('82') && d.length >= 11) d = '0' + d.slice(2);
  d = d.replace(/\D/g, '');
  if (d.startsWith('00')) return null;
  if (/^1\d{9}$/.test(d)) d = '0' + d; // 앞자리 0이 빠진 엑셀 값(1012345678)
  return /^01[016789]\d{7,8}$/.test(d) ? d : null;
}

/** 목록용 가린 번호: 010-****-5678 */
export function maskPhone(phone) {
  const d = String(phone ?? '');
  if (d.length < 8) return d ? '***' : '';
  return `${d.slice(0, 3)}-****-${d.slice(-4)}`;
}

/** 화면에 보이는 번호: 010-1234-5678 */
export function formatPhone(phone) {
  const d = String(phone ?? '');
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
}

/* ── 고객 ──────────────────────────────────────────────────── */

export function normalizeTags(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[,\n]/);
  return [...new Set(list.map(t => clean(t, 30)).filter(Boolean))].slice(0, 10);
}

const YES = /^(y|yes|true|1|o|동의|예|네|수신동의|동의함)$/i;
/** 엑셀·CSV의 '광고 수신 동의' 칸 값 → true/false */
export function parseConsentCell(value) {
  return YES.test(String(value ?? '').trim());
}

/**
 * 고객 한 명 입력 검사(직접 입력·파일 한 줄 공통).
 * 동의 여부는 동의 출처가 있어야 기록해요(누가·어디서 받았는지 모르는 동의는 인정하지 않음).
 * @returns {{ error: string } | { value: { phone, name, tags, memo, marketingConsent, consentSource } }}
 */
export function parseCustomerInput(body = {}) {
  const phone = normalizePhone(body.phone);
  if (!phone) return { error: '휴대폰 번호가 맞지 않아요.' };
  const marketingConsent = body.marketingConsent === true || parseConsentCell(body.marketingConsent);
  const consentSource = clean(body.consentSource, 120);
  if (marketingConsent && !consentSource) return { error: '광고 수신 동의를 받은 곳(예: 매장 신청서, 홈페이지 가입)을 적어 주세요.' };
  return {
    value: {
      phone,
      name: clean(body.name, 40) || null,
      tags: normalizeTags(body.tags),
      memo: clean(body.memo, 300) || null,
      marketingConsent,
      consentSource: marketingConsent ? consentSource : null,
    },
  };
}

/**
 * 파일(CSV·엑셀)에서 읽은 줄들을 고객으로 바꿉니다. 같은 번호가 여러 번 나오면 처음 것만 씁니다.
 * columns: { phone, name, consent, tags } 각 열 이름. consentSource: 파일 전체에 붙일 동의 출처.
 */
export function parseCustomerImport(rows, columns = {}, { consentSource = '', defaultTags = [] } = {}) {
  const list = Array.isArray(rows) ? rows.slice(0, CRM_IMPORT_MAX + 1) : [];
  if (list.length > CRM_IMPORT_MAX) return { error: `한 번에 ${CRM_IMPORT_MAX.toLocaleString('ko-KR')}명까지 올릴 수 있어요.` };
  if (!columns.phone) return { error: '전화번호 열을 골라 주세요.' };
  const source = clean(consentSource, 120);
  const seen = new Set();
  const customers = [];
  const invalid = [];
  let duplicates = 0;
  let consentWithoutSource = 0;
  list.forEach((row, index) => {
    const phone = normalizePhone(row?.[columns.phone]);
    if (!phone) { invalid.push(index + 2); return; }
    if (seen.has(phone)) { duplicates += 1; return; }
    seen.add(phone);
    let consent = columns.consent ? parseConsentCell(row?.[columns.consent]) : false;
    if (consent && !source) { consent = false; consentWithoutSource += 1; }
    customers.push({
      phone,
      name: columns.name ? clean(row?.[columns.name], 40) || null : null,
      tags: normalizeTags([...(defaultTags || []), ...(columns.tags ? normalizeTags(row?.[columns.tags]) : [])]),
      marketingConsent: consent,
      consentSource: consent ? source : null,
    });
  });
  return { value: { customers, invalidRows: invalid.slice(0, 50), invalidCount: invalid.length, duplicates, consentWithoutSource } };
}

/**
 * 메타 잠재고객(리드) → 고객. 전화번호 답이 있는 리드만 씁니다.
 * consentKey를 고르면 그 동의 항목에 체크한 리드만 광고 수신 동의로 기록합니다(출처: 메타 잠재고객 양식 이름).
 */
export function customersFromLeads(leads, { phoneKey, nameKey, consentKey, formName = '' } = {}) {
  const seen = new Set();
  const out = [];
  let noPhone = 0;
  for (const lead of Array.isArray(leads) ? leads : []) {
    const answers = lead?.answers || {};
    const phoneRaw = phoneKey ? answers[phoneKey] : (answers.phone_number ?? answers.phone ?? '');
    const phone = normalizePhone(phoneRaw);
    if (!phone) { noPhone += 1; continue; }
    if (seen.has(phone)) continue;
    seen.add(phone);
    const consent = Boolean(consentKey && (lead.consents || []).some(c => c.key === consentKey && c.checked));
    out.push({
      phone,
      name: clean(nameKey ? answers[nameKey] : (answers.full_name ?? answers.name ?? ''), 40) || null,
      tags: ['메타 잠재고객'],
      sourceRef: lead.id ? String(lead.id).slice(0, 60) : null,
      marketingConsent: consent,
      consentSource: consent ? clean(`메타 잠재고객 양식 '${formName}' 동의 항목`, 120) : null,
    });
  }
  return { customers: out, noPhone };
}

export function customerRowToJson(row, { showPhone = false } = {}) {
  return {
    customerId: String(row.id),
    phone: showPhone ? formatPhone(row.phone) : maskPhone(row.phone),
    name: row.name || '',
    tags: row.tags || [],
    source: row.source,
    marketingConsent: Boolean(row.marketing_consent) && !row.opted_out_at,
    consentSource: row.consent_source || '',
    consentAt: row.consent_at ? new Date(row.consent_at).toISOString() : null,
    optedOutAt: row.opted_out_at ? new Date(row.opted_out_at).toISOString() : null,
    optOutSource: row.opt_out_source || '',
    /** 광고 수신 동의를 받은 지 2년이 지났는지(정보통신망법: 2년마다 동의 사실을 다시 알려야 해요) */
    consentRecheckDue: Boolean(row.marketing_consent && row.consent_at && Date.now() - new Date(row.consent_at).getTime() > 730 * 86400000),
    memo: row.memo || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

/* ── 템플릿 ───────────────────────────────────────────────── */

/** 본문에서 쓴 치환 문구(#{...}) 중 지원하지 않는 것 */
export function unknownVariables(body) {
  const used = String(body ?? '').match(/#\{[^}]{1,20}\}/g) || [];
  return [...new Set(used.filter(v => !CRM_VARIABLES.includes(v)))];
}

export function isHttpUrl(value) {
  try { const u = new URL(String(value)); return u.protocol === 'https:' || u.protocol === 'http:'; } catch { return false; }
}

/**
 * 템플릿 입력 검사. 광고(brand)는 본문이 (광고)로 시작해야 해요. 수신거부 문구는 보낼 때 설정에서 붙입니다.
 */
export function parseTemplateInput(body = {}, current = null) {
  const kind = current?.kind || String(body.kind || '');
  if (!CRM_KINDS.includes(kind)) return { error: '메시지 종류를 골라 주세요.' };
  const name = clean(body.name ?? current?.name, 80);
  if (!name) return { error: '템플릿 이름을 입력해 주세요.' };
  const text = cleanBody(body.body ?? current?.body, CRM_BODY_MAX[kind] + 1);
  if (!text) return { error: '본문을 입력해 주세요.' };
  if (text.length > CRM_BODY_MAX[kind]) return { error: `본문은 ${CRM_BODY_MAX[kind].toLocaleString('ko-KR')}자까지 쓸 수 있어요.` };
  const bad = unknownVariables(text);
  if (bad.length) return { error: `지원하지 않는 치환 문구가 있어요: ${bad.join(', ')} (쓸 수 있는 것: ${CRM_VARIABLES.join(', ')})` };
  if (isSmsKind(kind)) {
    if (text.includes('#{')) return { error: '문자에는 이름 같은 치환 문구를 아직 쓸 수 없어요. 모두에게 같은 내용으로 적어 주세요.' };
    if (/[\u{10000}-\u{10FFFF}]/u.test(text)) return { error: '문자에는 이모지를 쓸 수 없어요.' };
    if (smsBytes(text) > LMS_MAX_BYTES) return { error: `문자는 ${LMS_MAX_BYTES.toLocaleString('ko-KR')}바이트(한글 1,000자)까지 쓸 수 있어요.` };
    if (clean(body.buttonName, 14) || clean(body.buttonUrl, 500)) return { error: '문자에는 버튼을 넣을 수 없어요. 주소는 본문에 적어 주세요.' };
  }
  if (isAdKind(kind) && !text.startsWith(CRM_AD_PREFIX)) return { error: '광고 메시지는 본문이 (광고)로 시작해야 해요.' };
  const buttonName = clean(body.buttonName ?? current?.button_name, 14) || null;
  const buttonUrl = clean(body.buttonUrl ?? current?.button_url, 500) || null;
  if ((buttonName && !buttonUrl) || (!buttonName && buttonUrl)) return { error: '버튼은 이름과 주소를 함께 넣어 주세요.' };
  if (buttonUrl && !isHttpUrl(buttonUrl)) return { error: '버튼 주소는 https://로 시작하는 웹 주소여야 해요.' };
  let providerTemplateId = null;
  let reviewStatus = 'draft';
  if (kind === 'alimtalk') {
    providerTemplateId = clean(body.providerTemplateId ?? current?.provider_template_id, 80) || null;
    reviewStatus = String(body.reviewStatus ?? current?.review_status ?? 'draft');
    if (!CRM_TEMPLATE_REVIEW.includes(reviewStatus)) return { error: '심사 상태가 올바르지 않아요.' };
    if (reviewStatus === 'approved' && !providerTemplateId) return { error: '승인된 알림톡은 카카오 템플릿 ID(발송사 화면의 템플릿 ID)를 넣어 주세요.' };
  }
  return { value: { kind, name, body: text, buttonName, buttonUrl, providerTemplateId, reviewStatus: kind !== 'alimtalk' ? 'approved' : reviewStatus } };
}

export function templateRowToJson(row) {
  return {
    templateId: String(row.id),
    kind: row.kind,
    kindLabel: CRM_KIND_LABEL[row.kind] || row.kind,
    name: row.name,
    body: row.body,
    buttonName: row.button_name || '',
    buttonUrl: row.button_url || '',
    providerTemplateId: row.provider_template_id || '',
    reviewStatus: row.review_status,
    reviewLabel: row.kind !== 'alimtalk' ? '심사 없음' : (CRM_TEMPLATE_REVIEW_LABEL[row.review_status] || row.review_status),
    sendable: row.kind !== 'alimtalk' || (row.review_status === 'approved' && Boolean(row.provider_template_id)),
    archived: Boolean(row.archived),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

/* ── 발송 시간·본문 ───────────────────────────────────────── */

/** 한국 시간 하루 중 몇 분째인지 */
export function kstMinuteOfDay(date = new Date()) {
  const d = new Date(new Date(date).getTime() + 9 * 3600 * 1000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** 광고 메시지를 이 시각에 보낼 수 있는지(한국 시간 08:00~20:50) */
export function adSendAllowedAt(date = new Date()) {
  const m = kstMinuteOfDay(date);
  return m >= CRM_AD_WINDOW.startMin && m <= CRM_AD_WINDOW.endMin;
}

/** 광고 메시지 본문 끝에 수신거부 문구를 붙입니다(이미 있으면 그대로). */
export function brandBodyWithOptOut(body, optOutLine) {
  const text = String(body ?? '').trim();
  const line = String(optOutLine ?? '').trim();
  if (!line || text.includes(line)) return text;
  return `${text}\n\n${line}`;
}

/** 수신거부 문구가 쓸 만한지: '수신거부'라는 말과 080 번호나 '채널 차단' 안내가 있어야 해요. */
export function validOptOutLine(line) {
  const s = String(line ?? '');
  return /수신\s*거부/.test(s) && (/080-?\d{3,4}-?\d{4}/.test(s) || /채널\s*차단/.test(s));
}

const has080 = text => /080-?\d{3,4}-?\d{4}/.test(String(text ?? ''));

/** 문자 길이(바이트): 영문·숫자·줄바꿈 1, 한글 등 2 */
export function smsBytes(text) {
  let n = 0;
  for (const ch of String(text ?? '')) n += ch.codePointAt(0) < 128 ? 1 : 2;
  return n;
}
export const smsTypeOf = text => (smsBytes(text) <= SMS_MAX_BYTES ? 'SMS' : 'LMS');

/** 이 발송에 쓰는 건당 단가 */
export function unitPriceFor(kind, text, settings) {
  if (isSmsKind(kind)) return (smsTypeOf(text) === 'SMS' ? settings?.sms_price : settings?.lms_price) ?? null;
  return (kind === 'brand' ? settings?.brand_price : settings?.alimtalk_price) ?? null;
}

/** #{이름} 치환 */
export function fillVariables(body, name) {
  return String(body ?? '').replace(/#\{이름\}/g, name ? String(name) : '고객');
}

/** 버튼 주소에 발송 추적 값(utm)을 붙입니다. 이미 utm_source가 있으면 그대로 둡니다. */
export function trackedUrl(url, campaignId) {
  if (!url || !isHttpUrl(url)) return url || '';
  const u = new URL(url);
  if (!u.searchParams.has('utm_source')) {
    u.searchParams.set('utm_source', 'kakao_crm');
    u.searchParams.set('utm_medium', 'message');
    u.searchParams.set('utm_campaign', String(campaignId).slice(0, 36));
  }
  return u.toString();
}

/* ── 발송(캠페인) ─────────────────────────────────────────── */

/**
 * 받을 고객을 고르는 조건. tags: 이 태그 중 하나라도 있는 고객(비면 전체).
 * 광고는 동의·미수신거부 고객만, 알림톡은 미수신거부 고객만.
 */
export function audienceWhere(kind, audience, params) {
  const where = ['c.opted_out_at IS NULL'];
  if (isAdKind(kind)) where.push('c.marketing_consent = true');
  const tags = normalizeTags(audience?.tags);
  if (tags.length) { params.push(tags); where.push(`c.tags && $${params.length}::text[]`); }
  return where.join(' AND ');
}

/**
 * 발송 만들기 입력 검사. 템플릿·설정과 함께 확인합니다.
 * @param template DB 행, settings crm_settings 행(없으면 null)
 */
export function parseCampaignInput(body = {}, { template, settings, now = new Date() } = {}) {
  if (!template || template.archived) return { error: '템플릿을 골라 주세요.' };
  const sendable = template.kind !== 'alimtalk' || (template.review_status === 'approved' && template.provider_template_id);
  if (!sendable) return { error: '이 알림톡 템플릿은 아직 카카오 심사 승인 전이라 보낼 수 없어요.' };
  const title = clean(body.title, 80) || template.name;
  const tags = normalizeTags(body.tags);
  let scheduledAt = null;
  if (body.scheduledAt) {
    const t = new Date(body.scheduledAt);
    if (Number.isNaN(t.getTime())) return { error: '예약 시각이 올바르지 않아요.' };
    if (t.getTime() < now.getTime() - 60_000) return { error: '예약 시각이 이미 지났어요.' };
    if (t.getTime() > now.getTime() + 90 * 86400000) return { error: '예약은 90일 안으로만 할 수 있어요.' };
    scheduledAt = t;
  }
  if (isSmsKind(template.kind) && !settings?.sms_sender) return { error: '문자를 보내려면 연동 설정에 센드온에 등록된 발신번호를 먼저 넣어 주세요.' };
  if (template.kind === 'sms_ad' && !has080(settings?.opt_out_line)) return { error: '광고 문자에는 080 무료 수신거부 번호가 있어야 해요. 연동 설정의 수신거부 문구에 넣어 주세요.' };
  if (isAdKind(template.kind)) {
    if (!validOptOutLine(settings?.opt_out_line)) return { error: '광고 메시지를 보내려면 연동 설정에서 무료 수신거부 문구(080 번호 또는 채널 차단 안내)를 먼저 넣어 주세요.' };
    if (scheduledAt && !adSendAllowedAt(scheduledAt)) return { error: '광고 메시지는 한국 시간 오전 8시부터 오후 8시 50분 사이에만 보낼 수 있어요.' };
  }
  const bodySnapshot = isAdKind(template.kind) ? brandBodyWithOptOut(template.body, settings?.opt_out_line) : template.body;
  if (isSmsKind(template.kind) && smsBytes(bodySnapshot) > LMS_MAX_BYTES) return { error: '수신거부 문구까지 더하면 문자 길이(2,000바이트)를 넘어요. 본문을 줄여 주세요.' };
  return {
    value: {
      title, tags, scheduledAt, kind: template.kind, bodySnapshot,
      buttonName: template.button_name || null, buttonUrl: template.button_url || null,
      providerTemplateId: template.kind === 'alimtalk' ? template.provider_template_id : null,
    },
  };
}

/** 승인할 때 확인: 발송사 연동, 채널(pfId), 광고 시간 */
export function approvalBlocker({ campaign, settings, providerConfigured, providerKinds = CRM_KINDS, now = new Date() }) {
  if (!providerConfigured) return '발송 미연동: 서버에 발송사(센드온) 키가 없어 보낼 수 없어요.';
  if (!providerKinds.includes(campaign.kind)) return '지금 연결된 발송사로는 이 종류를 보낼 수 없어요.';
  if (isSmsKind(campaign.kind)) {
    if (!settings?.sms_sender) return '연동 설정에서 문자 발신번호를 먼저 넣어 주세요.';
  } else if (!settings?.pf_id) return '연동 설정에서 이 광고주의 카카오 채널(발신 프로필 ID)을 먼저 넣어 주세요.';
  if (campaign.kind === 'sms_ad' && !has080(campaign.body_snapshot)) return '광고 문자에 080 무료 수신거부 번호가 없어요.';
  if (isAdKind(campaign.kind)) {
    if (!validOptOutLine(settings?.opt_out_line)) return '연동 설정의 무료 수신거부 문구를 먼저 넣어 주세요.';
    const at = campaign.scheduled_at ? new Date(campaign.scheduled_at) : now;
    if (!adSendAllowedAt(at < now ? now : at)) return '광고 메시지는 한국 시간 오전 8시부터 오후 8시 50분 사이에만 보낼 수 있어요. 예약 시각을 바꿔 주세요.';
  }
  return null;
}

/** 발송사 상태 코드 → 수신자 상태. 4000 성공, 2000·3000 진행 중, 그 밖은 실패. */
export function recipientStatusFromCode(code) {
  const c = String(code ?? '');
  if (c === '4000') return 'success';
  if (c === '2000' || c === '3000' || c === '') return 'accepted';
  return 'failed';
}

/** 비용 = 성공 건수 × 건당 단가. 단가가 없으면 null(단가 미설정). */
export function campaignCost(successCount, unitPrice) {
  if (unitPrice === null || unitPrice === undefined || unitPrice === '') return null;
  const p = Number(unitPrice);
  if (!Number.isFinite(p)) return null;
  return Math.round(p * (Number(successCount) || 0));
}

export function campaignRowToJson(row) {
  const unitPrice = row.unit_price === null || row.unit_price === undefined ? null : Number(row.unit_price);
  return {
    campaignId: String(row.id),
    advertiserId: String(row.advertiser_id),
    templateId: row.template_id ? String(row.template_id) : null,
    kind: row.kind,
    kindLabel: CRM_KIND_LABEL[row.kind] || row.kind,
    title: row.title,
    body: row.body_snapshot,
    buttonName: row.button_name || '',
    buttonUrl: row.button_url || '',
    tags: normalizeTags(row.audience?.tags),
    scheduledAt: row.scheduled_at ? new Date(row.scheduled_at).toISOString() : null,
    status: row.status,
    statusLabel: CRM_CAMPAIGN_STATUS_LABEL[row.status] || row.status,
    requestedByName: row.requested_by_name || '',
    approvedByName: row.approved_by_name || '',
    approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
    decisionNote: row.decision_note || '',
    recipientCount: Number(row.recipient_count) || 0,
    successCount: Number(row.success_count) || 0,
    failCount: Number(row.fail_count) || 0,
    unitPrice,
    cost: campaignCost(row.success_count, unitPrice),
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
    lastError: row.last_error || '',
    createdByName: row.created_by_name || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

export function recipientRowToJson(row) {
  return {
    recipientId: String(row.id),
    name: row.name || '',
    phone: maskPhone(row.phone || row.customer_phone || ''),
    status: row.status,
    statusLabel: CRM_RECIPIENT_STATUS_LABEL[row.status] || row.status,
    statusCode: row.status_code || '',
    statusMessage: row.status_message || '',
    sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
  };
}

export function settingsRowToJson(row) {
  return {
    pfId: row?.pf_id || '',
    channelName: row?.channel_name || '',
    optOutLine: row?.opt_out_line || '',
    optOutValid: validOptOutLine(row?.opt_out_line),
    alimtalkPrice: row?.alimtalk_price === null || row?.alimtalk_price === undefined ? null : Number(row.alimtalk_price),
    brandPrice: row?.brand_price === null || row?.brand_price === undefined ? null : Number(row.brand_price),
    smsSender: row?.sms_sender || '',
    smsPrice: row?.sms_price === null || row?.sms_price === undefined ? null : Number(row.sms_price),
    lmsPrice: row?.lms_price === null || row?.lms_price === undefined ? null : Number(row.lms_price),
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export function parseSettingsInput(body = {}) {
  const pfId = clean(body.pfId, 80);
  if (pfId && !/^[A-Za-z0-9_-]{4,80}$/.test(pfId)) return { error: '발신 프로필 ID는 영문·숫자로 된 값이에요(발송사 화면에서 복사해 주세요).' };
  const optOutLine = clean(body.optOutLine, 120);
  if (optOutLine && !validOptOutLine(optOutLine)) return { error: "수신거부 문구에는 '수신거부'와 080 번호(예: 무료수신거부 080-123-4567) 또는 '채널 차단' 안내가 있어야 해요." };
  const price = v => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(/[,원\s]/g, ''));
    return Number.isFinite(n) && n >= 0 && n <= 1000 ? Math.round(n * 100) / 100 : undefined;
  };
  const alimtalkPrice = price(body.alimtalkPrice);
  const brandPrice = price(body.brandPrice);
  const smsPrice = price(body.smsPrice);
  const lmsPrice = price(body.lmsPrice);
  const smsSender = String(body.smsSender ?? '').replace(/[\s-]/g, '');
  if (smsSender && !/^\d{8,11}$/.test(smsSender)) return { error: '문자 발신번호는 숫자 8~11자리로 넣어 주세요(센드온에 등록된 번호).' };
  if ([alimtalkPrice, brandPrice, smsPrice, lmsPrice].includes(undefined)) return { error: '건당 단가는 0~1,000원 사이 숫자로 넣어 주세요.' };
  return { value: { pfId: pfId || null, channelName: clean(body.channelName, 60) || null, optOutLine: optOutLine || null, alimtalkPrice, brandPrice, smsSender: smsSender || null, smsPrice, lmsPrice } };
}

/** 발송사에 보낼 메시지 한 건(발송사와 상관없는 공통 모양) */
export function buildOutgoingMessage(campaign, recipient, settings) {
  const button = campaign.button_name && campaign.button_url
    ? { name: campaign.button_name, url: trackedUrl(campaign.button_url, campaign.id) }
    : null;
  return {
    recipientId: String(recipient.id),
    to: recipient.phone,
    kind: campaign.kind,
    pfId: settings.pf_id,
    from: settings.sms_sender || null,
    title: campaign.title || '',
    templateId: campaign.provider_template_id || null,
    name: recipient.name || '',
    templateText: campaign.body_snapshot,
    text: fillVariables(campaign.body_snapshot, recipient.name),
    button,
  };
}
