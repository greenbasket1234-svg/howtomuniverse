-- 2단계 통합 대시보드: 매일 기록(스냅샷)과 실행 기록. 기존 표는 바꾸지 않습니다. 되돌리기: 005_dashboard.down.sql
-- 매일 04:30 KST에 전날(day)과 그 달 1일~전날(month) 칸 값을 남깁니다. 같은 칸·같은 기간은 한 줄(다시 돌리면 덮어씀).
-- 숫자와 상태만 남기고 이름·연락처는 남기지 않아요.
CREATE TABLE IF NOT EXISTS hub.metric_snapshots (
  unit_code TEXT NOT NULL,                 -- ad·car·gb·studio, 돈 칸은 entity:howtom / entity:anna, 회사 전체는 company
  metric_key TEXT NOT NULL CHECK (metric_key ~ '^[a-z][a-zA-Z0-9_.]{1,80}$'),
  period_kind TEXT NOT NULL CHECK (period_kind IN ('day','month')),
  period TEXT NOT NULL CHECK (period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])(-[0-3][0-9])?$'),
  value BIGINT,
  state TEXT NOT NULL,
  source TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  job_run_id BIGINT,
  PRIMARY KEY (unit_code, metric_key, period_kind, period)
);
CREATE INDEX IF NOT EXISTS hub_metric_snapshots_period ON hub.metric_snapshots (period_kind, period);

-- 스냅샷·원본 읽기 같은 예약 작업의 실행 기록(자동·수동). idempotency_key 가 같으면 한 번만 돌아요(자동 작업은 날짜로).
CREATE TABLE IF NOT EXISTS hub.job_runs (
  id BIGSERIAL PRIMARY KEY,
  job TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('auto','manual')),
  actor TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  ok BOOLEAN,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT
);
CREATE INDEX IF NOT EXISTS hub_job_runs_job_started ON hub.job_runs (job, started_at DESC);
