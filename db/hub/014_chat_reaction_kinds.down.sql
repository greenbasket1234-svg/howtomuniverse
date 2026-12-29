-- 014 되돌리기: 최고·하트 반응을 지우고 체크·OK만 남겨요.
DELETE FROM hub.chat_reactions WHERE kind NOT IN ('check', 'ok');
ALTER TABLE hub.chat_reactions DROP CONSTRAINT IF EXISTS chat_reactions_kind_check;
ALTER TABLE hub.chat_reactions ADD CONSTRAINT chat_reactions_kind_check CHECK (kind IN ('check', 'ok'));
