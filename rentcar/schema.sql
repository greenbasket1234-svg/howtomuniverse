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

-- 신청 뒤 전화·문자로 따로 동의받은 업체 [{id,name,by,at}]. 관리자가 배정하면서 확인한 기록이고, consent_partners(신청할 때의 동의)와 섞지 않습니다.
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS extra_consents JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 상담 결과. 업체마다 따로 남겨서, 배정을 바꿔도 앞 업체가 적은 메모가 다음 업체에 보이지 않습니다. partner_id 0은 하우투엠 직접 상담입니다.
CREATE TABLE IF NOT EXISTS rentcar_consults (
  lead_id BIGINT NOT NULL REFERENCES rentcar_leads(id) ON DELETE CASCADE,
  partner_id BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  memo TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (lead_id, partner_id)
);
-- 업체가 상담을 나눠준 영업사원(app_users.id). 업체마다 따로 남아서 배정이 바뀌면 다음 업체에는 보이지 않습니다.
ALTER TABLE rentcar_consults ADD COLUMN IF NOT EXISTS sales_user_id UUID;

-- 하우투카 > 상담 DB에서 직원이 채우는 칸. 업체에는 보내지 않습니다.
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS owner TEXT;            -- 하우투엠 담당 직원 이름
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS next_contact DATE;
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS deal_monthly INTEGER;  -- 안내한 월 납입금(원)

