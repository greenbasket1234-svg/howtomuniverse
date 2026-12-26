ALTER TABLE hub.sso_codes DROP COLUMN IF EXISTS client_ip;
ALTER TABLE hub.sso_codes DROP COLUMN IF EXISTS hub_sid;
DROP TABLE IF EXISTS hub.ended_sessions;
