-- 011 되돌리기: 부른 사람 기록만 지워요(메시지 글은 그대로).
ALTER TABLE hub.chat_messages DROP COLUMN IF EXISTS mentions;
