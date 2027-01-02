-- HOWTOM 유니버스 — 멀티테넌트 SaaS 스키마
-- 이 파일은 몇 번을 실행해도 안전하도록(IF NOT EXISTS) 작성되어 있습니다.

CREATE EXTENSION IF NOT EXISTS "pgcrypto"; -- gen_random_uuid() 사용을 위해 필요합니다.

-- ────────────────────────────────────────────────────────────
-- 고객사(Tenant) — HOWTOM을 구매/사용하는 회사 단위입니다.
-- 모든 업무 테이블은 반드시 tenant_id를 가지고, 조회할 때 항상 이 값으로 걸러야 합니다.
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  plan TEXT NOT NULL DEFAULT 'basic', -- basic | pro | agency
  status TEXT NOT NULL DEFAULT 'active', -- active | suspended | canceled
  -- Entitlement(요금제별 권한)는 "if plan==='pro'"처럼 코드에 박지 않고, 이 컬럼들로 제어합니다.
  max_advertisers INTEGER NOT NULL DEFAULT 1,
  max_members INTEGER NOT NULL DEFAULT 1,
  max_media_accounts INTEGER NOT NULL DEFAULT 2,
  monthly_ai_limit INTEGER NOT NULL DEFAULT 30,
  can_use_automation BOOLEAN NOT NULL DEFAULT false,
  can_use_client_portal BOOLEAN NOT NULL DEFAULT false,
  -- 이 값이 채워지면 '마이그레이션 실행'이 광고주 목록을 다시 만들지 않습니다(광고주는 Postgres가
  -- 진짜 데이터이고, 원본 JSON 파일은 그대로 남아있어서 삭제한 광고주가 되살아나는 걸 막기 위함).
  advertisers_migrated_at TIMESTAMPTZ,
  -- 자동 동기화 실행 이력. 서버 메모리에만 두면 배포(재시작)할 때마다 초기화되어
  -- "이력 없음"으로 잘못 표시되는 문제가 있어, 여기 DB에 영구 저장합니다.
  auto_sync_last_run_at TIMESTAMPTZ,
  auto_sync_last_result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 사용자(로그인 계정). 한 사람이 여러 테넌트에 속할 수 있어(예: 프리랜서), tenant_members로 소속을 따로 관리합니다.
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 사용자 ↔ 테넌트 소속 + 역할(RBAC)
CREATE TABLE IF NOT EXISTS tenant_members (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'admin', -- owner | admin | marketer | viewer
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

-- ────────────────────────────────────────────────────────────
-- 광고주(Advertiser) — 그 테넌트가 "관리하는 대상" 업체입니다. (테넌트 자신과는 다른 개념)
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS advertisers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  monthly_budget NUMERIC NOT NULL DEFAULT 0,
  brand_color TEXT,
  industry TEXT,
  website TEXT,
  phone TEXT,
  address TEXT,
  business_reg_no TEXT, -- 사업자등록번호. 오토포스트 Pro 등 외부 제휴 API의 seat(좌석) 생성·중복 판별 기준으로 씁니다.
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_advertisers_tenant ON advertisers(tenant_id);
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS business_reg_no TEXT;
-- HOWTOM 자체 업종(위 industry, 한글 라벨)과 오토포스트 Pro가 요구하는 업종 코드(영문,
-- medical/tax/academy/vet)는 서로 다른 값입니다. 대부분은 자동 매핑되지만(server.mjs의
-- mapIndustryToAutopostCode), 제휴사가 새 업종을 추가해주면 그 코드를 여기 직접 입력해
-- 자동 매핑을 덮어쓸 수 있습니다.
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS autopost_pro_industry TEXT;
-- 광고주 이메일 초대: 'invited'면 광고주가 초대 링크에서 자기 정보를 아직 넣지 않은 상태(정보 입력 대기).
-- invite_email은 초대한 이메일(입력을 마치면 비움). lib/advertiserInvites.mjs 참고.
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS onboarding_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS invite_email TEXT;
-- 광고주별 메일 알림(확인 요청·공유 자료 메일) 켜기/끄기. lib/mailer.mjs 참고.
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS mail_notices_enabled BOOLEAN NOT NULL DEFAULT true;

-- ============================================================
-- ============================================================
-- 구독 상품 / 광고주별 구독 / 사용량 (구독 상품 서버 이전)
-- ------------------------------------------------------------
-- 예전엔 전부 브라우저 localStorage에 있어서, 실제로는 사용량 제한이 작동하는
-- 것처럼 보여도 개발자도구로 손쉽게 우회 가능했고, 팀원이나 기기가 바뀌면
-- 사용량 집계가 서로 다르게 보였습니다. 이제 광고주당 사용량은 서버가 유일한
-- 원본(source of truth)이라, 어느 팀원이 어느 기기로 봐도 같은 값입니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  monthly_price NUMERIC,
  vat_included BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'draft', -- 'draft' | 'active' | 'archived'
  entitlements JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{featureKey, enabled, limit}]
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_subscription_plans_tenant ON subscription_plans(tenant_id);

CREATE TABLE IF NOT EXISTS advertiser_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES subscription_plans(id) ON DELETE SET NULL,
  plan_name TEXT NOT NULL DEFAULT '미설정',
  status TEXT NOT NULL DEFAULT 'active', -- 'trial' | 'active' | 'past_due' | 'paused' | 'cancelled'
  entitlements JSONB NOT NULL DEFAULT '{}'::jsonb, -- FeatureEntitlements (blogEnabled, blogPostsPerMonth 등) - 상품 적용 시 통째로 교체
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  renews_at TIMESTAMPTZ,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id)
);

CREATE TABLE IF NOT EXISTS usage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  subscription_id UUID REFERENCES advertiser_subscriptions(id) ON DELETE SET NULL,
  feature TEXT NOT NULL, -- 'blog' | 'video-script' | 'document' | 'ad-creation' | 'ai-generation'
  action TEXT NOT NULL,  -- 'create' | 'complete' | 'generate' | 'publish' | 'export'
  quantity INTEGER NOT NULL DEFAULT 1,
  source_id TEXT, -- 같은 결과물에 대해 중복 집계되지 않도록(recordUsageOnce와 동일한 dedupe 기준) - 재시도 idempotency 키로도 씁니다.
  provider TEXT,
  provider_cost NUMERIC,
  ai_cost NUMERIC,
  -- 'pending'(예약, 외부 생성 호출 중) | 'confirmed'(생성 성공, 확정) | 'failed'(명확한 실패, 한도에서 제외).
  -- 월 사용량 집계 시 confirmed+pending만 카운트합니다 - pending까지 카운트해야 동시 요청이
  -- 잔여 한도를 넘겨 둘 다 승인되는 경쟁 상태를 막을 수 있습니다.
  status TEXT NOT NULL DEFAULT 'confirmed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_usage_events_advertiser_feature ON usage_events(advertiser_id, feature, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_events_tenant ON usage_events(tenant_id, created_at DESC);
ALTER TABLE usage_events ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'confirmed';
-- 같은 idempotency 키(source_id)로 같은 기능에 중복 예약이 동시에 들어가는 걸 DB 레벨에서
-- 막습니다(애플리케이션 코드의 경쟁 상태 창을 없앱니다) - source_id가 있는 행에만 적용됩니다.
CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_events_dedupe ON usage_events(advertiser_id, feature, action, source_id) WHERE source_id IS NOT NULL;

-- ============================================================
-- AI 자동화 메뉴 전체(보고서 자동생성·광고문구 자동생성·알림 자동화·작업 흐름) -
-- 예전엔 브라우저 localStorage에만 저장되어 팀 공유가 안 되고, 정해진 시각에
-- 서버가 알아서 실행하는 게 아니라 화면에 들어가서 버튼을 눌러야만 실행됐습니다.
-- 서버 스케줄러 + DB 저장으로 전환합니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type TEXT NOT NULL, -- 'report' | 'ad-copy' | 'notification' | 'workflow'
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE CASCADE, -- NULL이면 회사 전체 대상(주로 notification)
  name TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb, -- 타입별 세부 설정(주기·조건·단계 등) - 기존 프론트 타입과 최대한 호환되는 구조로 저장합니다.
  enabled BOOLEAN NOT NULL DEFAULT true,
  last_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_automation_rules_tenant_type ON automation_rules(tenant_id, type);

