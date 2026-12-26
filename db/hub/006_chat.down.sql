-- 006_chat 되돌리기: 채팅 표를 모두 지웁니다. 대화가 쌓인 뒤에는 대화도 사라지니, 먼저 백업하거나 CHAT_ENABLED만 끄세요.
DROP TABLE IF EXISTS hub.chat_user_settings;
DROP TRIGGER IF EXISTS chat_revisions_no_truncate ON hub.chat_message_revisions;
DROP TRIGGER IF EXISTS chat_revisions_no_change ON hub.chat_message_revisions;
DROP TABLE IF EXISTS hub.chat_message_revisions;
DROP FUNCTION IF EXISTS hub.chat_revisions_append_only();
DROP TABLE IF EXISTS hub.chat_files;
DROP TABLE IF EXISTS hub.chat_messages;
DROP TABLE IF EXISTS hub.chat_members;
DROP TABLE IF EXISTS hub.chat_rooms;
