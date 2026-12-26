-- 2단계(통합 원장·사업별 손익): 원장 줄, 월 마감, 가져오기 실행 기록.
-- 기존 public 표(정산·지출요청)는 바꾸지 않고 읽기만 합니다. 되돌리기: 004_finance.down.sql
-- 금액은 모두 원 단위 정수입니다. 손익은 공급가(부가세 제외)로 계산합니다.

-- 원장 한 줄 = 매출 또는 비용 한 건. 자동으로 들어온 줄은 '초안', 정산 담당이 확인하면 '확정'.
-- 확정한 줄은 금액·법인·사업·달을 바꿀 수 없고(트리거), 바로잡을 때는 조정 줄을 더합니다.
CREATE TABLE IF NOT EXISTS hub.finance_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_entity_code TEXT REFERENCES hub.legal_entities(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  unit_code TEXT REFERENCES hub.business_units(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  period TEXT NOT NULL CHECK (period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  occurred_on DATE,
  direction TEXT NOT NULL CHECK (direction IN ('revenue','cost')),
  account TEXT NOT NULL CHECK (account ~ '^[a-z][a-z0-9_]{1,40}$'),
  supply BIGINT NOT NULL,
  vat BIGINT NOT NULL DEFAULT 0,
  total BIGINT NOT NULL,
  counterparty TEXT,
  memo TEXT,
  source_system TEXT NOT NULL CHECK (source_system IN ('ad_settlement','expense_request','sales_sheet','manual')),
  source_ref TEXT,
  source_hash TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed','void')),
  needs_review TEXT,
  original_period TEXT CHECK (original_period IS NULL OR original_period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  adjusts_entry_id UUID REFERENCES hub.finance_entries(id) ON DELETE RESTRICT,
  classified_by TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_by TEXT,
  confirmed_at TIMESTAMPTZ,
  voided_by TEXT,
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  CHECK (total = supply + vat),
  -- 법인이 정해지지 않은 줄은 확정할 수 없어요(하우투엠·안나앤컴퍼니가 섞이지 않게).
  CHECK (status <> 'confirmed' OR legal_entity_code IS NOT NULL),
  CHECK ((source_system = 'manual') = (source_ref IS NULL))
);
-- 같은 원본 사건은 한 줄만(두 번 보내도 한 줄).
CREATE UNIQUE INDEX IF NOT EXISTS hub_finance_entries_source ON hub.finance_entries (source_system, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS hub_finance_entries_period ON hub.finance_entries (period, legal_entity_code, unit_code);
CREATE INDEX IF NOT EXISTS hub_finance_entries_status ON hub.finance_entries (status, period);

-- 월 마감(법인별). closed_at 이 있으면 마감된 달입니다.
CREATE TABLE IF NOT EXISTS hub.finance_periods (
  legal_entity_code TEXT NOT NULL REFERENCES hub.legal_entities(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  period TEXT NOT NULL CHECK (period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  closed_at TIMESTAMPTZ,
  closed_by TEXT,
  reopened_at TIMESTAMPTZ,
  reopened_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (legal_entity_code, period)
);

-- 원장 가져오기(자동·수동) 실행 기록. 실패해도 원래 작업(정산 마감·지출 완료)은 그대로 진행되고 여기에 오류가 남습니다.
CREATE TABLE IF NOT EXISTS hub.finance_sync_runs (
  id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  trigger TEXT NOT NULL CHECK (trigger IN ('auto','manual')),
  source TEXT NOT NULL,
  scope TEXT,
  actor_name TEXT,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT
);
CREATE INDEX IF NOT EXISTS hub_finance_sync_runs_started ON hub.finance_sync_runs (started_at DESC);

-- 확정한 줄 보호 + 마감한 달 보호
CREATE OR REPLACE FUNCTION hub.finance_entries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  money_changed BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'confirmed' THEN RAISE EXCEPTION '확정한 원장 줄은 지울 수 없어요. 조정 줄로 바로잡아 주세요.'; END IF;
    IF OLD.legal_entity_code IS NOT NULL AND EXISTS (SELECT 1 FROM hub.finance_periods p WHERE p.legal_entity_code = OLD.legal_entity_code AND p.period = OLD.period AND p.closed_at IS NOT NULL) THEN
      RAISE EXCEPTION '마감한 달(%)의 원장 줄은 지울 수 없어요.', OLD.period;
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    money_changed := NEW.supply IS DISTINCT FROM OLD.supply OR NEW.vat IS DISTINCT FROM OLD.vat OR NEW.total IS DISTINCT FROM OLD.total
      OR NEW.period IS DISTINCT FROM OLD.period OR NEW.legal_entity_code IS DISTINCT FROM OLD.legal_entity_code OR NEW.unit_code IS DISTINCT FROM OLD.unit_code
      OR NEW.direction IS DISTINCT FROM OLD.direction OR NEW.account IS DISTINCT FROM OLD.account OR NEW.source_system IS DISTINCT FROM OLD.source_system
      OR NEW.source_ref IS DISTINCT FROM OLD.source_ref;
    IF OLD.status = 'confirmed' AND (money_changed OR NEW.status <> 'confirmed') THEN
      RAISE EXCEPTION '확정한 원장 줄은 바꿀 수 없어요. 조정 줄로 바로잡아 주세요.';
    END IF;
    IF NOT money_changed AND NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF OLD.legal_entity_code IS NOT NULL AND EXISTS (SELECT 1 FROM hub.finance_periods p WHERE p.legal_entity_code = OLD.legal_entity_code AND p.period = OLD.period AND p.closed_at IS NOT NULL) THEN
      RAISE EXCEPTION '마감한 달(%)의 원장 줄은 바꿀 수 없어요.', OLD.period;
    END IF;
  END IF;
  IF NEW.legal_entity_code IS NOT NULL AND EXISTS (SELECT 1 FROM hub.finance_periods p WHERE p.legal_entity_code = NEW.legal_entity_code AND p.period = NEW.period AND p.closed_at IS NOT NULL) THEN
    RAISE EXCEPTION '마감한 달(%)에는 원장 줄을 넣을 수 없어요.', NEW.period;
  END IF;
  -- 사업은 그 사업의 법인과 같아야 해요(하우투엠 사업 줄이 안나앤컴퍼니로 가지 않게).
  IF NEW.unit_code IS NOT NULL AND NEW.legal_entity_code IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM hub.business_units b JOIN hub.legal_entities l ON l.id = b.legal_entity_id WHERE b.code = NEW.unit_code AND l.code = NEW.legal_entity_code) THEN
    RAISE EXCEPTION '사업(%)과 법인(%)이 맞지 않아요.', NEW.unit_code, NEW.legal_entity_code;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS finance_entries_guard ON hub.finance_entries;
CREATE TRIGGER finance_entries_guard BEFORE INSERT OR UPDATE OR DELETE ON hub.finance_entries FOR EACH ROW EXECUTE FUNCTION hub.finance_entries_guard();
DROP TRIGGER IF EXISTS finance_entries_no_truncate ON hub.finance_entries;
CREATE OR REPLACE FUNCTION hub.finance_entries_no_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hub.finance_entries는 통째로 비울 수 없어요.';
END $$;
CREATE TRIGGER finance_entries_no_truncate BEFORE TRUNCATE ON hub.finance_entries FOR EACH STATEMENT EXECUTE FUNCTION hub.finance_entries_no_truncate();

-- 매출 시트 연결(지금은 그린바스켓 스마트스토어 월매출 시트). 한 사업·한 달에 시트 하나.
-- 읽을 때마다 이름표로 매출·원가·수수료를 찾아 원장 초안 줄로 맞춥니다(source_system 'sales_sheet').
CREATE TABLE IF NOT EXISTS hub.finance_sheet_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_entity_code TEXT NOT NULL REFERENCES hub.legal_entities(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  unit_code TEXT NOT NULL REFERENCES hub.business_units(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  period TEXT NOT NULL CHECK (period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  spreadsheet_id TEXT NOT NULL CHECK (spreadsheet_id ~ '^[A-Za-z0-9_-]{20,100}$'),
  sheet_name TEXT NOT NULL DEFAULT '월매출내역',
  title TEXT,
  last_read_at TIMESTAMPTZ,
  last_values JSONB,
  last_error TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (unit_code, period)
);
