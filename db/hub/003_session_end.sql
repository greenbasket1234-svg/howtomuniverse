-- 허브 3: 유니버스 로그아웃을 콘텐츠제작소·그린바스켓 관리자에도 전하기 + 다른 서비스 로그인 기록에 사람 IP 남기기 (2026-12-26)
-- 기존 표·데이터는 바꾸지 않고, 새 표 하나와 sso_codes 의 빈 칸 두 개만 더합니다.

-- 유니버스에서 '로그아웃'을 누른 로그인(세션 번호 sid). 이 sid 로 넘겨받은 다른 서비스 로그인도 끊깁니다.
CREATE TABLE IF NOT EXISTS hub.ended_sessions (
  sid TEXT PRIMARY KEY,
  user_key TEXT NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_ended_sessions_ended_at ON hub.ended_sessions (ended_at);

-- 로그인 넘김 코드에 어느 유니버스 로그인(sid)에서, 어느 IP에서 요청했는지 남깁니다.
ALTER TABLE hub.sso_codes ADD COLUMN IF NOT EXISTS hub_sid TEXT;
ALTER TABLE hub.sso_codes ADD COLUMN IF NOT EXISTS client_ip TEXT;
