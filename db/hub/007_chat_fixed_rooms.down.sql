-- 007 되돌리기: 고정 방 표시만 지웁니다(방과 대화는 일반 그룹방으로 남아요).
DROP INDEX IF EXISTS hub.hub_chat_rooms_system_key;
ALTER TABLE hub.chat_rooms DROP COLUMN IF EXISTS system_key;
