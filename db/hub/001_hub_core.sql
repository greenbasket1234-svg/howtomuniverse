-- 1단계(통합 로그인·조직·권한): hub 스키마 첫 표들.
-- 기존 public 표는 하나도 바꾸지 않습니다. 되돌리기: 001_hub_core.down.sql
CREATE SCHEMA IF NOT EXISTS hub;

-- 법인(하우투엠, 안나앤컴퍼니). 매출·비용을 섞지 않으려고 사업마다 법인을 정합니다.
CREATE TABLE IF NOT EXISTS hub.legal_entities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  biz_no TEXT,
  ceo_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 사업(ad, studio, car, gb, play ...). 권한은 사업 단위로 줍니다.
CREATE TABLE IF NOT EXISTS hub.business_units (
  code TEXT PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  legal_entity_id UUID REFERENCES hub.legal_entities(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','closed')),
  service_url TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 부서 트리. 지우지 않고 archived_at으로 숨깁니다.
CREATE TABLE IF NOT EXISTS hub.departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  parent_id UUID REFERENCES hub.departments(id) ON DELETE RESTRICT,
  head_user_id UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  sort_order INT NOT NULL DEFAULT 0,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

-- 직원 인사 정보(부서·사번·입사일·재직 상태). 공유 표 app_users를 바꾸지 않으려고 따로 둡니다.
CREATE TABLE IF NOT EXISTS hub.staff_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.app_users(id) ON DELETE CASCADE,
  department_id UUID REFERENCES hub.departments(id) ON DELETE SET NULL,
  employee_no TEXT,
  hired_on DATE,
  employment_status TEXT NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active','leave','left')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS hub_staff_profiles_employee_no ON hub.staff_profiles (employee_no) WHERE employee_no IS NOT NULL;

-- 직원의 사업별 접근 권한. 없으면 그 사업은 보이지 않습니다(대표 비상 계정은 모두).
CREATE TABLE IF NOT EXISTS hub.unit_memberships (
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  unit_code TEXT NOT NULL REFERENCES hub.business_units(code) ON UPDATE CASCADE ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member','viewer')),
  scope JSONB NOT NULL DEFAULT '{}'::jsonb,
  granted_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, unit_code)
);
CREATE INDEX IF NOT EXISTS hub_unit_memberships_unit ON hub.unit_memberships (unit_code);

-- 유니버스 로그인을 쓰는 서비스(콘텐츠제작소, 자사몰 관리자). 비밀값은 해시만 둡니다.
CREATE TABLE IF NOT EXISTS hub.service_clients (
  client_id TEXT PRIMARY KEY CHECK (client_id ~ '^[a-z][a-z0-9_-]{1,40}$'),
  unit_code TEXT NOT NULL REFERENCES hub.business_units(code) ON UPDATE CASCADE,
  name TEXT NOT NULL,
  secret_hash TEXT,
  redirect_uris TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  disabled_at TIMESTAMPTZ
);

-- 1회용 로그인 코드(60초). 해시만 둡니다.
CREATE TABLE IF NOT EXISTS hub.sso_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES hub.service_clients(client_id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS hub_sso_codes_expires ON hub.sso_codes (expires_at);

-- 감사 기록: 추가만 됩니다(수정·삭제·비우기는 트리거가 막음).
CREATE TABLE IF NOT EXISTS hub.audit_events (
  id BIGSERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_key TEXT,
  actor_name TEXT,
  unit_code TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  before JSONB,
  after JSONB,
  ip TEXT,
  user_agent TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS hub_audit_events_at ON hub.audit_events (at DESC);
CREATE INDEX IF NOT EXISTS hub_audit_events_action ON hub.audit_events (action, at DESC);
CREATE INDEX IF NOT EXISTS hub_audit_events_target ON hub.audit_events (target_id);

CREATE OR REPLACE FUNCTION hub.audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hub.audit_events는 추가만 할 수 있습니다(수정·삭제 불가).';
END $$;
DROP TRIGGER IF EXISTS audit_events_no_change ON hub.audit_events;
CREATE TRIGGER audit_events_no_change BEFORE UPDATE OR DELETE ON hub.audit_events FOR EACH ROW EXECUTE FUNCTION hub.audit_events_append_only();
DROP TRIGGER IF EXISTS audit_events_no_truncate ON hub.audit_events;
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON hub.audit_events FOR EACH STATEMENT EXECUTE FUNCTION hub.audit_events_append_only();

-- 기본값(대표님 결정 2026-12-26 "기본안대로"): AD·CAR·STUDIO = 하우투엠, GREENBASKET = 안나앤컴퍼니.
-- HOWTO PLAY의 법인은 정해지지 않아 비워 두고, 지금 잠든 서비스라 '중지'로 둡니다.
INSERT INTO hub.legal_entities (code, name) VALUES ('howtom', '하우투엠'), ('anna', '안나앤컴퍼니') ON CONFLICT (code) DO NOTHING;
INSERT INTO hub.business_units (code, name, legal_entity_id, status, service_url, sort_order) VALUES
  ('ad', 'HOWTOM AD', (SELECT id FROM hub.legal_entities WHERE code = 'howtom'), 'active', 'https://app.howtom.co.kr', 10),
  ('studio', '콘텐츠제작소', (SELECT id FROM hub.legal_entities WHERE code = 'howtom'), 'active', 'https://studio.howtom.co.kr', 20),
  ('car', '하우투카', (SELECT id FROM hub.legal_entities WHERE code = 'howtom'), 'active', 'https://car.howtom.co.kr', 30),
  ('gb', '그린바스켓', (SELECT id FROM hub.legal_entities WHERE code = 'anna'), 'active', 'https://greenbasket-shop-production.up.railway.app', 40),
  ('play', 'HOWTO PLAY', NULL, 'paused', 'https://play.howtom.co.kr', 50)
ON CONFLICT (code) DO NOTHING;
