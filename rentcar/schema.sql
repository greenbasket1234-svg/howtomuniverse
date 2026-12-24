-- 렌트카 견적 사이트(rentcar/) 테이블. 사이트 서버와 유니버스 server.mjs가 같은 파일을 읽어 만듭니다.

-- 디비를 받을 제휴 업체. 켜진 업체 이름이 사이트의 제3자 제공 동의 문구에 그대로 나옵니다.
CREATE TABLE IF NOT EXISTS rentcar_partners (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rentcar_leads (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,             -- 숫자만
  customer_type TEXT NOT NULL,
  term TEXT NOT NULL,
  km TEXT NOT NULL,
  timing TEXT NOT NULL,
  car TEXT NOT NULL,
  engine TEXT,
  trim TEXT,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  price_manwon INTEGER,            -- 서버가 다시 계산한 차량 가격(만원). 차종만 고른 신청은 NULL
  price_date TEXT,                 -- 가격표 기준일
  source JSONB NOT NULL DEFAULT '{}'::jsonb,
  consent_version TEXT NOT NULL,
  consent_partners JSONB NOT NULL, -- 동의할 때 화면에 나온 업체 [{id,name}]. 이 업체에만 배정할 수 있습니다.
  marketing_agreed BOOLEAN NOT NULL DEFAULT false,
  duplicate BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'new',
  partner_id BIGINT REFERENCES rentcar_partners(id),
  assigned_at TIMESTAMPTZ,
  memo TEXT,
  handled_by TEXT,
  handled_at TIMESTAMPTZ,
  ip TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  erased_at TIMESTAMPTZ            -- 보관 기간이 지나 이름·연락처를 지운 시각
);
-- 들어온 길: quote(직접 견적) / ai(말로 물어보는 AI 추천) / check(받은 견적서 점검)
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS entry TEXT NOT NULL DEFAULT 'quote';
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS need TEXT;           -- 고객이 AI에게 적은 조건
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS quote_check JSONB;   -- 점검한 견적 {car,monthly,months,prepay,deposit,missing[]}

CREATE INDEX IF NOT EXISTS rentcar_leads_created_idx ON rentcar_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS rentcar_leads_phone_idx ON rentcar_leads (phone, created_at DESC);

-- 유니버스 렌트카 디비 시트에서 직원이 채우는 칸 (2026-12-24)
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'todo';  -- 상담 진행 단계
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS owner TEXT;                          -- 담당 직원 이름
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS next_contact DATE;
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS deal_car TEXT;                       -- 상담하면서 정한 차량(고객이 신청한 car는 그대로 둡니다)
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS deal_monthly INTEGER;                -- 안내한 월 납입금(원)

-- 유니버스에서 바꾸는 사이트 설정(한 줄). leads_paused면 LEADS_OPEN=1이어도 신청을 받지 않습니다.
CREATE TABLE IF NOT EXISTS rentcar_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  leads_paused BOOLEAN NOT NULL DEFAULT false,
  updated_by TEXT,
  updated_at TIMESTAMPTZ
);
INSERT INTO rentcar_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
