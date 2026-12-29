-- 014 사내 채팅 반응에 최고(엄지척)·하트 추가(2026-12-29)
ALTER TABLE hub.chat_reactions DROP CONSTRAINT IF EXISTS chat_reactions_kind_check;
ALTER TABLE hub.chat_reactions ADD CONSTRAINT chat_reactions_kind_check CHECK (kind IN ('check', 'ok', 'best', 'heart'));
