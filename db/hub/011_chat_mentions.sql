-- 011 사내 채팅 @멘션(2026-12-28): 메시지에서 부른 사람(user_key, @전체는 'all')을 적어 둬요.
ALTER TABLE hub.chat_messages ADD COLUMN IF NOT EXISTS mentions TEXT[] NOT NULL DEFAULT '{}';