CREATE TABLE IF NOT EXISTS automation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rule_id UUID REFERENCES automation_rules(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL,
  rule_name TEXT,
  advertiser_id UUID,
  trigger TEXT NOT NULL DEFAULT 'scheduled', -- 'scheduled' | 'manual'
  status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'success' | 'failed'
  result JSONB,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_automation_runs_tenant ON automation_runs(tenant_id, started_at DESC);

CREATE TABLE IF NOT EXISTS automation_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rule_id UUID REFERENCES automation_rules(id) ON DELETE SET NULL,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT,
  recipient TEXT,
  channels TEXT[] NOT NULL DEFAULT '{}',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_automation_notifications_tenant ON automation_notifications(tenant_id, created_at DESC);

-- 캠페인·광고세트·소재·키워드의 "지금 현재" ON/OFF 상태입니다. 일별 성과 테이블과는 성격이
-- 달라서(성과는 매일 쌓이는 이력, 상태는 "지금" 하나만 의미 있음) 별도 테이블로 관리하고,
-- 매체 자동 동기화 때마다 최신값으로 덮어씁니다(upsert).
CREATE TABLE IF NOT EXISTS ad_entity_status (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  entity_type TEXT NOT NULL, -- 'campaign' | 'adset' | 'creative' | 'keyword'
  entity_id TEXT NOT NULL,
  entity_name TEXT,
  status TEXT NOT NULL DEFAULT 'unknown', -- 'on' | 'off' | 'unknown'(매체가 다른 상태를 반환한 경우)
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(tenant_id, advertiser_id, channel, entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_ad_entity_status_lookup ON ad_entity_status(tenant_id, advertiser_id, channel, entity_type);


-- ============================================================
-- 오토포스트 Pro 연동 (블로그 자동 생성 - ㈜시온랩스 제휴 API)
-- ------------------------------------------------------------
-- 이 API는 광고주(사업자등록번호)마다 먼저 "좌석(seat)"을 만들어야 합니다.
-- 매번 새로 만들면 API 쪽에서는 중복 판별로 기존 seat을 그대로 돌려주긴 하지만,
-- 우리 쪽에서 seat_id를 캐시해두면 불필요한 API 호출을 줄일 수 있습니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS autopost_pro_seats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  seat_id TEXT NOT NULL, -- 오토포스트 Pro 쪽 seat 식별자 (예: seat_9f83a1)
  plan TEXT, -- 'trial' | 'paid' (마지막으로 확인한 값, 매 호출 시 최신화)
  trial_remaining INTEGER,
  status TEXT, -- 'active' | 'suspended'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id)
);

-- 매체 계정 연동 정보. api_key/secret_key는 평문이 아니라 암호화된 값(*_encrypted)으로만 저장합니다.
CREATE TABLE IF NOT EXISTS media_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL, -- meta | naver | google | daangn | tiktok | kakao
  status TEXT NOT NULL DEFAULT 'connected',
  account_id TEXT,
  api_key_encrypted TEXT,
  secret_key_encrypted TEXT,
  last_synced_at TIMESTAMPTZ,
  last_row_count INTEGER,
  last_sync_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id, channel)
);
CREATE INDEX IF NOT EXISTS idx_media_accounts_tenant ON media_accounts(tenant_id);
-- 광고주 한 곳에 Meta 광고계정 여러 개(2026-12-17): 첫 계정은 account_id, 두 번째부터 여기에 둡니다.
-- 기존 광고주는 빈 배열이라 그대로 동작합니다. 동기화는 모든 계정을 읽어 합산해 저장합니다.
ALTER TABLE media_accounts ADD COLUMN IF NOT EXISTS extra_account_ids TEXT[] NOT NULL DEFAULT '{}';

-- 네이버 비즈머니 감시 (AI 추천·조치 > 처리 기록). 계정마다 마지막 확인 잔액과 '0원 상태'를 보관해
-- 0원이 된 순간·충전된 순간에만 처리 기록(automation_runs, rule_type='naver_bizmoney')을 남깁니다.
-- 네이버 순위 입찰(제안만): 키워드별 목표 순위·최대 입찰가. 지금은 제안 계산에만 쓰고 입찰가는 바꾸지 않습니다.
CREATE TABLE IF NOT EXISTS naver_bid_targets (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  keyword_id TEXT NOT NULL,
  keyword TEXT,
  adgroup_id TEXT,
  adgroup_name TEXT,
  campaign_name TEXT,
  device TEXT NOT NULL DEFAULT 'PC', -- PC | MOBILE
  target_rank INTEGER NOT NULL,
  max_bid INTEGER NOT NULL,
  max_change_pct INTEGER NOT NULL DEFAULT 30, -- 예전 설정(%). 지금은 max_change_won을 씁니다.
  max_change_won INTEGER, -- 한 번에 바꿀 금액(원)
  enabled BOOLEAN NOT NULL DEFAULT true,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (advertiser_id, keyword_id, device)
);
ALTER TABLE naver_bid_targets ADD COLUMN IF NOT EXISTS max_change_won INTEGER;
-- 예전에 %로 저장한 목표는 최대 입찰가 기준 금액으로 한 번만 바꿔 둡니다(10원 단위, 최소 10원).
UPDATE naver_bid_targets SET max_change_won = GREATEST(10, ROUND(max_bid * max_change_pct / 100.0 / 10) * 10)
 WHERE max_change_won IS NULL;

CREATE TABLE IF NOT EXISTS naver_bizmoney_status (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  balance BIGINT,
  budget_lock BOOLEAN NOT NULL DEFAULT false,
  exhausted BOOLEAN NOT NULL DEFAULT false,
  exhausted_since TIMESTAMPTZ,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  PRIMARY KEY (advertiser_id, account_id)
);

-- 구글 잔여예산(홈): 계정마다 마지막으로 읽은 계정 예산. 무제한·예산 없음은 금액을 비워 0원과 구분합니다.
CREATE TABLE IF NOT EXISTS google_budget_status (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  state TEXT, -- limited | unlimited | none, NULL = 아직 읽지 못함
  currency TEXT,
  limit_amount NUMERIC,
  used_amount NUMERIC,
  remaining_amount NUMERIC,
  checked_at TIMESTAMPTZ, -- 마지막으로 성공한 시각
  last_error TEXT,
  PRIMARY KEY (advertiser_id, account_id)
);

-- ────────────────────────────────────────────────────────────
-- 성과 데이터 (일별 / 소재별 / 키워드별)
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS daily_metrics (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  date DATE NOT NULL,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  spend NUMERIC NOT NULL DEFAULT 0,
  db_count BIGINT NOT NULL DEFAULT 0,
  purchases BIGINT NOT NULL DEFAULT 0,
  revenue NUMERIC NOT NULL DEFAULT 0,
  add_to_cart BIGINT NOT NULL DEFAULT 0,
  complete_registration BIGINT NOT NULL DEFAULT 0,
  initiate_checkout BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id, channel, date)
);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_tenant ON daily_metrics(tenant_id);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_adv_date ON daily_metrics(advertiser_id, date);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_tenant_date ON daily_metrics(tenant_id, date);


CREATE TABLE IF NOT EXISTS campaign_daily_metrics (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  campaign_name TEXT,
  campaign_type TEXT,
  date DATE NOT NULL,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  spend NUMERIC NOT NULL DEFAULT 0,
  db_count BIGINT NOT NULL DEFAULT 0,
  purchases BIGINT NOT NULL DEFAULT 0,
  revenue NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id, channel, campaign_id, date)
);
CREATE INDEX IF NOT EXISTS idx_campaign_daily_tenant ON campaign_daily_metrics(tenant_id);
CREATE INDEX IF NOT EXISTS idx_campaign_daily_adv_date ON campaign_daily_metrics(advertiser_id, date);
CREATE INDEX IF NOT EXISTS idx_campaign_daily_tenant_date ON campaign_daily_metrics(tenant_id, date);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS advertisers_migrated_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS auto_sync_last_run_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS auto_sync_last_result JSONB;
ALTER TABLE campaign_daily_metrics ADD COLUMN IF NOT EXISTS campaign_type TEXT;
ALTER TABLE campaign_daily_metrics ADD COLUMN IF NOT EXISTS add_to_cart BIGINT NOT NULL DEFAULT 0;
ALTER TABLE campaign_daily_metrics ADD COLUMN IF NOT EXISTS complete_registration BIGINT NOT NULL DEFAULT 0;
ALTER TABLE campaign_daily_metrics ADD COLUMN IF NOT EXISTS initiate_checkout BIGINT NOT NULL DEFAULT 0;
-- '구매 외 나머지'를 확실치 않은 채로 DB(리드)에 단정해서 섞어 넣던 문제 수정: 실시간 세부
-- 전환 필드(장바구니 등)를 이 계정/이 시점에 확인할 수 없어 분류가 불확실한 몫을 DB와
-- 구분되는 '미확인' 전환으로 별도 집계합니다(주로 당일 데이터, 상세 리포트가 아직 없는 경우).
ALTER TABLE campaign_daily_metrics ADD COLUMN IF NOT EXISTS unconfirmed_count BIGINT NOT NULL DEFAULT 0;
ALTER TABLE daily_metrics ADD COLUMN IF NOT EXISTS add_to_cart BIGINT NOT NULL DEFAULT 0;
ALTER TABLE daily_metrics ADD COLUMN IF NOT EXISTS complete_registration BIGINT NOT NULL DEFAULT 0;
ALTER TABLE daily_metrics ADD COLUMN IF NOT EXISTS initiate_checkout BIGINT NOT NULL DEFAULT 0;
ALTER TABLE daily_metrics ADD COLUMN IF NOT EXISTS unconfirmed_count BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS creative_daily_metrics (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  campaign_id TEXT,
  campaign_name TEXT,
  campaign_type TEXT,
  adgroup_id TEXT,
  adgroup_name TEXT,
  ad_id TEXT NOT NULL,
  ad_name TEXT,
  date DATE NOT NULL,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  spend NUMERIC NOT NULL DEFAULT 0,
  db_count BIGINT NOT NULL DEFAULT 0,
  purchases BIGINT NOT NULL DEFAULT 0,
  revenue NUMERIC NOT NULL DEFAULT 0,
  thumbnail_url TEXT,
  media_type TEXT,
  video_url TEXT,
  title TEXT,
  body TEXT,
  description TEXT,
  cta TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id, channel, ad_id, date)
);
-- 이미 만들어진 테이블에도 안전하게 컬럼을 추가합니다 (영상 실제 재생 URL, 광고그룹명, 캐러셀 카드 이미지 목록).
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS video_url TEXT;
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS adgroup_name TEXT;
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS carousel_images JSONB;
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS campaign_type TEXT;
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS add_to_cart BIGINT NOT NULL DEFAULT 0;
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS complete_registration BIGINT NOT NULL DEFAULT 0;
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS initiate_checkout BIGINT NOT NULL DEFAULT 0;
ALTER TABLE creative_daily_metrics ADD COLUMN IF NOT EXISTS unconfirmed_count BIGINT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_creative_daily_tenant ON creative_daily_metrics(tenant_id);
CREATE INDEX IF NOT EXISTS idx_creative_daily_adv_date ON creative_daily_metrics(advertiser_id, date);
CREATE INDEX IF NOT EXISTS idx_creative_daily_tenant_date ON creative_daily_metrics(tenant_id, date);

