#!/usr/bin/env bash
# 서비스별 DB 계정(역할) 만들기·확인·되돌리기. 슈퍼유저 주소(DATABASE_URL, 서버의 아무 DB)로 실행합니다.
#   roles.sh plan      바꾸지 않고 지금 상태만 보여 줍니다(계정, DB 주인, 접속 권한, 표 주인).
#   roles.sh apply     계정을 만들고 DB·표 주인을 옮기고 다른 DB 접속을 막습니다. 여러 번 실행해도 같습니다.
#   roles.sh check     각 계정으로 실제 접속해 할 수 있는 일과 막힌 일을 시험합니다(데이터는 바꾸지 않음).
#   roles.sh rollback  주인을 슈퍼유저로 되돌리고 접속 제한을 풀고 계정을 지웁니다. 서비스 주소를 먼저 되돌린 뒤에만 씁니다.
# 비밀번호는 Railway 공유 변수에서만 받습니다: HOWTOM_APP_DB_PASSWORD GREENBASKET_APP_DB_PASSWORD
#   HOWTOPLAY_APP_DB_PASSWORD PLAY_READER_DB_PASSWORD BACKUP_READER_DB_PASSWORD
set -Eeuo pipefail
: "${DATABASE_URL:?DATABASE_URL(슈퍼유저 주소)이 없습니다}"
log() { echo "[DB 계정] $*"; }
db_url() { local base="${DATABASE_URL%%\?*}" query=""; [ "$base" != "$DATABASE_URL" ] && query="?${DATABASE_URL#*\?}"; echo "${base%/*}/$1$query"; }
role_url() { # role_url 계정 비밀번호 DB
  local base="${DATABASE_URL%%\?*}" query="" scheme rest
  [ "$base" != "$DATABASE_URL" ] && query="?${DATABASE_URL#*\?}"
  scheme="${base%%://*}"; rest="${base#*@}"
  echo "$scheme://$1:$2@${rest%%/*}/$3$query"
}
HOWTOM_DB="${HOWTOM_DB:-howtom}"; SHOP_DB="${SHOP_DB:-greenbasket}"; PLAY_DB="${PLAY_DB:-railway}"
# 계정:DB:비밀번호변수
APPS="howtom_app:$HOWTOM_DB:HOWTOM_APP_DB_PASSWORD greenbasket_app:$SHOP_DB:GREENBASKET_APP_DB_PASSWORD howtoplay_app:$PLAY_DB:HOWTOPLAY_APP_DB_PASSWORD"
ALL_DBS="$HOWTOM_DB $SHOP_DB $PLAY_DB"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -v lock_timeout="'5s'")
sql() { local db="$1"; shift; "${PSQL[@]}" "$(db_url "$db")" "$@"; }

need_pw() { local v="$1"; if [ -z "${!v:-}" ]; then log "멈춤: $v 변수가 없습니다."; exit 1; fi
  [[ "${!v}" =~ ^[A-Za-z0-9]{24,}$ ]] || { log "멈춤: $v는 영문·숫자 24자 이상이어야 합니다."; exit 1; }; }