-- 유니버스에서 바꾸는 사이트 설정(한 줄). leads_paused면 LEADS_OPEN=1이어도 신청을 받지 않습니다.
CREATE TABLE IF NOT EXISTS rentcar_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  leads_paused BOOLEAN NOT NULL DEFAULT false,
  updated_by TEXT,
  updated_at TIMESTAMPTZ
);
INSERT INTO rentcar_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS rentcar_leads_created_idx ON rentcar_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS rentcar_leads_phone_idx ON rentcar_leads (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS rentcar_leads_partner_idx ON rentcar_leads (partner_id, assigned_at DESC);

-- 고객이 고른 연락 방법과 시간대. CHOICES의 contactChannel/contactTime 값이 들어가고, 시간은 고객이 직접 적은 말일 수도 있습니다.
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS contact_channel TEXT;
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS contact_time TEXT;

-- 상담 전환용: 고객이 고른 월 예산·선납금 가능 여부와, 화면에서 본 추정 조건·금액(서버 재계산)
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS monthly_budget TEXT;
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS prepay_plan TEXT;
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS estimate_seen JSONB;
-- AI가 함께 추천(비교)한 차 전부 [{car,engine,trim,priceManwon,monthlyManwon,chosen}]. 두 대 이상일 때만 남고, 고객이 고른 차는 chosen=true, 아직 못 골랐으면 모두 false입니다.
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS ai_picks JSONB;

-- 부업(추천 파트너) 시스템: 일반인이 자기 코드 링크(?ref=코드)를 공유하고, 그 링크로 들어온
-- 상담이 차량 계약까지 되면 수수료를 받습니다. 수수료 조건은 파트너마다 다릅니다.
--  commission_type 'fixed': 계약 건당 정액(원). 'rate': 회사 수수료의 몇 %(소수 가능).
CREATE TABLE IF NOT EXISTS referral_partners (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,               -- 링크 코드. 영문 소문자·숫자로 시작, 3~30자
  name TEXT NOT NULL,
  phone TEXT NOT NULL,                     -- 숫자만. 자기 신청 제외와 지급 연락용
  commission_type TEXT NOT NULL CHECK (commission_type IN ('fixed', 'rate')),
  commission_value NUMERIC NOT NULL CHECK (commission_value >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  token TEXT NOT NULL UNIQUE,              -- 파트너 본인 조회 화면(/partner?token=) 비밀 토큰
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 소개 인사: 파트너가 전용 화면에서 직접 고르고 동의합니다. 동의를 거두면 셋 다 NULL로 지웁니다.
-- intro_agreed_at이 있어야 카매니저에게 이름·성별·나이대가 보입니다.
ALTER TABLE referral_partners ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE referral_partners ADD COLUMN IF NOT EXISTS age_group TEXT;
ALTER TABLE referral_partners ADD COLUMN IF NOT EXISTS intro_agreed_at TIMESTAMPTZ;

-- 추천 링크로 들어온 신청 표시. 파트너가 지워져도 신청 기록은 남깁니다.
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS ref_partner_id BIGINT REFERENCES referral_partners(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS rentcar_leads_ref_idx ON rentcar_leads (ref_partner_id, created_at DESC);

-- 계약 확정과 지급액. 지급액은 확정 시점 조건으로 계산해 스냅샷으로 남기므로,
-- 나중에 파트너 조건을 바꿔도 이미 확정된 지급액은 바뀌지 않습니다.
CREATE TABLE IF NOT EXISTS referral_contracts (
  id BIGSERIAL PRIMARY KEY,
  lead_id BIGINT NOT NULL UNIQUE REFERENCES rentcar_leads(id) ON DELETE CASCADE,
  partner_id BIGINT NOT NULL REFERENCES referral_partners(id),
  company_commission BIGINT NOT NULL DEFAULT 0,  -- 회사가 받는 수수료(원). 정률 계산 기준
  payout_amount BIGINT NOT NULL,                 -- 파트너 지급 확정액(원)
  commission_type TEXT NOT NULL CHECK (commission_type IN ('fixed', 'rate')),
  commission_value NUMERIC NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
  contracted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  memo TEXT
);
CREATE INDEX IF NOT EXISTS referral_contracts_partner_idx ON referral_contracts (partner_id, contracted_at DESC);

-- 아래 파트너: 파트너가 자기 몫을 나눠 다른 사람을 등록합니다(한 단계까지만).
-- 아래 파트너 소개로 계약되면 아래 파트너는 자기 몫, 위 파트너는 차이만큼 받고 합계는 위 파트너 몫과 같습니다. 수수료 방식(정액·정률)은 위 파트너를 따릅니다.
ALTER TABLE referral_partners ADD COLUMN IF NOT EXISTS parent_id BIGINT REFERENCES referral_partners(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS referral_partners_parent_idx ON referral_partners (parent_id);
-- 신청할 때 차액을 받을 수 있던 위 파트너. 위 파트너를 중지하면 그 뒤 신청부터 비어 있습니다.
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS ref_parent_id BIGINT REFERENCES referral_partners(id) ON DELETE SET NULL;
-- 위 파트너 몫도 확정 시점 값으로 남기고, 지급은 두 사람을 따로 처리합니다. 위 파트너 몫이 없으면 모두 NULL입니다.
ALTER TABLE referral_contracts ADD COLUMN IF NOT EXISTS parent_partner_id BIGINT REFERENCES referral_partners(id);
ALTER TABLE referral_contracts ADD COLUMN IF NOT EXISTS parent_commission_value NUMERIC;  -- 차액(정률은 %, 정액은 원)
ALTER TABLE referral_contracts ADD COLUMN IF NOT EXISTS parent_payout_amount BIGINT;
ALTER TABLE referral_contracts ADD COLUMN IF NOT EXISTS parent_status TEXT CHECK (parent_status IN ('pending', 'paid', 'cancelled'));
ALTER TABLE referral_contracts ADD COLUMN IF NOT EXISTS parent_paid_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS referral_contracts_parent_idx ON referral_contracts (parent_partner_id, contracted_at DESC);

-- 추천 링크 클릭 집계. 개인정보는 저장하지 않습니다(IP·브라우저 정보 없음).
CREATE TABLE IF NOT EXISTS referral_clicks (
  id BIGSERIAL PRIMARY KEY,
  partner_id BIGINT NOT NULL REFERENCES referral_partners(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS referral_clicks_partner_idx ON referral_clicks (partner_id, created_at DESC);

-- 1차 전환 개선(2026-12-25): 리스/장기렌트 선택, 첫 화면에서 고른 조건, 신청할 때의 AI 대화
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS contract_type TEXT;      -- 아직 모름 / 장기렌트 / 리스
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS finder JSONB;            -- 첫 화면 선택 {budget, body, origin, contract}
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS ai_talk JSONB;           -- 신청할 때 보낸 AI 대화 [{q, a}] (신청하지 않은 대화는 저장하지 않음)

-- 광고 유입. 상담 신청과 따로 저장해서 매체·캠페인별로 나눠 볼 수 있게 합니다. 개인정보는 없습니다.
--  touch 'first': 30일 안 처음 들어온 광고 / 'last': 신청 직전 마지막으로 들어온 광고
CREATE TABLE IF NOT EXISTS rentcar_lead_touches (
  lead_id BIGINT NOT NULL REFERENCES rentcar_leads(id) ON DELETE CASCADE,
  touch TEXT NOT NULL CHECK (touch IN ('first', 'last')),
  media TEXT NOT NULL,            -- naver / meta / google / tiktok / kakao / daangn / search(자연 검색) / referral(다른 사이트) / direct
  utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_content TEXT, utm_term TEXT,
  campaign_id TEXT, adgroup_id TEXT, ad_id TEXT, keyword TEXT,
  click_id TEXT,                  -- gclid / fbclid / ttclid 등 매체 클릭 ID
  params JSONB NOT NULL DEFAULT '{}'::jsonb,
  referrer TEXT, landing TEXT,
  touched_at TIMESTAMPTZ,
  PRIMARY KEY (lead_id, touch)
);
CREATE INDEX IF NOT EXISTS rentcar_lead_touches_media_idx ON rentcar_lead_touches (touch, media, utm_campaign);
ALTER TABLE rentcar_leads ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ; -- 새 상담 알림을 보낸 시각(유니버스가 보냄)
