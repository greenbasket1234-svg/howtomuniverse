-- 012 사내 채팅 체크·OK 표시와 답장(2026-12-28)
CREATE TABLE IF NOT EXISTS hub.chat_reactions (
  message_id BIGINT NOT NULL REFERENCES hub.chat_messages(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('check', 'ok')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_key, kind)
);
-- 답장한 원래 메시지(원래 메시지가 없어지면 비워요)
ALTER TABLE hub.chat_messages ADD COLUMN IF NOT EXISTS reply_to BIGINT REFERENCES hub.chat_messages(id) ON DELETE SET NULL;
