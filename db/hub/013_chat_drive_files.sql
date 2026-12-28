-- 013 사내 채팅 첨부를 구글 공유 드라이브에 보관(2026-12-28)
-- 드라이브에 둔 파일은 data 대신 drive_file_id를 갖습니다. 예전 파일(DB 보관)은 그대로입니다.
ALTER TABLE hub.chat_files ADD COLUMN IF NOT EXISTS drive_file_id TEXT;
ALTER TABLE hub.chat_files ALTER COLUMN data DROP NOT NULL;
ALTER TABLE hub.chat_files DROP CONSTRAINT IF EXISTS hub_chat_files_where;
ALTER TABLE hub.chat_files ADD CONSTRAINT hub_chat_files_where CHECK (data IS NOT NULL OR drive_file_id IS NOT NULL);