# 한 DB 안에서 슈퍼유저(지금 접속한 계정)가 가진 사용자 객체를 모두 앱 계정에게 넘기거나(to_app) 되돌립니다(to_admin).
move_owner_sql() { # $1 앱계정 $2 방향
  cat <<SQL
SET lock_timeout = '5s';
DO \$do\$
DECLARE r record; app text := '$1'; dir text := '$2'; src text; dst text;
BEGIN
  IF dir = 'to_app' THEN src := current_user; dst := app; ELSE src := app; dst := current_user; END IF;
  FOR r IN
    SELECT n.nspname, c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE pg_get_userbyid(c.relowner) = src AND c.relkind IN ('r','p','v','m','S','f')
      AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('e','a','i'))
  LOOP
    EXECUTE format('ALTER %s %I.%I OWNER TO %I',
      CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END,
      r.nspname, r.relname, dst);
  END LOOP;
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.prokind FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE pg_get_userbyid(p.proowner) = src AND n.nspname NOT IN ('pg_catalog','information_schema')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER %s %s OWNER TO %I', CASE r.prokind WHEN 'p' THEN 'PROCEDURE' WHEN 'a' THEN 'AGGREGATE' ELSE 'FUNCTION' END, r.sig, dst);
  END LOOP;
  FOR r IN
    SELECT n.nspname, t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE pg_get_userbyid(t.typowner) = src AND t.typtype IN ('e','d','c','r','m') AND n.nspname NOT IN ('pg_catalog','information_schema')
      AND (t.typtype <> 'c' OR (SELECT relkind FROM pg_class WHERE oid = t.typrelid) = 'c')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER TYPE %I.%I OWNER TO %I', r.nspname, r.typname, dst);
  END LOOP;
  FOR r IN SELECT nspname FROM pg_namespace WHERE pg_get_userbyid(nspowner) = src
      AND nspname NOT IN ('pg_catalog','information_schema','public') AND nspname NOT LIKE 'pg_%'
  LOOP
    EXECUTE format('ALTER SCHEMA %I OWNER TO %I', r.nspname, dst);
  END LOOP;
END
\$do\$;
SQL
}

plan() {
  log "계정 목록"
  sql postgres -c "SELECT rolname, rolsuper, rolcanlogin, rolconnlimit FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY 1"
  log "DB 주인과 접속 권한(=c 가 PUBLIC 전체 접속 허용)"
  sql postgres -c "SELECT datname, pg_get_userbyid(datdba) AS owner, datacl FROM pg_database WHERE NOT datistemplate ORDER BY 1"
  for db in $ALL_DBS; do
    log "DB $db: 주인별 객체 수"
    sql "$db" -c "SELECT pg_get_userbyid(c.relowner) AS owner, c.relkind, count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' GROUP BY 1,2 ORDER BY 1,2"
  done
}

apply() {
  local item role db pwvar
  for v in HOWTOM_APP_DB_PASSWORD GREENBASKET_APP_DB_PASSWORD HOWTOPLAY_APP_DB_PASSWORD PLAY_READER_DB_PASSWORD BACKUP_READER_DB_PASSWORD; do need_pw "$v"; done
  log "1/4 계정 만들기(있으면 비밀번호·속성만 맞춤)"
  for role in howtom_app greenbasket_app howtoplay_app play_reader backup_reader; do
    case $role in howtom_app) pwvar=HOWTOM_APP_DB_PASSWORD;; greenbasket_app) pwvar=GREENBASKET_APP_DB_PASSWORD;;
      howtoplay_app) pwvar=HOWTOPLAY_APP_DB_PASSWORD;; play_reader) pwvar=PLAY_READER_DB_PASSWORD;; backup_reader) pwvar=BACKUP_READER_DB_PASSWORD;; esac
    sql postgres -v role="$role" -v pw="${!pwvar}" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN', :'role') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role') \gexec
ALTER ROLE :"role" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 30 PASSWORD :'pw';
SQL
  done
  sql postgres -c "GRANT pg_read_all_data TO backup_reader"
  log "2/4 DB 주인과 객체 주인 옮기기"
  for item in $APPS; do
    IFS=: read -r role db _ <<<"$item"
    sql postgres -c "ALTER DATABASE \"$db\" OWNER TO $role"
    move_owner_sql "$role" to_app | sql "$db"
    log "  $db → $role"
  done
  log "3/4 다른 DB 접속 막기(PUBLIC 접속·임시표 권한 회수, 필요한 계정만 허용)"
  for db in $ALL_DBS postgres; do sql postgres -c "REVOKE CONNECT, TEMPORARY ON DATABASE \"$db\" FROM PUBLIC"; done
  for item in $APPS; do IFS=: read -r role db _ <<<"$item"; sql postgres -c "GRANT CONNECT, TEMPORARY ON DATABASE \"$db\" TO $role"; done
  for db in $ALL_DBS; do sql postgres -c "GRANT CONNECT ON DATABASE \"$db\" TO backup_reader"; done
  log "4/4 유니버스의 HOWTO PLAY 문의 읽기 계정(play_reader): 문의 3종·코치 읽기, 처리 상태·메모만 수정"
  sql postgres -c "GRANT CONNECT ON DATABASE \"$PLAY_DB\" TO play_reader"
  sql "$PLAY_DB" <<'SQL'
