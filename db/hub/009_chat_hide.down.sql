-- 009 되돌리기: 숨김 표시만 지워요(숨겼던 방이 목록에 다시 보여요).
ALTER TABLE hub.chat_members DROP COLUMN IF EXISTS hidden_at;
