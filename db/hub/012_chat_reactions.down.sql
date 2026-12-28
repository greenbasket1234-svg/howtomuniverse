-- 012 되돌리기: 체크·OK 표시와 답장 연결만 지워요(메시지 글은 그대로).
ALTER TABLE hub.chat_messages DROP COLUMN IF EXISTS reply_to;
DROP TABLE IF EXISTS hub.chat_reactions;
