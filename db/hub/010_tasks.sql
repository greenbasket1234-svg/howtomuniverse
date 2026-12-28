-- 허브 10: 일정·할 일(2026-12-28 대표님 승인 "통합 대시보드 캘린더 + 채팅에서 담당자 지정 할 일" 기본안 8가지)
-- 기존 표·데이터는 바꾸지 않고 새 표만 더해요. 채팅 메시지에는 '할 일 카드' 종류(kind 'task')와 연결 칸(task_id)만 더해요.
-- 사람은 user_key로 적어요: 대표 'owner', 그 밖은 public.app_users.id 글자.

-- 할 일: 담당자 한 명. 채팅방에서 올리면 room_id·message_id(방에 올라간 카드)가 붙어요. 지우면 deleted_at만 적어요.
CREATE TABLE IF NOT EXISTS hub.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  assignee_key TEXT NOT NULL CHECK (length(assignee_key) BETWEEN 1 AND 100),
  assignee_name TEXT,
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 100),
  created_by_name TEXT,
  room_id UUID REFERENCES hub.chat_rooms(id) ON DELETE RESTRICT,
  message_id BIGINT REFERENCES hub.chat_messages(id) ON DELETE SET NULL,
  source_message_id BIGINT REFERENCES hub.chat_messages(id) ON DELETE SET NULL,
  due_on DATE,
  due_time TIME,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  done_at TIMESTAMPTZ,
  done_by TEXT,
  done_by_name TEXT,
  reminded_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  deleted_by TEXT,
  CHECK (due_time IS NULL OR due_on IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS hub_tasks_assignee ON hub.tasks (assignee_key, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS hub_tasks_creator ON hub.tasks (created_by) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS hub_tasks_room ON hub.tasks (room_id) WHERE room_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS hub_tasks_due ON hub.tasks (due_on) WHERE deleted_at IS NULL;

-- 할 일 변경 기록(추가만). 누가 언제 만들고·고치고·완료하고·지웠는지.
CREATE TABLE IF NOT EXISTS hub.task_events (
  id BIGSERIAL PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES hub.tasks(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('created', 'edited', 'done', 'reopened', 'deleted')),
  actor_key TEXT NOT NULL,
  actor_name TEXT,
  before JSONB,
  after JSONB,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_task_events_task ON hub.task_events (task_id, id);

-- 회사 일정: 하루 종일(시간 없음) 또는 시간 있는 일정. 참석자가 비어 있으면 직원 모두에게 보여요.
CREATE TABLE IF NOT EXISTS hub.calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  attendees TEXT[] NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  deleted_by TEXT,
  CHECK (ends_on >= starts_on),
  CHECK (end_time IS NULL OR start_time IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS hub_calendar_events_range ON hub.calendar_events (starts_on, ends_on) WHERE deleted_at IS NULL;

-- 채팅 메시지: 할 일 카드 종류와 연결 칸
ALTER TABLE hub.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_kind_check;
ALTER TABLE hub.chat_messages ADD CONSTRAINT chat_messages_kind_check CHECK (kind IN ('text', 'file', 'system', 'alert', 'task'));
ALTER TABLE hub.chat_messages ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES hub.tasks(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS hub_chat_messages_task ON hub.chat_messages (task_id) WHERE task_id IS NOT NULL;
