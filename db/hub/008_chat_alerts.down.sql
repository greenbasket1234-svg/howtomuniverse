-- 008 되돌리기: 알림 메시지는 안내 글(system)로 바꾸고, 업무 알림방은 고정 표시를 빼고 닫아요(대화는 남아요).
UPDATE hub.chat_messages SET kind = 'system' WHERE kind = 'alert';
ALTER TABLE hub.chat_messages DROP COLUMN IF EXISTS link;
ALTER TABLE hub.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_kind_check;
ALTER TABLE hub.chat_messages ADD CONSTRAINT chat_messages_kind_check CHECK (kind IN ('text', 'file', 'system'));
UPDATE hub.chat_rooms SET system_key = NULL, archived_at = COALESCE(archived_at, now()) WHERE system_key = 'alerts';
ALTER TABLE hub.chat_rooms DROP CONSTRAINT IF EXISTS chat_rooms_system_key_check;
ALTER TABLE hub.chat_rooms ADD CONSTRAINT chat_rooms_system_key_check CHECK (system_key IS NULL OR system_key IN ('all', 'mgmt'));
