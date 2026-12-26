#!/usr/bin/env bash
# 복구 연습: 라벨마다 가장 최근 매일 백업을 "연습용 서버"의 새 DB(drill_<라벨>)에 복구하고,
# 표 개수와 표별 줄 수를 지금 운영 DB와 나란히 보여 줍니다. 운영 DB에는 읽기만 합니다.
#   DRILL_URL=<연습용 Postgres 슈퍼유저 주소> drill.sh            최근 백업으로 연습
#   DRILL_URL=... drill.sh daily/greenbasket-YYYYMMDD-HHMMSS.dump  파일 하나만
# 연습용 서버는 운영과 다른 서버여야 합니다. 끝나면 drill_ DB는 지웁니다(KEEP_DRILL=1이면 남김).
set -Euo pipefail
source "$(dirname "$0")/common.sh"
: "${DRILL_URL:?DRILL_URL(연습용 Postgres 주소)이 없습니다}"
host_of() { local r="${1#*@}"; echo "${r%%/*}"; }
if [ "$(host_of "$DRILL_URL")" = "$(host_of "$DATABASE_URL")" ]; then log "멈춤: 연습용 서버가 운영 서버와 같습니다."; exit 1; fi
drill_db_url() { local base="${DRILL_URL%%\?*}" query=""; [ "$base" != "$DRILL_URL" ] && query="?${DRILL_URL#*\?}"; echo "${base%/*}/$1$query"; }
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
COUNT_SQL="SELECT format('SELECT %L AS t, count(*) FROM %I.%I', schemaname||'.'||relname, schemaname, relname) FROM pg_stat_user_tables ORDER BY schemaname, relname"
# 표마다 "스키마.이름|줄수"
counts() { local q; q="$(psql -X -At "$1" -c "$COUNT_SQL")"; [ -z "$q" ] && return 0; psql -X -At -F '|' "$1" <<<"$(sed 's/$/;/' <<<"$q")"; }

fails=0
drill_one() { # 라벨 DB이름 파일키
  local label="$1" db="$2" key="$3" target live started took diff
  target="drill_$label"
  log "연습: $label ← $key"
  psql -X -q -v ON_ERROR_STOP=1 "$DRILL_URL" -c "DROP DATABASE IF EXISTS $target" -c "CREATE DATABASE $target" || return 1
  rclone copyto "$STORE/$key" "$work/db.dump" || return 1
  started=$(date +%s)
  pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$(drill_db_url "$target")" "$work/db.dump" || { log "실패: $label 복구 중 오류"; return 1; }
  took=$(( $(date +%s) - started ))
  counts "$(drill_db_url "$target")" | sort > "$work/restored"
  counts "$(target_url "$db")" | sort > "$work/live"
  log "  복구 ${took}초, 표 $(wc -l < "$work/restored")개 (지금 운영 $(wc -l < "$work/live")개)"
  if [ "$(cut -d'|' -f1 "$work/restored")" != "$(cut -d'|' -f1 "$work/live")" ]; then log "  표 목록이 다릅니다(백업 뒤 새로 생긴 표일 수 있음):"; diff <(cut -d'|' -f1 "$work/restored") <(cut -d'|' -f1 "$work/live") | sed 's/^/    /'; fi
  join -t'|' -a1 -e '-' -o 0,1.2,2.2 "$work/restored" "$work/live" | awk -F'|' '$2!=$3 {printf "    %s: 백업 %s줄 / 지금 %s줄\n",$1,$2,$3}' > "$work/diff"
  if [ -s "$work/diff" ]; then log "  줄 수가 다른 표(백업 시각 이후 바뀐 만큼 다를 수 있음):"; cat "$work/diff"; else log "  모든 표 줄 수가 지금 운영과 같습니다."; fi
  log "  줄 수 합계: 백업 $(awk -F'|' '{s+=$2} END{print s+0}' "$work/restored") / 지금 $(awk -F'|' '{s+=$2} END{print s+0}' "$work/live")"
  [ "${KEEP_DRILL:-}" = 1 ] || psql -X -q "$DRILL_URL" -c "DROP DATABASE IF EXISTS $target"
}

if [ -n "${1:-}" ]; then
  f="$(basename "$1")"; label="${f%%-*}"; db=""
  while IFS=: read -r l d; do [ "$l" = "$label" ] && db="$d"; done < <(backup_targets)
  drill_one "$label" "$db" "$1" || fails=$((fails+1))
else
  while IFS=: read -r label db; do
    [ "$label" = invalid ] && { log "건너뜀: EXTRA_DATABASES 항목 형식 오류 ($db)"; fails=$((fails+1)); continue; }
    key="$(rclone lsf --files-only "$STORE/daily" | grep -E "^$label-[0-9]{8}-[0-9]{6}\.dump$" | sort | tail -1)"
    if [ -z "$key" ]; then log "건너뜀: $label 백업이 아직 없습니다."; fails=$((fails+1)); continue; fi
    drill_one "$label" "$db" "daily/$key" || fails=$((fails+1))
  done < <(backup_targets)
fi
if [ "$fails" -gt 0 ]; then log "복구 연습 끝: 실패 ${fails}건"; exit 1; fi
log "복구 연습 끝: 모두 복구됨"
