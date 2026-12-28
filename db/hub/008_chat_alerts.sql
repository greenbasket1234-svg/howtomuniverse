-- 008 사내 채팅 업무 알림(2026-12-28): 고정 방 '업무 알림방'(alerts)과 알림 메시지(kind 'alert', 자세히 보기 주소 link).
-- 기존 행은 바꾸지 않고 허용 값만 넓혀요.
ALTER TABLE hub.chat_rooms DROP CONSTRAINT IF EXISTS chat_rooms_system_key_check;
ALTER TABLE hub.chat_rooms ADD CONSTRAINT chat_rooms_system_key_check CHECK (system_key IS NULL OR system_key IN ('all', 'mgmt', 'alerts'));
ALTER TABLE hub.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_kind_check;
ALTER TABLE hub.chat_messages ADD CONSTRAINT chat_messages_kind_check CHECK (kind IN ('text', 'file', 'system', 'alert'));
-- 사이트 안 주소만('/'로 시작, 다른 사이트로 가는 '//' 금지)
ALTER TABLE hub.chat_messages ADD COLUMN IF NOT EXISTS link TEXT
  CHECK (link IS NULL OR (length(link) <= 300 AND link LIKE '/%' AND link NOT LIKE '//%'));