GRANT USAGE ON SCHEMA public TO play_reader;
GRANT SELECT ON public.inquiries, public.coaches, public.coach_applications, public.marketing_leads TO play_reader;
GRANT UPDATE (status, admin_note, updated_at) ON public.inquiries TO play_reader;
GRANT UPDATE (status, admin_note) ON public.coach_applications, public.marketing_leads TO play_reader;
SQL
  log "완료. 'roles.sh check'로 확인하세요."
}

expect() { # expect ok|deny 설명 URL SQL
  local want="$1" what="$2" url="$3" q="$4" out
  if out="$(psql -X -q -At -v ON_ERROR_STOP=1 "$url" -c "$q" 2>&1)"; then got=ok; else got=deny; fi
  # 막혀야 하는 일은 권한 오류로 막혔을 때만 통과로 봅니다(문법 오류 등으로 실패한 것은 실패).
  if [ "$want" = deny ] && [ "$got" = deny ] && ! grep -qiE 'permission denied|must be owner|not permitted' <<<"$out"; then got="other-error"; fi
  local tag="됨"; [ "$want" = deny ] && tag="막힘"
  if [ "$got" = "$want" ]; then log "  통과($tag): $what"; else log "  실패: $what (기대 $tag, 실제 $got) ${out:0:160}"; FAILS=$((FAILS+1)); fi
}
check() {
  FAILS=0
  local H="$(role_url howtom_app "$HOWTOM_APP_DB_PASSWORD" "$HOWTOM_DB")" G="$(role_url greenbasket_app "$GREENBASKET_APP_DB_PASSWORD" "$SHOP_DB")"
  local P="$(role_url howtoplay_app "$HOWTOPLAY_APP_DB_PASSWORD" "$PLAY_DB")" R="$(role_url play_reader "$PLAY_READER_DB_PASSWORD" "$PLAY_DB")"
  log "howtom_app"
  expect ok   "howtom 표 읽기" "$H" "SELECT count(*) FROM app_users"
  expect ok   "howtom 표 만들기·지우기(시작 시 스키마 적용)" "$H" "BEGIN; CREATE TABLE IF NOT EXISTS zz_role_check(id int); ALTER TABLE zz_role_check ADD COLUMN IF NOT EXISTS v text; DROP TABLE zz_role_check; COMMIT"
  expect ok   "pgcrypto 확장 있음 확인(IF NOT EXISTS)" "$H" "CREATE EXTENSION IF NOT EXISTS pgcrypto"
  expect deny "자사몰 DB 접속" "$(role_url howtom_app "$HOWTOM_APP_DB_PASSWORD" "$SHOP_DB")" "SELECT 1"
  expect deny "HOWTO PLAY DB 접속" "$(role_url howtom_app "$HOWTOM_APP_DB_PASSWORD" "$PLAY_DB")" "SELECT 1"
  log "greenbasket_app"
  expect ok   "자사몰 표 읽기" "$G" "SELECT count(*) FROM products"
  expect ok   "자사몰 표 만들기·지우기" "$G" "BEGIN; CREATE TABLE IF NOT EXISTS zz_role_check(id serial); DROP TABLE zz_role_check; COMMIT"
  expect ok   "DB 있는지 확인(서버 시작 시 하는 일)" "$G" "SELECT 1 FROM pg_database WHERE datname = '$SHOP_DB'"
  expect deny "새 DB 만들기" "$G" "CREATE DATABASE zz_role_check"
  expect deny "howtom DB 접속" "$(role_url greenbasket_app "$GREENBASKET_APP_DB_PASSWORD" "$HOWTOM_DB")" "SELECT 1"
  log "howtoplay_app"
  expect ok   "HOWTO PLAY 표 읽기" "$P" "SELECT count(*) FROM inquiries"
  expect ok   "HOWTO PLAY 표 만들기·지우기" "$P" "BEGIN; CREATE TABLE IF NOT EXISTS zz_role_check(id int); DROP TABLE zz_role_check; COMMIT"
  expect deny "howtom DB 접속" "$(role_url howtoplay_app "$HOWTOPLAY_APP_DB_PASSWORD" "$HOWTOM_DB")" "SELECT 1"
  log "play_reader"
  expect ok   "문의 읽기" "$R" "SELECT count(*) FROM inquiries; SELECT count(*) FROM coach_applications; SELECT count(*) FROM marketing_leads"
  expect ok   "처리 상태·메모 수정(되돌림)" "$R" "BEGIN; UPDATE inquiries SET status = status, admin_note = admin_note, updated_at = updated_at WHERE false; UPDATE marketing_leads SET status = status WHERE false; ROLLBACK"
  expect deny "다른 칸 수정" "$R" "BEGIN; UPDATE inquiries SET guardian_phone = guardian_phone WHERE false; ROLLBACK"
  expect deny "문의 지우기" "$R" "BEGIN; DELETE FROM inquiries WHERE false; ROLLBACK"
  expect deny "코치 개인정보 표 읽기" "$R" "SELECT count(*) FROM coach_private"
  log "backup_reader"
  for db in $ALL_DBS; do expect ok "$db 덤프" "$(role_url backup_reader "$BACKUP_READER_DB_PASSWORD" "$db")" "SELECT 1"; done
  expect deny "howtom 쓰기" "$(role_url backup_reader "$BACKUP_READER_DB_PASSWORD" "$HOWTOM_DB")" "BEGIN; CREATE TABLE zz_role_check(id int); ROLLBACK"
  if [ "$FAILS" -gt 0 ]; then log "확인 실패 ${FAILS}건"; exit 1; fi
  log "확인 끝: 모두 통과"
}