CREATE TABLE IF NOT EXISTS keyword_daily_metrics (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  campaign_id TEXT,
  campaign_name TEXT,
  campaign_type TEXT,
  adgroup_id TEXT,
  adgroup_name TEXT,
  keyword_id TEXT NOT NULL DEFAULT '',
  keyword TEXT NOT NULL,
  date DATE NOT NULL,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  spend NUMERIC NOT NULL DEFAULT 0,
  db_count BIGINT NOT NULL DEFAULT 0,
  purchases BIGINT NOT NULL DEFAULT 0,
  revenue NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id, channel, keyword_id, keyword, date)
);
ALTER TABLE keyword_daily_metrics ADD COLUMN IF NOT EXISTS adgroup_name TEXT;
ALTER TABLE keyword_daily_metrics ADD COLUMN IF NOT EXISTS campaign_type TEXT;
ALTER TABLE keyword_daily_metrics ADD COLUMN IF NOT EXISTS add_to_cart BIGINT NOT NULL DEFAULT 0;
ALTER TABLE keyword_daily_metrics ADD COLUMN IF NOT EXISTS complete_registration BIGINT NOT NULL DEFAULT 0;
ALTER TABLE keyword_daily_metrics ADD COLUMN IF NOT EXISTS initiate_checkout BIGINT NOT NULL DEFAULT 0;
ALTER TABLE keyword_daily_metrics ADD COLUMN IF NOT EXISTS unconfirmed_count BIGINT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_keyword_daily_tenant ON keyword_daily_metrics(tenant_id);
CREATE INDEX IF NOT EXISTS idx_keyword_daily_adv_date ON keyword_daily_metrics(advertiser_id, date);
CREATE INDEX IF NOT EXISTS idx_keyword_daily_tenant_date ON keyword_daily_metrics(tenant_id, date);

CREATE TABLE IF NOT EXISTS sync_validation_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  date_from DATE,
  date_to DATE,
  source_label TEXT,
  source_totals JSONB NOT NULL DEFAULT '{}'::jsonb,
  stored_totals JSONB NOT NULL DEFAULT '{}'::jsonb,
  delta JSONB NOT NULL DEFAULT '{}'::jsonb,
  ok BOOLEAN NOT NULL DEFAULT false,
  account_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sync_validation_tenant ON sync_validation_logs(tenant_id, created_at DESC);
ALTER TABLE sync_validation_logs ADD COLUMN IF NOT EXISTS account_id TEXT;

CREATE TABLE IF NOT EXISTS creative_metrics (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  ad_id TEXT NOT NULL,
  ad_name TEXT,
  campaign_name TEXT,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  spend NUMERIC NOT NULL DEFAULT 0,
  db_count BIGINT NOT NULL DEFAULT 0,
  revenue NUMERIC NOT NULL DEFAULT 0,
  thumbnail_url TEXT,
  media_type TEXT,
  title TEXT,
  body TEXT,
  description TEXT,
  cta TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id, channel, ad_id)
);
CREATE INDEX IF NOT EXISTS idx_creative_metrics_tenant ON creative_metrics(tenant_id);

CREATE TABLE IF NOT EXISTS keyword_metrics (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  keyword TEXT NOT NULL,
  campaign_name TEXT,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  spend NUMERIC NOT NULL DEFAULT 0,
  db_count BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id, channel, keyword)
);
CREATE INDEX IF NOT EXISTS idx_keyword_metrics_tenant ON keyword_metrics(tenant_id);

