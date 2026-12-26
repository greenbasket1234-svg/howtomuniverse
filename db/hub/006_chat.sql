-- 허브 6: 사내 직원 채팅 1차 (2026-12-26 대표님 승인 설계 "유니버스 사내 채팅 설계안")
-- 기존 표·데이터는 바꾸지 않고 새 표만 더합니다. 되돌리기: 006_chat.down.sql(대화가 쌓인 뒤에는 쓰지 말고 CHAT_ENABLED만 끄세요)
-- 사람은 user_key로 적습니다: 대표 비상 계정은 'owner', 그 밖은 public.app_users.id 글자.

-- 대화방: 1:1(dm), 그룹(group), 부서(dept). 지우지 않고 archived_at으로 닫습니다.
CREATE TABLE IF NOT EXISTS hub.chat_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('dm','group','dept')),
  name TEXT CHECK (name IS NULL OR length(name) BETWEEN 1 AND 60),
  department_id UUID REFERENCES hub.departments(id) ON DELETE SET NULL,
  dm_key TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_id BIGINT,
  last_message_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  CHECK (kind <> 'dm' OR dm_key IS NOT NULL),
  CHECK (kind <> 'dept' OR department_id IS NOT NULL OR archived_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS hub_chat_rooms_dm_key ON hub.chat_rooms (dm_key) WHERE dm_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS hub_chat_rooms_dept ON hub.chat_rooms (department_id) WHERE kind = 'dept' AND department_id IS NOT NULL;

-- 방에 들어 있는 사람. 나가면 left_at만 적고 줄은 남깁니다(누가 언제 있었는지).
CREATE TABLE IF NOT EXISTS hub.chat_members (
  room_id UUID NOT NULL REFERENCES hub.chat_rooms(id) ON DELETE RESTRICT,
  user_key TEXT NOT NULL CHECK (length(user_key) BETWEEN 1 AND 100),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at TIMESTAMPTZ,
  left_reason TEXT,
  last_read_id BIGINT NOT NULL DEFAULT 0,
  muted_until TIMESTAMPTZ,
  PRIMARY KEY (room_id, user_key)
);
CREATE INDEX IF NOT EXISTS hub_chat_members_user ON hub.chat_members (user_key) WHERE left_at IS NULL;

-- 메시지. 지우면 deleted_at만 적고 화면에 "삭제된 메시지"로 보입니다(원문은 chat_message_revisions).
CREATE TABLE IF NOT EXISTS hub.chat_messages (
  id BIGSERIAL PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES hub.chat_rooms(id) ON DELETE RESTRICT,
  sender_key TEXT NOT NULL,
  sender_name TEXT,
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','file','system')),
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
  client_id TEXT CHECK (client_id IS NULL OR length(client_id) <= 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS hub_chat_messages_room ON hub.chat_messages (room_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS hub_chat_messages_client ON hub.chat_messages (room_id, sender_key, client_id) WHERE client_id IS NOT NULL;

-- 첨부 파일(한 개 10MB까지). 먼저 올리고(message_id 없음) 메시지를 보낼 때 붙입니다. 붙지 않은 파일은 하루 뒤 정리합니다.
CREATE TABLE IF NOT EXISTS hub.chat_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES hub.chat_rooms(id) ON DELETE RESTRICT,
  message_id BIGINT REFERENCES hub.chat_messages(id) ON DELETE RESTRICT,
  uploader_key TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  size INT NOT NULL CHECK (size > 0 AND size <= 10485760),
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_chat_files_message ON hub.chat_files (message_id);
CREATE INDEX IF NOT EXISTS hub_chat_files_pending ON hub.chat_files (created_at) WHERE message_id IS NULL;

-- 고치기·지우기 전 원문. 추가만 됩니다(수정·삭제는 트리거가 막음). 대표 감사 열람에서만 보입니다.
CREATE TABLE IF NOT EXISTS hub.chat_message_revisions (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES hub.chat_messages(id) ON DELETE RESTRICT,
  room_id UUID NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit','delete')),
  old_body TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_chat_revisions_message ON hub.chat_message_revisions (message_id);

CREATE OR REPLACE FUNCTION hub.chat_revisions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hub.chat_message_revisions는 추가만 할 수 있습니다(수정·삭제 불가).';
END $$;
DROP TRIGGER IF EXISTS chat_revisions_no_change ON hub.chat_message_revisions;
CREATE TRIGGER chat_revisions_no_change BEFORE UPDATE OR DELETE ON hub.chat_message_revisions FOR EACH ROW EXECUTE FUNCTION hub.chat_revisions_append_only();
DROP TRIGGER IF EXISTS chat_revisions_no_truncate ON hub.chat_message_revisions;
CREATE TRIGGER chat_revisions_no_truncate BEFORE TRUNCATE ON hub.chat_message_revisions FOR EACH STATEMENT EXECUTE FUNCTION hub.chat_revisions_append_only();

-- 사람별 채팅 설정: 첫 사용 안내 확인, 광고주 일부만 맡은 직원을 대표가 켜 준 표시.
CREATE TABLE IF NOT EXISTS hub.chat_user_settings (
  user_key TEXT PRIMARY KEY CHECK (length(user_key) BETWEEN 1 AND 100),
  notice_acked_at TIMESTAMPTZ,
  owner_enabled BOOLEAN NOT NULL DEFAULT false,
  enabled_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