rollback() {
  local item role db
  log "되돌리기: 객체·DB 주인을 $(sql postgres -At -c 'select current_user')로, 접속 제한 해제, 계정 삭제"
  for item in $APPS; do
    IFS=: read -r role db _ <<<"$item"
    sql postgres -At -c "SELECT 1 FROM pg_roles WHERE rolname='$role'" | grep -q 1 || continue
    move_owner_sql "$role" to_admin | sql "$db"
    sql postgres -c "ALTER DATABASE \"$db\" OWNER TO CURRENT_USER"
  done
  for db in $ALL_DBS postgres; do sql postgres -c "GRANT CONNECT, TEMPORARY ON DATABASE \"$db\" TO PUBLIC"; done
  for role in howtom_app greenbasket_app howtoplay_app play_reader backup_reader; do
    sql postgres -At -c "SELECT 1 FROM pg_roles WHERE rolname='$role'" | grep -q 1 || continue
    for db in $ALL_DBS postgres; do sql "$db" -c "REASSIGN OWNED BY $role TO CURRENT_USER; DROP OWNED BY $role"; done
    sql postgres -c "DROP ROLE $role"
    log "  계정 삭제: $role"
  done
  log "되돌리기 끝"
}

case "${1:-plan}" in plan) plan;; apply) apply;; check) check;; rollback) rollback;; *) echo "사용법: roles.sh plan|apply|check|rollback"; exit 2;; esac