-- ────────────────────────────────────────────────────────────
-- 콘텐츠 / 운영 데이터 — 필드가 자주 바뀌는 영역이라 세부 내용은 JSONB로 유연하게 둡니다.
-- ────────────────────────────────────────────────────────────
-- 2026-09: 예전엔 이 3개 테이블(blog_projects/blog_assets/schedule_slots)이 서버가
-- 시작할 때마다 DROP TABLE로 통째로 지워지고 새로 만들어졌습니다. 이 schema.sql은
-- 서버 부팅마다(=배포마다) 자동 실행되는데, 그때마다 저장된 블로그 프로젝트·자산·
-- 예약 데이터가 전부 삭제되고 있었습니다 - 다른 모든 테이블처럼 안전한
-- CREATE TABLE IF NOT EXISTS로 바꿨습니다.
CREATE TABLE IF NOT EXISTS blog_projects (
  id TEXT PRIMARY KEY, -- 예: makeId('blog')로 만든 projectId를 그대로 씁니다.
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_blog_projects_tenant ON blog_projects(tenant_id);

CREATE TABLE IF NOT EXISTS blog_styles (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (tenant_id, advertiser_id)
);

CREATE TABLE IF NOT EXISTS blog_assets (
  id TEXT PRIMARY KEY, -- 예: makeId('asset')
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS schedule_slots (
  id TEXT PRIMARY KEY, -- 프론트에서 만든 슬롯 ID를 그대로 씁니다.
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 접속/연동/관리 활동 로그 (테넌트별로 격리해서 조회합니다)
CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_logs_tenant ON activity_logs(tenant_id, created_at DESC);
-- ============================================================
-- 레퍼런스 수집 (콘텐츠 → 레퍼런스 수집 메뉴)
-- 광고/일반 콘텐츠를 수집·저장·분류하고, 광고주·컬렉션과 연결하며,
-- 콘텐츠 제작 기능으로 전달하기 위한 테이블들입니다.
-- ============================================================

-- 수집 규칙(자동/수동 수집 조건을 저장해두고 재사용)
CREATE TABLE IF NOT EXISTS reference_collection_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  content_kind TEXT NOT NULL DEFAULT 'BOTH', -- 'ADVERTISEMENT' | 'ORGANIC_CONTENT' | 'BOTH'
  platforms TEXT[] NOT NULL DEFAULT '{}',    -- ['meta','youtube','tiktok','threads']
  keywords TEXT[] NOT NULL DEFAULT '{}',
  exclude_keywords TEXT[] NOT NULL DEFAULT '{}',
  language TEXT,
  country TEXT,
  date_range_days INTEGER DEFAULT 30,
  min_metrics JSONB NOT NULL DEFAULT '{}'::jsonb, -- 예: {"views":100000,"comments":100,"followers":10000}
  mode TEXT NOT NULL DEFAULT 'manual', -- 'manual' | 'auto'
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_collected_at TIMESTAMPTZ,
  last_collected_count INTEGER,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ref_rules_tenant ON reference_collection_rules(tenant_id);

-- 레퍼런스 본체
CREATE TABLE IF NOT EXISTS references_store (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE SET NULL,

  reference_type TEXT NOT NULL, -- 'ADVERTISEMENT' | 'ORGANIC_CONTENT'
  platform TEXT NOT NULL,       -- 'meta' | 'instagram' | 'facebook' | 'youtube' | 'tiktok' | 'threads' | 'manual'
  source_type TEXT NOT NULL DEFAULT 'collected', -- 'collected' | 'manual_url'

  external_id TEXT,             -- 플랫폼 원본 ID (중복 방지 기준 1)
  url TEXT,
  canonical_url TEXT,           -- 정규화된 URL (중복 방지 기준 2)

  title TEXT,
  body TEXT,
  headline TEXT,
  description TEXT,
  cta TEXT,

  author_id TEXT,
  author_name TEXT,
  author_followers BIGINT,      -- null = 미제공, 0 = 실제 0

  thumbnail_url TEXT,
  media_url TEXT,
  media_type TEXT, -- 'image' | 'video' | 'carousel' | 'text'
  content_type TEXT, -- '영상' | '숏폼' | '이미지' | '카드뉴스' | '텍스트' | '광고' | '기타'

  ad_status TEXT, -- 광고 전용: 'active' | 'inactive' 등
  ad_started_at TIMESTAMPTZ,

  published_at TIMESTAMPTZ,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- 성과 지표: null=플랫폼이 제공 안 함, 0=실제 값 0 (반드시 구분)
  views BIGINT,
  likes BIGINT,
  comments BIGINT,
  shares BIGINT,
  saves BIGINT,

  available_metrics TEXT[] NOT NULL DEFAULT '{}', -- 이 레퍼런스에서 실제로 제공된 지표 목록

  status TEXT NOT NULL DEFAULT 'unread', -- 'unread' | 'reviewing' | 'saved' | 'used_in_production' | 'archived'
  is_favorite BOOLEAN NOT NULL DEFAULT false,
  note TEXT,

  raw_text TEXT,
  transcript TEXT,
  raw_metadata JSONB,

  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_references_tenant ON references_store(tenant_id, collected_at DESC);
CREATE INDEX IF NOT EXISTS idx_references_advertiser ON references_store(advertiser_id);
CREATE INDEX IF NOT EXISTS idx_references_platform ON references_store(tenant_id, platform);
CREATE INDEX IF NOT EXISTS idx_references_type ON references_store(tenant_id, reference_type);
-- 중복 방지: 같은 테넌트 안에서 플랫폼+원본ID, 또는 canonical_url이 겹치면 안 됩니다.
CREATE UNIQUE INDEX IF NOT EXISTS uq_references_platform_external ON references_store(tenant_id, platform, external_id) WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_references_canonical_url ON references_store(tenant_id, canonical_url) WHERE canonical_url IS NOT NULL;

-- 태그
CREATE TABLE IF NOT EXISTS reference_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(tenant_id, name)
);
CREATE TABLE IF NOT EXISTS reference_tag_links (
  reference_id UUID NOT NULL REFERENCES references_store(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES reference_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (reference_id, tag_id)
);

-- 컬렉션 (폴더 대신 컬렉션 - 하나의 레퍼런스가 여러 컬렉션에 속할 수 있음)
CREATE TABLE IF NOT EXISTS reference_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ref_collections_tenant ON reference_collections(tenant_id);
CREATE TABLE IF NOT EXISTS reference_collection_items (
  collection_id UUID NOT NULL REFERENCES reference_collections(id) ON DELETE CASCADE,
  reference_id UUID NOT NULL REFERENCES references_store(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, reference_id)
);

-- 메모(레퍼런스별 여러 개 남길 수 있는 자유 메모 - note 필드와 별개로 이력 남기고 싶을 때 사용)
CREATE TABLE IF NOT EXISTS reference_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_id UUID NOT NULL REFERENCES references_store(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "이 레퍼런스로 제작" 사용 이력 (어떤 레퍼런스가 실제로 제작에 얼마나 쓰였는지 추적)
CREATE TABLE IF NOT EXISTS reference_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_id UUID NOT NULL REFERENCES references_store(id) ON DELETE CASCADE,
  used_for TEXT NOT NULL, -- 'ad_copy' | 'blog' | 'video_script' | 'image_ad' | 'document'
  reference_scope TEXT,   -- '구조만 참고' | '후킹 참고' | '톤앤매너 참고' | '주제 참고' | '전체적인 방향 참고'
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ref_usage_reference ON reference_usage(reference_id);

-- ============================================================
-- 실제 팀원 계정 + 역할 기반 권한 (권한 분리 1단계)
-- ------------------------------------------------------------
-- 예전엔 Railway 환경변수(HOWTOM_ADMIN_EMAIL/PASSWORD)로 만든 계정 하나뿐이었고,
-- 로그인하는 사람 전원이 똑같이 관리자 권한을 받았습니다. '사용자 관리/권한 묶음/
-- 기능별 이용 권한' 화면은 있었지만 브라우저 localStorage에만 저장되어 실제로는
-- 아무것도 막지 않는 시안이었습니다. 이제 실제 계정 테이블과 서버 권한 검사로 옮깁니다.
--
-- app_users.is_owner=true인 계정은 기존의 그 최초 관리자와 동등한 최상위 권한이며
-- (삭제・강등 불가), 이 테이블에 새로 추가되는 팀원 계정은 전부 is_owner=false로
-- 시작해 역할(app_roles)과 광고주 범위(app_memberships.advertiser_ids)로 제한됩니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS app_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  password_hash TEXT, -- null이면 초대만 되고 아직 초기 비밀번호를 설정 안 한 상태
  name TEXT NOT NULL,
  title TEXT,
  department TEXT,
  status TEXT NOT NULL DEFAULT 'invited', -- 'pending'(가입 신청, 관리자 승인 대기) | 'invited' | 'active' | 'disabled' | 'rejected'
  is_owner BOOLEAN NOT NULL DEFAULT false,
  -- true면 "광고주 본인" 계정입니다(내부 직원이 아님). 로그인·권한 검사는 팀원과
  -- 완전히 동일한 시스템(app_users/app_memberships)을 그대로 씁니다 - 별도로 만들지
  -- 않고, 광고주 범위를 정확히 그 광고주 1곳으로만 제한한 "특수한 팀원"으로 취급합니다.
  -- 프론트엔드는 이 값을 보고 메뉴를 단순화해서 보여줍니다.
  is_advertiser_account BOOLEAN NOT NULL DEFAULT false,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(tenant_id, email)
);
CREATE INDEX IF NOT EXISTS idx_app_users_tenant ON app_users(tenant_id);
-- 비밀번호 찾기(이메일 미연동) - 사용자가 "비밀번호를 잊었다"고 신청하면 관리자에게
-- 보이는 목록에 쌓이고, 관리자가 직접 새 비밀번호를 정해서 알려주는 방식입니다.
CREATE TABLE IF NOT EXISTS password_reset_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID REFERENCES app_users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested', -- 'requested' | 'resolved'
  note TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_password_reset_requests_tenant ON password_reset_requests(tenant_id, status);

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_advertiser_account BOOLEAN NOT NULL DEFAULT false;
-- 팀원 초대 링크(토큰 원문은 저장하지 않고 SHA-256 해시만)와 로그인 강제 종료 시각.
-- session_revoked_at 이전에 발급된 로그인 토큰은 사용 중지 후 다시 켜도 쓸 수 없습니다.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS invite_token_hash TEXT;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS invited_by TEXT;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS session_revoked_at TIMESTAMPTZ;
-- 하우투카 상담 업체 계정(하우투카 > 상담 업체). 값이 있으면 이 업체(rentcar_partners.id)에 배정된 상담만 봅니다.
-- 회사 직원으로 오인되지 않게 is_advertiser_account=true, advertiser_ids='{}'(빈 범위)로 같이 저장합니다.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS rentcar_partner_id BIGINT;
-- 업체 계정 구분. NULL은 업체 관리자, 'sales'는 영업사원(업체 관리자가 나눠준 상담만 봅니다).
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS rentcar_partner_role TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_invite_token ON app_users(invite_token_hash) WHERE invite_token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS app_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'internal', -- 'internal' | 'advertiser'
  permission_keys TEXT[] NOT NULL DEFAULT '{}',
  is_system BOOLEAN NOT NULL DEFAULT false, -- 기본 제공 역할(예: 관리자)은 일부 화면에서 수정 제한
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_app_roles_tenant ON app_roles(tenant_id);

-- 사용자 1명당 멤버십 1개(여러 역할을 가질 수 있고, 광고주 범위는 전체 공통 적용).
-- advertiser_ids가 NULL이면 "전체 광고주", 배열이 있으면 그 안의 광고주만 접근 가능합니다.
CREATE TABLE IF NOT EXISTS app_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role_ids UUID[] NOT NULL DEFAULT '{}',
  advertiser_ids UUID[], -- NULL = 전체 광고주
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id)
);

-- ============================================================
-- 광고주 포털 계정 (광고주 본인 로그인 - 내부 직원 계정과 완전히 별개)
-- ------------------------------------------------------------
-- 위 app_users/app_memberships는 "내부 직원끼리" 광고주 범위를 나누는 것이고,
-- 이건 "광고주 본인"이 로그인해서 자기 데이터만 보는 완전히 다른 시스템입니다.
-- 광고주 계정 1개는 광고주 1곳에만 연결됩니다(직원과 달리 여러 광고주를 관리하지 않음).
-- ============================================================
CREATE TABLE IF NOT EXISTS advertiser_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  password_hash TEXT, -- null이면 초대만 되고 아직 초기 비밀번호를 설정 안 한 상태
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'invited', -- 'invited' | 'active' | 'disabled'
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(tenant_id, email)
);
CREATE INDEX IF NOT EXISTS idx_advertiser_accounts_advertiser ON advertiser_accounts(advertiser_id);
-- 참고: advertiser_accounts 테이블은 광고주 포털을 팀원 시스템(app_users)에 통합하면서
-- 더 이상 사용하지 않습니다. 과거 데이터 보존을 위해 테이블 자체는 지우지 않았습니다.

-- ============================================================
-- 광고주 회사 담당자(연락처) - 예전엔 브라우저 localStorage에만 저장되어 기기를
-- 바꾸거나 다른 사람이 보면 안 보이는 문제가 있었습니다. 팀 전체가 공유하도록
-- 서버에 저장합니다. (아직 로그인 계정이 아닌 순수 연락처 정보입니다 - 광고주
-- 본인이 로그인하는 계정은 app_users/is_advertiser_account를 씁니다.)
-- ============================================================
CREATE TABLE IF NOT EXISTS advertiser_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  title TEXT,
  email TEXT,
  phone TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_advertiser_contacts_advertiser ON advertiser_contacts(advertiser_id);

-- 광고주별 HOWTOM 내부 담당자(팀원) 지정. 팀 전체가 같은 지정을 봅니다.
CREATE TABLE IF NOT EXISTS advertiser_managers (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  assigned_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (advertiser_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_advertiser_managers_user ON advertiser_managers(user_id);

-- ============================================================
-- 날씨 시즌 광고 캘린더 - 시즌 일정 + 날씨별 소재 추천 룰
-- ------------------------------------------------------------
-- 시즌 일정은 예전에 화면에서 새로고침하면 사라지는 임시 상태(React state)로만
-- 있었습니다. 서버에 저장해서 팀 전체가 공유하고 유지되도록 합니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS season_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'season', -- 'weather' | 'holiday' | 'season' | 'brand'
  region TEXT,
  severity TEXT, -- 'info' | 'warning' | 'critical'
  recommendation TEXT,
  label TEXT, tone TEXT, subtitle TEXT, status TEXT DEFAULT '예정', -- 화면 카드 표시용
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_season_events_tenant ON season_events(tenant_id);

-- 날씨 조건(비/눈/더위/추위/맑음/흐림)에 따라 어떤 소재를 추천할지 관리자가 등록하는
-- 규칙입니다. 업종별로 다르게 등록할 수 있습니다(예: 렌트카=더운 날 에어컨 강조,
-- 이사업체=비 오는 날 실내 이사 서비스 강조).
CREATE TABLE IF NOT EXISTS weather_creative_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  condition TEXT NOT NULL, -- 'rain' | 'snow' | 'hot' | 'cold' | 'clear' | 'clouds'
  temp_min NUMERIC, temp_max NUMERIC, -- hot/cold 조건일 때만 의미 있음(섭씨)
  industry TEXT, -- NULL이면 모든 업종에 적용
  recommended_message TEXT NOT NULL,
  recommended_tags TEXT[] DEFAULT '{}',
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_weather_rules_tenant ON weather_creative_rules(tenant_id);

-- ------------------------------------------------------------
-- 예전엔 브라우저 localStorage에만 저장되어 팀원끼리 공유가 안 되고 기기를 바꾸면
-- 사라졌습니다. 경쟁사 등록·관찰 소재를 references_store와 동일한 Postgres에 저장해
-- 팀 전체가 공유하고, Meta 광고 라이브러리 등 실제 자동 수집 결과도 그대로 연결합니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS competitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE SET NULL, -- null = 광고주 공통(전사) 추적
  name TEXT NOT NULL,
  industry TEXT,
  website_url TEXT,
  channels JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{platform, profileUrl}]
  priority TEXT NOT NULL DEFAULT 'normal', -- 'high' | 'normal' | 'low'
  status TEXT NOT NULL DEFAULT 'active',   -- 'active' | 'paused'
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_competitors_tenant ON competitors(tenant_id);
CREATE INDEX IF NOT EXISTS idx_competitors_advertiser ON competitors(advertiser_id);

-- references_store를 "이 관찰 소재는 어느 경쟁사 것인지"와 연결합니다. 일반 레퍼런스 수집
-- (콘텐츠 > 레퍼런스)은 특정 경쟁사 추적과 무관할 수 있어 competitor_id는 nullable입니다.
ALTER TABLE references_store ADD COLUMN IF NOT EXISTS competitor_id UUID REFERENCES competitors(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_references_competitor ON references_store(competitor_id);
-- 후킹 유형(예: 후기형, 가격형)은 자유 태그(reference_tags)와 달리 트렌드 엔진이 직접
-- 집계하는 고정 분석 축이라 별도 배열 컬럼으로 둡니다.
ALTER TABLE references_store ADD COLUMN IF NOT EXISTS hook_types TEXT[] NOT NULL DEFAULT '{}';
-- 같은 경쟁사 소재를 여러 번 관찰할 때 "언제 처음 봤는지/최근까지도 노출 중인지"를 추적합니다.
ALTER TABLE references_store ADD COLUMN IF NOT EXISTS first_seen_at TIMESTAMPTZ;
ALTER TABLE references_store ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

-- 콘텐츠·인사이트 > 경쟁사 광고 보드 (2026-12-31). lib/competitorBoard.mjs의 COMPETITOR_BOARD_SCHEMA_SQL과 같습니다.
-- 공식 광고 라이브러리 바로 열기용 검색어·메타 페이지 ID·구글 광고주 ID, 광고가 끝난 날, 캡처 이미지, AI 정리, 주간 알림 실행 기록.
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS search_keyword TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS meta_page_id TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS google_advertiser_id TEXT;
ALTER TABLE references_store ADD COLUMN IF NOT EXISTS ad_stopped_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS competitor_ad_shots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  reference_id UUID NOT NULL REFERENCES references_store(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_competitor_ad_shots_ref ON competitor_ad_shots(reference_id);
CREATE TABLE IF NOT EXISTS competitor_board_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  summary JSONB NOT NULL,
  ad_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_competitor_board_summaries_adv ON competitor_board_summaries(advertiser_id, created_at DESC);
CREATE TABLE IF NOT EXISTS competitor_board_runs (
  run_key TEXT PRIMARY KEY,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ────────────────────────────────────────────────────────────
-- 메타 잠재고객 → 광고주 구글 시트 누적 (광고 운영 > DB 데이터 > 메타 잠재고객)
-- 양식마다 시트 하나. 보낸 리드는 리드 ID만 기억해서 다시 보내지 않습니다(리드 내용은 저장하지 않음).
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS meta_lead_sheet_syncs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  form_id TEXT NOT NULL,
  form_name TEXT NOT NULL DEFAULT '',
  spreadsheet_id TEXT NOT NULL,
  spreadsheet_title TEXT NOT NULL DEFAULT '',
  sheet_name TEXT NOT NULL,
  columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  start_date DATE NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  last_run_at TIMESTAMPTZ,
  last_sent INTEGER NOT NULL DEFAULT 0,
  total_sent INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, form_id)
);
CREATE INDEX IF NOT EXISTS meta_lead_sheet_syncs_sheet_idx ON meta_lead_sheet_syncs (spreadsheet_id);

CREATE TABLE IF NOT EXISTS meta_lead_sheet_sent (
  sync_id BIGINT NOT NULL REFERENCES meta_lead_sheet_syncs(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sync_id, lead_id)
);

-- ============================================================
-- 광고주 구독 신청 (결제 미연동)
-- 광고주 계정이 '구독·플랜' 화면에서 판매중 상품을 고르면 여기에 신청이 쌓이고,
-- 직원이 광고주 > 계약·구독에서 승인하면 그 상품이 advertiser_subscriptions에 적용됩니다.
-- 광고주당 대기 중인 신청은 하나만 둡니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS subscription_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES subscription_plans(id) ON DELETE SET NULL,
  plan_name TEXT NOT NULL,
  monthly_price NUMERIC,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'approved' | 'rejected' | 'cancelled'
  note TEXT,
  requested_by TEXT,
  requested_by_name TEXT,
  decided_by TEXT,
  decided_by_name TEXT,
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_subscription_requests_tenant ON subscription_requests(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_requests_advertiser ON subscription_requests(advertiser_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_requests_pending ON subscription_requests(advertiser_id) WHERE status = 'pending';

-- ============================================================
-- 광고주 데일리 보고 구글 시트 연결 (보고서 센터 > 시트 데일리 보고)
-- 광고주마다 이미 쓰는 보고 시트 하나. 월별 탭(예: '2026년 12월'), A열 항목 이름, 날짜마다 한 열.
-- row_map: 항목 이름(띄어쓰기 뺀 소문자) → 유니버스 값 key(meta.spend 등, manual, skip)
-- ============================================================
CREATE TABLE IF NOT EXISTS report_sheet_links (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  spreadsheet_id TEXT NOT NULL,
  spreadsheet_title TEXT NOT NULL DEFAULT '',
  tab_pattern TEXT NOT NULL DEFAULT '{YYYY}년 {M}월',
  row_map JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_pushed_at TIMESTAMPTZ,
  last_pushed_by TEXT,
  last_push_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id)
);
CREATE INDEX IF NOT EXISTS report_sheet_links_sheet_idx ON report_sheet_links (spreadsheet_id);

-- 마케터가 고친 값. 유니버스 자동값과 따로 두어 다음 수집이 덮어쓰지 않습니다(보이는 값 = 수정값 우선).
CREATE TABLE IF NOT EXISTS report_daily_edits (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  row_key TEXT NOT NULL,
  row_label TEXT NOT NULL DEFAULT '',
  value NUMERIC NOT NULL,
  edited_by TEXT,
  edited_by_name TEXT,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (advertiser_id, date, row_key)
);
CREATE INDEX IF NOT EXISTS report_daily_edits_tenant_idx ON report_daily_edits (tenant_id, advertiser_id, date);
-- 이미 쓰는 시트에 맞춰 넣기: mode='match'면 시트 제목 줄 열마다 넣을 항목(match_mapping)과 값 모양(match_formats)을 씁니다.
ALTER TABLE meta_lead_sheet_syncs ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'columns';
ALTER TABLE meta_lead_sheet_syncs ADD COLUMN IF NOT EXISTS match_header JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE meta_lead_sheet_syncs ADD COLUMN IF NOT EXISTS match_mapping JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE meta_lead_sheet_syncs ADD COLUMN IF NOT EXISTS match_formats JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ────────────────────────────────────────────────────────────
-- 부정클릭차단 (2026-12-16). 광고주 랜딩 페이지에 넣은 추적 스크립트가 광고로 들어온 방문(URL에
-- 광고 파라미터가 있는 경우)만 1건씩 기록하고, 5분마다 묶어서 의심 IP를 판정해 네이버 검색광고·
-- 구글 광고의 IP 노출 제외에 등록합니다. Meta는 IP 차단을 지원하지 않아 대상이 아닙니다.
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS click_guard_sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  site_key TEXT NOT NULL UNIQUE,          -- 추적 스크립트에 넣는 공개 키(광고주 구분용)
  enabled BOOLEAN NOT NULL DEFAULT true,  -- 클릭 수집
  auto_block BOOLEAN NOT NULL DEFAULT true, -- 의심 IP 자동 차단 등록
  block_naver BOOLEAN NOT NULL DEFAULT true,
  block_google BOOLEAN NOT NULL DEFAULT true,
  threshold_clicks INTEGER NOT NULL DEFAULT 3, -- 기간 안에 이 횟수 이상 광고 클릭하면 의심
  window_hours INTEGER NOT NULL DEFAULT 24,
  block_days INTEGER NOT NULL DEFAULT 30,      -- 차단 유지 기간(지나면 자동 해제)
  retention_days INTEGER NOT NULL DEFAULT 60,  -- 클릭 기록 보관 기간
  whitelist_ips TEXT[] NOT NULL DEFAULT '{}',  -- 사무실 등 차단하지 않을 IP
  last_run_at TIMESTAMPTZ,
  last_run_result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(advertiser_id)
);
CREATE TABLE IF NOT EXISTS click_guard_clicks (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  ip TEXT NOT NULL,
  device_id TEXT,
  media TEXT NOT NULL,        -- naver | google | other
  keyword TEXT,
  is_mobile BOOLEAN NOT NULL DEFAULT false,
  user_agent TEXT,
  page_url TEXT,
  clicked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_click_guard_clicks_adv_time ON click_guard_clicks(advertiser_id, clicked_at DESC);
CREATE INDEX IF NOT EXISTS idx_click_guard_clicks_adv_ip ON click_guard_clicks(advertiser_id, ip, clicked_at DESC);
CREATE TABLE IF NOT EXISTS click_guard_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  ip TEXT NOT NULL,
  reason TEXT,
  click_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'auto', -- auto | manual
  status TEXT NOT NULL DEFAULT 'active', -- active(차단 중) | failed(등록 실패, 다음 확인 때 재시도) | released(해제)
  naver_status TEXT,     -- blocked | failed | skipped | released
  naver_filter_id TEXT,
  google_status TEXT,    -- blocked | partial | failed | skipped | released
  google_criteria JSONB NOT NULL DEFAULT '[]'::jsonb, -- 등록한 캠페인 제외 기준 resourceName 목록
  last_error TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at TIMESTAMPTZ,
  UNIQUE(advertiser_id, ip)
);
CREATE INDEX IF NOT EXISTS idx_click_guard_blocks_adv ON click_guard_blocks(advertiser_id, status, created_at DESC);

-- 구독 상품 '부정클릭차단'(월 10,000원, 판매중)을 테넌트마다 한 번 만들어 둡니다. 'clickguard' 기능이 든 상품이
-- 이미 있으면(이름·가격을 바꿨거나 보관한 경우 포함) 그대로 둡니다. 지우지 말고 '보관'하면 다시 생기지 않습니다.
INSERT INTO subscription_plans (tenant_id, name, description, monthly_price, vat_included, status, entitlements)
SELECT t.id, '부정클릭차단',
  '네이버 검색광고·구글 광고의 부정클릭을 감시해 의심 IP를 자동으로 노출 제외에 등록합니다. 다른 구독과 함께 쓰는 추가 상품입니다.',
  10000, true, 'active', '[{"featureKey":"clickguard","enabled":true}]'::jsonb
FROM tenants t
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans p WHERE p.tenant_id = t.id AND p.entitlements @> '[{"featureKey":"clickguard"}]'::jsonb);

-- 광고주 GA4 속성(자사몰 매출을 GA4 구매 매출로 가져옵니다, 광고주당 하나)
CREATE TABLE IF NOT EXISTS advertiser_ga4_links (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL UNIQUE REFERENCES advertisers(id) ON DELETE CASCADE,
  property_id TEXT NOT NULL,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- GA4 일별 구매 매출(취소·환불 미반영)
CREATE TABLE IF NOT EXISTS ga4_daily_revenue (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  property_id TEXT NOT NULL,
  revenue NUMERIC NOT NULL DEFAULT 0,
  purchases NUMERIC NOT NULL DEFAULT 0,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (advertiser_id, date)
);
CREATE INDEX IF NOT EXISTS ga4_daily_revenue_tenant_idx ON ga4_daily_revenue(tenant_id, date);

-- GA4 연결을 어디에 쓰는지: 시트 데일리 보고·KPI 자사몰 매출(daily_revenue), 소재 분석 소재별 자사몰 매출(creative_revenue).
-- 둘 다 꺼지면 연결을 지웁니다. 예전 연결은 둘 다 켜진 것으로 봅니다.
ALTER TABLE advertiser_ga4_links ADD COLUMN IF NOT EXISTS daily_revenue BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE advertiser_ga4_links ADD COLUMN IF NOT EXISTS creative_revenue BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE advertiser_ga4_links ADD COLUMN IF NOT EXISTS creative_synced_at TIMESTAMPTZ;
ALTER TABLE advertiser_ga4_links ADD COLUMN IF NOT EXISTS creative_error TEXT;

-- GA4 소재별 자사몰 매출: 날짜 × 출처/매체 × 캠페인 × utm_content(매체 소재 ID). 링크로 들어온 방문의 구매만, 취소·환불 미반영.
CREATE TABLE IF NOT EXISTS ga4_creative_daily (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  property_id TEXT NOT NULL,
  date DATE NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  medium TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  sessions NUMERIC NOT NULL DEFAULT 0,
  purchases NUMERIC NOT NULL DEFAULT 0,
  revenue NUMERIC NOT NULL DEFAULT 0,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (advertiser_id, property_id, date, source, medium, campaign, content)
);
CREATE INDEX IF NOT EXISTS ga4_creative_daily_lookup_idx ON ga4_creative_daily(tenant_id, advertiser_id, date);

-- 카카오모먼트: 하우투엠 카카오계정으로 한 번 받은 비즈니스 토큰(회사 공용, 암호화 저장).
-- 갱신 토큰이 없고 오래 안 쓰면 카카오가 만료시킵니다. 광고주별 광고계정 ID는 media_accounts(channel='kakao')에 둡니다.
CREATE TABLE IF NOT EXISTS kakao_moment_auth (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  access_token_encrypted TEXT NOT NULL,
  token_user_id TEXT,
  scope TEXT,
  ad_account_ids JSONB,
  connected_by TEXT,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  last_error TEXT
);

-- 카카오모먼트 메시지광고 성과 (2026-12-22). 캠페인과 따로 있는 "메시지" 메뉴의 광고입니다.
-- 메시지 하나당 한 줄, 발송일(send_date) 기준으로 누적 성과(발송·열람·클릭·비용)를 덮어씁니다.
CREATE TABLE IF NOT EXISTS kakao_message_ads (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  ad_account_id TEXT NOT NULL,
  message_ad_id TEXT NOT NULL,
  channel_profile_id TEXT,
  channel_name TEXT,
  name TEXT,
  status TEXT,
  message_type TEXT,
  send_at TEXT,
  send_date DATE,
  cost NUMERIC NOT NULL DEFAULT 0,
  msg_send BIGINT NOT NULL DEFAULT 0,
  msg_send_fail BIGINT NOT NULL DEFAULT 0,
  msg_open BIGINT NOT NULL DEFAULT 0,
  msg_click BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (advertiser_id, message_ad_id)
);
CREATE INDEX IF NOT EXISTS kakao_message_ads_tenant_date_idx ON kakao_message_ads(tenant_id, send_date);
-- 메시지광고 전환(메시지 보고서 PIXEL_SDK_CONVERSION, 7일 기준, 메시지별 누적). 보고서를 못 읽은 날은 이전 값을 그대로 둡니다.
ALTER TABLE kakao_message_ads ADD COLUMN IF NOT EXISTS purchases BIGINT NOT NULL DEFAULT 0;
ALTER TABLE kakao_message_ads ADD COLUMN IF NOT EXISTS revenue NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE kakao_message_ads ADD COLUMN IF NOT EXISTS db_count BIGINT NOT NULL DEFAULT 0;
ALTER TABLE kakao_message_ads ADD COLUMN IF NOT EXISTS conversions_checked_at TIMESTAMPTZ;

-- KPI(매출성장 ROAS) 매출 기준: media = 매체 전환 매출(기본), store = 자사몰 매출 ÷ 전체 광고비
-- 자사몰만 운영하는 광고주(예: 땡큐파머스)는 store로 둡니다. 자사몰 매출은 시트 데일리 보고 입력값·GA4·보고 시트에서 읽습니다.
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS kpi_revenue_basis TEXT NOT NULL DEFAULT 'media';

-- ────────────────────────────────────────────────────────────
-- 소규모 백링크 자동화 (2026-12-18, lib/backlinks.mjs). 우리 소유 채널(워드프레스 자동 발행·수동 채널)에
-- 광고주 링크가 든 AI 글을 며칠 간격으로 나눠 올리고, 링크가 살아 있는지 확인합니다. 회사 직원 전용.
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS backlink_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- wordpress(자동 발행) | manual(직접 올리고 주소 입력)
  platform TEXT,                      -- manual: naver_blog | tistory | blogger | other
  site_url TEXT,
  wp_username TEXT,
  wp_app_password_encrypted TEXT,     -- 워드프레스 '응용 프로그램 비밀번호'(암호화 저장)
  wp_category_id INTEGER,
  enabled BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  last_test_at TIMESTAMPTZ,
  last_test_ok BOOLEAN,
  last_test_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_backlink_channels_tenant ON backlink_channels(tenant_id);
CREATE TABLE IF NOT EXISTS backlink_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  target_url TEXT NOT NULL,
  brand_name TEXT,
  keywords TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  posts_per_channel INTEGER NOT NULL DEFAULT 1,
  interval_days INTEGER NOT NULL DEFAULT 3,
  require_review BOOLEAN NOT NULL DEFAULT true,
  disclosure BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'active', -- active | paused | canceled
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_backlink_jobs_adv ON backlink_jobs(tenant_id, advertiser_id, created_at DESC);
CREATE TABLE IF NOT EXISTS backlink_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES backlink_jobs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_backlink_images_job ON backlink_images(job_id, position);
CREATE TABLE IF NOT EXISTS backlink_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES backlink_jobs(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES backlink_channels(id) ON DELETE SET NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  keyword TEXT,
  anchor TEXT,
  angle TEXT,
  title TEXT,
  excerpt TEXT,
  html TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued', -- queued | generating | review | scheduled | publishing | published | failed | canceled
  scheduled_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  published_url TEXT,
  remote_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  link_status TEXT,                     -- ok | missing | error
  link_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_backlink_posts_job ON backlink_posts(job_id, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_backlink_posts_status ON backlink_posts(status, scheduled_at);
-- 백링크 자동화 끝

-- 보고서 관리 > 지표·매체 관리: 회사 공통 지표 표시명·직접 만든 지표·직접 추가한 매체 목록.
-- 예전에는 브라우저(localStorage)에만 저장돼 직원마다 달랐습니다.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS report_metric_catalog JSONB;

-- 광고주 AI 키 연결: 광고주 자기 ChatGPT(OpenAI)·Claude(Anthropic) API 키.
-- 키 원문은 SECRET_ENCRYPTION_KEY로 암호화(AES-256-GCM)해서만 저장하고, 화면에는 key_hint(앞부분+끝 4자리)만 보입니다.
CREATE TABLE IF NOT EXISTS advertiser_ai_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,              -- openai | anthropic
  key_encrypted TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  model TEXT,                          -- 비우면 기본 모델
  last_checked_at TIMESTAMPTZ,
  last_error TEXT,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id)
);
CREATE INDEX IF NOT EXISTS idx_advertiser_ai_keys_tenant ON advertiser_ai_keys(tenant_id);

-- AI 호출 기록: 광고주 키든 회사 키든 AI를 부를 때마다 한 줄(광고주·기능·공급사·토큰 수). 설정 > AI 사용량에서 봅니다.
CREATE TABLE IF NOT EXISTS ai_call_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE SET NULL,
  feature TEXT NOT NULL,
  provider TEXT,
  key_source TEXT NOT NULL,            -- advertiser | company
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  ok BOOLEAN NOT NULL,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_call_logs_tenant ON ai_call_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_call_logs_advertiser ON ai_call_logs(advertiser_id, created_at DESC);

-- ============================================================
-- 광고주 > 광고계정 장부 (네이버웍스 게시판 "광고관리"를 옮김)
-- 유니버스 광고주(advertisers)와 따로 관리합니다. 한 줄 = 광고계정 하나.
-- 필요할 때만 advertiser_id로 유니버스 광고주와 연결합니다. (lib/adLedger.mjs)
-- ============================================================
CREATE TABLE IF NOT EXISTS ad_ledger_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'unknown',
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ad_ledger_partners_name ON ad_ledger_partners (tenant_id, lower(name));
CREATE TABLE IF NOT EXISTS ad_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  media TEXT NOT NULL,
  advertiser_name TEXT NOT NULL,
  login_id TEXT,
  account_no TEXT,
  tax_invoice BOOLEAN NOT NULL DEFAULT false,
  partner_id UUID REFERENCES ad_ledger_partners(id) ON DELETE SET NULL,
  commission_mode TEXT NOT NULL DEFAULT 'none',
  commission_recipient TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  memo TEXT,
  registered_by TEXT,
  registered_on DATE,
  advertiser_id UUID REFERENCES advertisers(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  source_text TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 세금계산서 칸: yes(받음) · no(안 받음) · delegated(게시판의 "위임"). tax_invoice는 yes일 때 true로 함께 맞춥니다.
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS tax_mode TEXT NOT NULL DEFAULT 'no';
UPDATE ad_ledger_entries SET tax_mode = 'yes' WHERE tax_invoice AND tax_mode = 'no';
CREATE INDEX IF NOT EXISTS idx_ad_ledger_entries_tenant ON ad_ledger_entries (tenant_id, registered_on DESC);
-- 12-21: 같은 매체·계정 아이디라도 줄을 합치거나 건너뛰지 않아요(화면에 "중복 의심"으로 표시하고 사람이 지움).
DROP INDEX IF EXISTS uq_ad_ledger_media_account;
CREATE INDEX IF NOT EXISTS idx_ad_ledger_media_account ON ad_ledger_entries (tenant_id, lower(media), account_no);
-- 게시판 글 번호와 한 글 안의 순서(한 글에 계정·매체가 여럿이면 여러 줄). 같은 백업을 다시 올리면 빠진 줄만 채워요.
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS source_post_id TEXT;
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS source_part INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_ad_ledger_source_post ON ad_ledger_entries (tenant_id, source_post_id, source_part) WHERE source_post_id IS NOT NULL;
-- 12-21: 사업자등록번호(123-45-67890)와 수수료율(%)
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS business_no TEXT;
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(6,2);
-- 장부 요청: 네이버웍스 정산 게시판 4개(신규·이관 신청, 내용 변경, 수수료지급, 광고비 입출금)를 옮긴 것.
-- 처리 완료하면 신규·변경·수수료 요청은 장부에 반영합니다(payload에 종류별 칸).
CREATE TABLE IF NOT EXISTS ad_ledger_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  entry_id UUID REFERENCES ad_ledger_entries(id) ON DELETE SET NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  title TEXT NOT NULL DEFAULT '',
  memo TEXT,
  amount BIGINT,
  requested_by TEXT,
  requested_on DATE,
  handled_by TEXT,
  handled_at TIMESTAMPTZ,
  reject_reason TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  source_post_id TEXT,
  original_text TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ad_ledger_requests_tenant ON ad_ledger_requests (tenant_id, status, requested_on DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ad_ledger_requests_post ON ad_ledger_requests (tenant_id, source_post_id) WHERE source_post_id IS NOT NULL;
-- 12-21 정산: 영업 경로별 매체 수수료율 { 매체: { rate, feeRate } }과 지급 방식(business/personal), 계정별 예외 율
ALTER TABLE ad_ledger_partners ADD COLUMN IF NOT EXISTS rates JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE ad_ledger_partners ADD COLUMN IF NOT EXISTS pay_mode TEXT;
-- 거래 종료: 날짜가 있으면 목록·수수료율 카드에서 기본으로 숨겨요(기록·정산 계산은 그대로).
ALTER TABLE ad_ledger_partners ADD COLUMN IF NOT EXISTS ended_on DATE;
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS partner_rate NUMERIC(6,2);
-- 추가 수당(함께 관리): 재대행사 계정을 함께 관리하는 내부 영업자와 율(매달 그 계정 매출 × 율, 영업수당 기준과 상관없이)
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS bonus_recipient TEXT;
ALTER TABLE ad_ledger_entries ADD COLUMN IF NOT EXISTS bonus_rate NUMERIC(6,2);
-- 월 정산: 프로텔컴 파일(정산·수수료정산·세금계산서 위임)과 직접 입력한 줄. 마감하면 계산 결과를 result에 남깁니다.
CREATE TABLE IF NOT EXISTS settlement_months (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  house_rates JSONB NOT NULL DEFAULT '{}'::jsonb,
  rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  files JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  closed_by TEXT,
  closed_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_settlement_months ON settlement_months (tenant_id, month);
CREATE TABLE IF NOT EXISTS settlement_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  month_id UUID NOT NULL REFERENCES settlement_months(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'protelcom',
  media TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL DEFAULT '',
  advertiser_name TEXT NOT NULL DEFAULT '',
  account_no TEXT NOT NULL DEFAULT '',
  amount BIGINT NOT NULL DEFAULT 0,
  vat BIGINT NOT NULL DEFAULT 0,
  house_rate NUMERIC(6,2),
  entry_id UUID REFERENCES ad_ledger_entries(id) ON DELETE SET NULL,
  memo TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_settlement_items_month ON settlement_items (month_id);
-- 2026-12-21 애드이피션시 정산: 파일에 적힌 하우투엠 수수료 금액(구글은 KIP 인정금액 기준이라 광고비 × 율과 다름)
ALTER TABLE settlement_items ADD COLUMN IF NOT EXISTS house_fee NUMERIC(16,2);
CREATE TABLE IF NOT EXISTS settlement_tax_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  month_id UUID NOT NULL REFERENCES settlement_months(id) ON DELETE CASCADE,
  media TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL DEFAULT '',
  account_no TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT '',
  supply BIGINT NOT NULL DEFAULT 0,
  vat BIGINT NOT NULL DEFAULT 0,
  total BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  memo TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_settlement_tax_items_month ON settlement_tax_items (month_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_ad_ledger ON activity_logs (tenant_id, id DESC) WHERE action LIKE 'ad_ledger_%';
-- 12-21 업무 > 보고 체크: 날짜 × 광고주 일일 보고 체크표(시트 데일리 보고를 보내면 자동 체크). lib/reportChecks.mjs와 같은 내용입니다.
ALTER TABLE advertisers ADD COLUMN IF NOT EXISTS daily_report_check BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS report_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  checked_by TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, report_date)
);
CREATE INDEX IF NOT EXISTS idx_report_checks_tenant_date ON report_checks (tenant_id, report_date);
CREATE TABLE IF NOT EXISTS report_check_days (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  memo TEXT NOT NULL DEFAULT '',
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, report_date)
);
-- 12-22 카카오 로그인: 이미 있는 계정에 연결해 둔 카카오계정. lib/kakaoLogin.mjs와 같은 내용입니다.
CREATE TABLE IF NOT EXISTS app_user_kakao_logins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  user_id UUID REFERENCES app_users(id) ON DELETE CASCADE,
  kakao_user_id TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  UNIQUE (tenant_id, user_key),
  UNIQUE (tenant_id, kakao_user_id)
);
-- 12-28 회사 Google 로그인: 직원 계정에 연결된 Google 계정과 로그인 정책. lib/googleLogin.mjs와 같은 내용입니다.
CREATE TABLE IF NOT EXISTS app_user_google_logins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  user_id UUID REFERENCES app_users(id) ON DELETE CASCADE,
  google_sub TEXT NOT NULL,
  google_email TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  UNIQUE (tenant_id, user_key),
  UNIQUE (tenant_id, google_sub)
);
CREATE TABLE IF NOT EXISTS login_policies (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  staff_google_only BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 12-22 업무 > 지출요청 · 근태관리(연차·출퇴근). 처리·승인은 '인사 담당'(hr.manage) 역할. lib/hr.mjs
CREATE TABLE IF NOT EXISTS expense_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  company TEXT NOT NULL DEFAULT 'howtom',
  title TEXT NOT NULL,
  amount BIGINT,
  due_on DATE,
  payee TEXT,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'requested',
  reject_reason TEXT,
  requested_by_key TEXT,
  requested_by TEXT,
  requested_on DATE,
  handled_by TEXT,
  handled_at TIMESTAMPTZ,
  handler_memo TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  source_post_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expense_requests_tenant ON expense_requests (tenant_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_expense_requests_source ON expense_requests (tenant_id, source_post_id) WHERE source_post_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS expense_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES expense_requests(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT,
  size INT NOT NULL DEFAULT 0,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expense_attachments_request ON expense_attachments (request_id);
CREATE TABLE IF NOT EXISTS leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT,
  user_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'full',
  start_on DATE NOT NULL,
  end_on DATE NOT NULL,
  days NUMERIC(5,1) NOT NULL DEFAULT 1,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'requested',
  reject_reason TEXT,
  handled_by TEXT,
  handled_at TIMESTAMPTZ,
  source TEXT NOT NULL DEFAULT 'manual',
  source_post_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_leave_requests_tenant ON leave_requests (tenant_id, status, start_on DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_leave_requests_source ON leave_requests (tenant_id, source_post_id) WHERE source_post_id IS NOT NULL;
-- 12-28 승인된 연차 → Google 캘린더. lib/leaveCalendar.mjs와 같은 내용입니다.
CREATE TABLE IF NOT EXISTS leave_calendar_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  calendar_id TEXT NOT NULL,
  acting_email TEXT NOT NULL,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS leave_calendar_events (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  leave_id UUID NOT NULL,
  calendar_id TEXT NOT NULL,
  acting_email TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, leave_id, calendar_id)
);
-- 12-29 HQ 일정·할 일 → Google 캘린더. lib/workCalendar.mjs와 같은 내용입니다.
CREATE TABLE IF NOT EXISTS work_calendar_events (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  item_id UUID NOT NULL,
  calendar_id TEXT NOT NULL,
  acting_email TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, item_id, calendar_id)
);
-- 12-28 보고 시트를 두는 회사 공유 드라이브(회사에 하나). lib/googleDrive.mjs REPORT_DRIVE_TABLE_SQL과 같은 내용입니다.
CREATE TABLE IF NOT EXISTS report_drive_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  drive_id TEXT NOT NULL,
  drive_name TEXT NOT NULL DEFAULT '',
  template_id TEXT,
  template_name TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 받은 연차: 사람·해마다 한 줄. person_key는 팀원 키(owner 또는 app_users.id), 계정 없는 옛 직원은 'name:이름'.
CREATE TABLE IF NOT EXISTS leave_allotments (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  year INT NOT NULL,
  person_key TEXT NOT NULL,
  user_name TEXT NOT NULL,
  days NUMERIC(5,1) NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, year, person_key)
);
-- 연차 화면에서 숨긴 퇴사자. 연차 기록은 지우지 않아요. person_key는 leave_allotments와 같은 값.
CREATE TABLE IF NOT EXISTS leave_hidden_people (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  person_key TEXT NOT NULL,
  user_name TEXT NOT NULL,
  hidden BOOLEAN NOT NULL DEFAULT true,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, person_key)
);
-- 2026-12-22 요청으로 퇴사자 한 명을 숨겨요. 화면에서 다시 보이게 하면 hidden=false로 남아 서버가 다시 켜져도 그대로예요.
INSERT INTO leave_hidden_people (tenant_id, person_key, user_name, updated_by)
  SELECT id, 'name:최시윤', '최시윤', '대표 요청' FROM tenants WHERE slug = 'howtom'
  ON CONFLICT (tenant_id, person_key) DO NOTHING;
-- 출퇴근: 사람·날짜마다 한 줄. 출근은 사무실 IP에서 처음 쓴 시각, 퇴근은 퇴근 버튼. 한 번 적힌 출근·퇴근은 바꾸지 않습니다.
CREATE TABLE IF NOT EXISTS attendance_days (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  user_name TEXT NOT NULL,
  work_date DATE NOT NULL,
  first_seen_at TIMESTAMPTZ,
  first_seen_ip TEXT,
  check_in_at TIMESTAMPTZ,
  check_in_ip TEXT,
  check_out_at TIMESTAMPTZ,
  check_out_ip TEXT,
  last_seen_at TIMESTAMPTZ,
  last_seen_ip TEXT,
  PRIMARY KEY (tenant_id, user_key, work_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_days_date ON attendance_days (tenant_id, work_date DESC);
CREATE TABLE IF NOT EXISTS hr_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  office_ips TEXT[] NOT NULL DEFAULT '{}',
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 12-22 웹 푸시 알림: 브라우저마다 구독 하나. VAPID 키는 환경변수가 없으면 처음 쓸 때 만들어 여기 둡니다(개인키는 SECRET_ENCRYPTION_KEY가 있으면 암호화).
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions (tenant_id, user_key);
CREATE TABLE IF NOT EXISTS push_vapid_keys (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 광고주 > 승인 요청 (2026-12-22): 보고서·제안서·콘텐츠 확인 요청을 광고주별로 서버에 저장.
-- 지우지 않고 상태만 바꿉니다. 서버도 lib/advertiserApprovals.mjs로 같은 테이블을 만듭니다.
-- ============================================================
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

-- ============================================================
-- 자산 보관함·공유 자료 (2026-12-22): 자산 목록·폴더·파일(20MB까지)과 광고주 공유를 서버에 저장.
-- 서버도 lib/assetLibrary.mjs로 같은 테이블을 만듭니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS asset_items (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL,
  advertiser_id TEXT,
  data JSONB NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, asset_id)
);
CREATE TABLE IF NOT EXISTS asset_files (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL,
  name TEXT,
  mime TEXT,
  size INT NOT NULL DEFAULT 0,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, asset_id)
);
CREATE TABLE IF NOT EXISTS asset_folders (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, folder_id)
);
CREATE TABLE IF NOT EXISTS asset_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL,
  label TEXT,
  shared_by TEXT,
  shared_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, advertiser_id, asset_id)
);
CREATE INDEX IF NOT EXISTS idx_asset_shares_advertiser ON asset_shares(tenant_id, advertiser_id, created_at DESC);
-- 12-23 보고서 > 데일리 보고: 광고주별 카톡 보고 문구 설정과 보낸 문구. lib/dailyReport.mjs와 같은 내용입니다.
CREATE TABLE IF NOT EXISTS daily_report_settings (
  advertiser_id UUID PRIMARY KEY REFERENCES advertisers(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS daily_report_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  data_from DATE NOT NULL,
  data_to DATE NOT NULL,
  message TEXT NOT NULL,
  completed_by TEXT,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, report_date)
);
-- 12-24 Claude 연결(조회 전용). 토큰은 해시만 저장합니다. lib/claudeConnector.mjs와 같은 내용입니다.
CREATE TABLE IF NOT EXISTS claude_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  user_id UUID REFERENCES app_users(id) ON DELETE CASCADE,
  owner_tag TEXT,
  client_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_claude_connections_user ON claude_connections (tenant_id, user_key);
CREATE TABLE IF NOT EXISTS claude_connection_tokens (
  token_hash TEXT PRIMARY KEY,
  connection_id UUID NOT NULL REFERENCES claude_connections(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('code','access','refresh')),
  redirect_uri TEXT,
  code_challenge TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_claude_connection_tokens_conn ON claude_connection_tokens (connection_id);

-- 회사 주소로 보고서·초대 메일 보내기 설정(메일 내용은 저장하지 않음)
CREATE TABLE IF NOT EXISTS company_mail_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  account_email TEXT NOT NULL,
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 정산 엑셀·보고서 PDF를 자동 보관할 공유 드라이브(파일 내용은 저장하지 않음)
CREATE TABLE IF NOT EXISTS drive_archive_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  settlement_drive_id TEXT,
  settlement_drive_name TEXT,
  report_drive_id TEXT,
  report_drive_name TEXT,
  last_saved_name TEXT,
  last_saved_at TIMESTAMPTZ,
  last_error TEXT,
  last_error_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 플러스 서비스 > 카카오 메시지 CRM (lib/messageCrm.mjs의 MESSAGE_CRM_SCHEMA_SQL과 같아요. 새 테이블만 만들어요)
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
-- 01-02 문자(SMS·LMS) 발송: lib/messageCrm.mjs의 MESSAGE_CRM_SMS_MIGRATION_SQL과 같아요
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
-- 12-31 보고서 > 일간 광고 데이터: 직원이 확정해 광고주가 보는 보고서. lib/confirmedReports.mjs와 같은 내용입니다.
CREATE TABLE IF NOT EXISTS confirmed_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  report_type TEXT NOT NULL,
  period_type TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  currency TEXT NOT NULL DEFAULT 'KRW',
  rows JSONB NOT NULL,
  confirmed_by TEXT,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (advertiser_id, month, report_type, period_type, period_start)
);
CREATE INDEX IF NOT EXISTS idx_confirmed_reports_adv ON confirmed_reports(tenant_id, advertiser_id, period_end DESC, confirmed_at DESC);
-- 2027-01-02 보고서 > 운영 기획안: 직원이 쓰고 공개하면 광고주가 보는 기획안. lib/adPlans.mjs와 같은 내용입니다.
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

-- 광고주 계정의 매체 연결 요청(2027-01-02). 광고주가 '내 계정 > 매체 연결'에서 메타·구글·카카오모먼트 계정 번호를 보내면
-- 여기 쌓이고, 직원이 광고주 > 매체 연결 요청에서 승인해야 media_accounts에 연결됩니다(회사 공용 로그인이라 남의 계정을 막으려고).
-- 네이버는 광고주 본인 키로 바로 연결하므로 이 표를 쓰지 않습니다.
CREATE TABLE IF NOT EXISTS media_connect_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,                 -- meta | google | kakao
  account_id TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected | cancelled
  requested_by_id TEXT,
  requested_by_name TEXT,
  decided_by_name TEXT,
  decided_at TIMESTAMPTZ,
  reject_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_media_connect_requests_tenant ON media_connect_requests(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_connect_requests_adv ON media_connect_requests(advertiser_id, created_at DESC);

-- 광고 소통방: 광고주와 담당 매니저의 요청과 대화 (lib/adTalk.mjs와 같은 내용)
CREATE TABLE IF NOT EXISTS ad_talk_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  platform TEXT,
  due_on DATE,
  budget_type TEXT,
  budget_amount BIGINT,
  status TEXT NOT NULL DEFAULT 'requested',
  from_advertiser BOOLEAN NOT NULL,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  last_from_advertiser BOOLEAN NOT NULL,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ad_talk_requests_adv ON ad_talk_requests(tenant_id, advertiser_id, last_message_at DESC);
CREATE TABLE IF NOT EXISTS ad_talk_messages (
  id BIGSERIAL PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES ad_talk_requests(id) ON DELETE CASCADE,
  from_advertiser BOOLEAN NOT NULL,
  author_key TEXT NOT NULL,
  author_name TEXT,
  body TEXT NOT NULL DEFAULT '',
  status_to TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ad_talk_messages_request ON ad_talk_messages(request_id, id);
CREATE TABLE IF NOT EXISTS ad_talk_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id BIGINT NOT NULL REFERENCES ad_talk_messages(id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES ad_talk_requests(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ad_talk_files_request ON ad_talk_files(request_id);
CREATE TABLE IF NOT EXISTS ad_talk_reads (
  request_id UUID NOT NULL REFERENCES ad_talk_requests(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, user_key)
);
ALTER TABLE ad_talk_requests ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE ad_talk_requests ADD COLUMN IF NOT EXISTS deleted_by_name TEXT;
ALTER TABLE ad_talk_requests ADD COLUMN IF NOT EXISTS deleted_from_advertiser BOOLEAN;
ALTER TABLE ad_talk_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
