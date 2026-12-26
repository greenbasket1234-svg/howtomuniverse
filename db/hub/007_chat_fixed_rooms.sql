-- 허브 7: 사내 채팅 고정 방(2026-12-26 대표님 요청) — 전체방(직원 전원 자동), 경영지원방(대표님 + 조한나 이사님 두 분).
-- 표에 빈 칸 하나와 색인 하나만 더합니다. 방과 사람은 서버 정리 작업(lib/hub/chatRoutes.mjs syncFixedRooms)이 만듭니다.
ALTER TABLE hub.chat_rooms ADD COLUMN IF NOT EXISTS system_key TEXT CHECK (system_key IS NULL OR system_key IN ('all','mgmt'));
CREATE UNIQUE INDEX IF NOT EXISTS hub_chat_rooms_system_key ON hub.chat_rooms (system_key) WHERE system_key IS NOT NULL;
