#!/usr/bin/env bash
# 백업을 "빈" DB에 복구합니다. 운영 DB를 덮어쓰지 않도록 대상 주소(RESTORE_URL)를 따로 받고,
# 대상에 테이블이 하나라도 있으면 멈춥니다.
#   목록: restore.sh list
#   복구: RESTORE_URL=postgres://... restore.sh daily/universe-YYYYMMDD-HHMMSS.dump
set -euo pipefail
source "$(dirname "$0")/common.sh"
if [ "${1:-list}" = list ]; then rclone lsf -R --files-only --format tsp "$STORE" | sort; exit 0; fi
: "${RESTORE_URL:?RESTORE_URL(복구할 빈 DB 주소)이 없습니다}"
if [ "$RESTORE_URL" = "$DATABASE_URL" ]; then log "멈춤: 운영 DB에는 바로 복구할 수 없습니다."; exit 1; fi
count="$(psql "$RESTORE_URL" -Atc "select count(*) from pg_stat_user_tables")"
if [ "$count" != 0 ]; then log "멈춤: 대상 DB에 테이블이 ${count}개 있습니다. 빈 DB를 지정하세요."; exit 1; fi
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
rclone copyto "$STORE/$1" "$work/db.dump"
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$RESTORE_URL" "$work/db.dump"
log "복구 완료: $1"
