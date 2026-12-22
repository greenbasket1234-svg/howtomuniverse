#!/usr/bin/env bash
# DB 전체를 덤프해 저장소에 올립니다. 매일 14일치, 일요일(한국시간) 사본은 8주치를 남깁니다.
# 새 백업이 확인된 뒤에만 오래된 것을 지우므로, 실패가 이어져도 기존 백업은 남습니다.
set -Eeuo pipefail
source "$(dirname "$0")/common.sh"
KEEP_DAILY_DAYS="${KEEP_DAILY_DAYS:-14}"
KEEP_WEEKLY_DAYS="${KEEP_WEEKLY_DAYS:-56}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
trap 'log "실패 (줄 $LINENO). 기존 백업은 지우지 않았습니다."' ERR

name="universe-$(TZ=KST-9 date +%Y%m%d-%H%M%S).dump"
file="$work/$name"
log "시작: $name"
pg_dump --format=custom --no-owner --no-privileges --lock-wait-timeout=60s --file="$file" "$DATABASE_URL"

# 파일을 끝까지 읽을 수 있는지, 테이블 데이터가 들어 있는지 확인합니다.
pg_restore --file=/dev/null "$file"
tables="$(pg_restore --list "$file" | grep -c ' TABLE DATA ' || true)"
if [ "$tables" -lt 1 ]; then log "실패: 백업에 테이블 데이터가 없습니다."; exit 1; fi

upload() {
  rclone copyto "$file" "$STORE/$1/$name"
  local want got
  want="$(stat -c %s "$file")"
  got="$(rclone lsf --format s "$STORE/$1/$name")"
  if [ "$want" != "$got" ]; then log "실패: 올린 파일 크기가 다릅니다 ($1, $want / $got)."; exit 1; fi
}
upload daily
if [ "$(TZ=KST-9 date +%u)" = 7 ] || [ "${FORCE_WEEKLY:-}" = 1 ]; then upload weekly; fi

# 파일 이름의 날짜로 오래된 백업을 고릅니다. 이름 형식이 다른 파일은 건드리지 않습니다.
prune() {
  local cutoff files f d
  cutoff="$(TZ=KST-9 date -d "@$(($(date +%s) - $2 * 86400))" +%Y%m%d)"
  files="$(rclone lsf --files-only "$STORE/$1")"
  for f in $files; do
    [[ "$f" =~ ^universe-([0-9]{8})-[0-9]{6}\.dump$ ]] || continue
    d="${BASH_REMATCH[1]}"
    if [ "$d" -lt "$cutoff" ]; then rclone deletefile "$STORE/$1/$f"; log "오래된 백업 삭제: $1/$f"; fi
  done
}
prune daily "$KEEP_DAILY_DAYS"
if rclone lsf "$STORE/weekly" 2>/dev/null | grep -q .; then prune weekly "$KEEP_WEEKLY_DAYS"; fi
log "완료: 테이블 ${tables}개, $(du -h "$file" | cut -f1), 매일 백업 $(rclone lsf "$STORE/daily" | wc -l)개 보관 중"
