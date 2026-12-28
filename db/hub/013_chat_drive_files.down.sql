-- 013 되돌리기: 드라이브에 둔 첨부가 하나라도 있으면 멈춰요(그 파일을 잃지 않게). 없을 때만 원래대로.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM hub.chat_files WHERE data IS NULL) THEN
    RAISE EXCEPTION '드라이브에 보관한 채팅 첨부가 있어 되돌릴 수 없어요. 먼저 DB로 옮겨 주세요.';
  END IF;
END $$;
ALTER TABLE hub.chat_files DROP CONSTRAINT IF EXISTS hub_chat_files_where;
ALTER TABLE hub.chat_files ALTER COLUMN data SET NOT NULL;
ALTER TABLE hub.chat_files DROP COLUMN IF EXISTS drive_file_id;
