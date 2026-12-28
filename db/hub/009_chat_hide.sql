-- 009 사내 채팅 '내 목록에서 숨기기'(2026-12-28): 그 사람 목록에서만 숨기고, 그 뒤에 새 메시지가 오면 다시 보여요. 대화는 그대로 남아요.
ALTER TABLE hub.chat_members ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;
