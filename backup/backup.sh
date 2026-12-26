#!/usr/bin/env bash
# DB를 덤프해 저장소에 올립니다. DATABASE_URL의 DB(universe)와 EXTRA_DATABASES의 DB를 하나씩 담습니다.
# 매일 14일치, 일요일(한국시간) 사본은 8주치를 남깁니다. DB마다 새 백업이 확인된 뒤에만 그 DB의 오래된 것을 지우므로,
# 한 DB가 실패해도 다른 DB 백업과 기존 백업은 그대로 남습니다. 하나라도 실패하면 작업은 오류로 끝납니다.
set -Euo pipefail
source "$(dirname "$0")/common.sh"
KEEP_DAILY_DAYS="${KEEP_DAILY_DAYS:-14}"
KEEP_WEEKLY_DAYS="${KEEP_WEEKLY_DAYS:-56}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
stamp="$(TZ=KST-9 date +%Y%m%d-%H%M%S)"
weekly=0
if [ "$(TZ=KST-9 date +%u)" = 7 ] || [ "${FORCE_WEEKLY:-}" = 1 ]; then weekly=1; fi

# 파일 이름의 날짜로 그 라벨의 오래된 백업을 고릅니다. 이름 형식이 다른 파일은 건드리지 않습니다.
prune() {
  local folder="$1" days="$2" label="$3" cutoff files f d
  cutoff="$(TZ=KST-9 date -d "@$(($(date +%s) - days * 86400))" +%Y%m%d)"
  files="$(rclone lsf --files-only "$STORE/$folder" 2>/dev/null)" || return 0
  for f in $files; do
    [[ "$f" =~ ^${label}-([0-9]{8})-[0-9]{6}\.dump$ ]] || continue
    d="${BASH_REMATCH[1]}"
    if [ "$d" -lt "$cutoff" ]; then rclone deletefile "$STORE/$folder/$f" && log "오래된 백업 삭제: $folder/$f"; fi
  done
}

upload() {
  local file="$1" folder="$2" name want got
  name="$(basename "$file")"
  rclone copyto "$file" "$STORE/$folder/$name" || return 1
  want="$(stat -c %s "$file")"
  got="$(rclone lsf --format s "$STORE/$folder/$name")" || return 1
  if [ "$want" != "$got" ]; then log "실패: 올린 파일 크기가 다릅니다 ($folder/$name, $want / $got)."; return 1; fi
}

# DB 하나를 덤프·검사·업로드합니다. 실패하면 1을 돌려주고 그 DB의 오래된 백업은 지우지 않습니다.
backup_one() {
  local label="$1" db="$2" url file tables
  url="$(target_url "$db")"
  file="$work/$label-$stamp.dump"
  log "시작: $label${db:+ (DB $db)}"
  pg_dump --format=custom --no-owner --no-privileges --lock-wait-timeout=60s --file="$file" "$url" || { log "실패: $label 덤프"; return 1; }
  # 파일을 끝까지 읽을 수 있는지, 표가 들어 있는지 확인합니다(빈 표도 표 데이터 항목은 있습니다).
  pg_restore --file=/dev/null "$file" || { log "실패: $label 덤프를 끝까지 읽지 못했습니다"; return 1; }
  tables="$(pg_restore --list "$file" | grep -c ' TABLE DATA ' || true)"
  if [ "$tables" -lt 1 ]; then log "실패: $label 백업에 표 데이터가 없습니다."; return 1; fi
  upload "$file" daily || { log "실패: $label 업로드"; return 1; }
  if [ "$weekly" = 1 ]; then upload "$file" weekly || { log "실패: $label 주간 업로드"; return 1; }; fi
  prune daily "$KEEP_DAILY_DAYS" "$label"
  if [ "$weekly" = 1 ] || rclone lsf "$STORE/weekly" 2>/dev/null | grep -q "^$label-"; then prune weekly "$KEEP_WEEKLY_DAYS" "$label"; fi
  log "완료: $label 표 ${tables}개, $(du -h "$file" | cut -f1), 매일 백업 $(rclone lsf "$STORE/daily" | grep -c "^$label-") 개 보관 중"
  rm -f "$file"
}

failed=()
while IFS=: read -r label db; do
  if [ "$label" = invalid ]; then log "실패: EXTRA_DATABASES 항목 형식이 틀립니다 ($db). \"라벨:DB이름\" 형식이어야 합니다."; failed+=("설정($db)"); continue; fi
  backup_one "$label" "$db" || failed+=("$label")
done < <(backup_targets)

if [ "${#failed[@]}" -gt 0 ]; then log "끝: 실패한 DB ${failed[*]}. 그 DB의 기존 백업은 지우지 않았습니다."; exit 1; fi
log "끝: 모든 DB 백업 완료"
