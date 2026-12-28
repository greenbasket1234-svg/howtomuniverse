-- 010 되돌리기: 할 일 카드는 안내(system) 메시지로 바꾸고 칸·표를 지워요. 할 일·일정 기록이 지워지니 먼저 백업하세요.
UPDATE hub.chat_messages SET kind = 'system' WHERE kind = 'task';
DROP INDEX IF EXISTS hub.hub_chat_messages_task;
ALTER TABLE hub.chat_messages DROP COLUMN IF EXISTS task_id;
ALTER TABLE hub.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_kind_check;
ALTER TABLE hub.chat_messages ADD CONSTRAINT chat_messages_kind_check CHECK (kind IN ('text', 'file', 'system', 'alert'));
DROP TABLE IF EXISTS hub.calendar_events;
DROP TABLE IF EXISTS hub.task_events;
DROP TABLE IF EXISTS hub.tasks;
