#!/usr/bin/env bash
# 백업·복구·DB 계정 작업이 함께 쓰는 설정. 비밀값은 Railway 환경변수로만 받습니다.
: "${DATABASE_URL:?DATABASE_URL이 없습니다}"
: "${BUCKET:?BUCKET이 없습니다}" "${ENDPOINT:?ENDPOINT가 없습니다}"
: "${ACCESS_KEY_ID:?ACCESS_KEY_ID가 없습니다}" "${SECRET_ACCESS_KEY:?SECRET_ACCESS_KEY가 없습니다}"
export RCLONE_CONFIG=""
export RCLONE_CONFIG_STORE_TYPE="${STORE_TYPE:-s3}"
export RCLONE_CONFIG_STORE_PROVIDER=Other
export RCLONE_CONFIG_STORE_ENDPOINT="$ENDPOINT"
export RCLONE_CONFIG_STORE_REGION="${REGION:-auto}"
export RCLONE_CONFIG_STORE_ACCESS_KEY_ID="$ACCESS_KEY_ID"
export RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY="$SECRET_ACCESS_KEY"
export RCLONE_CONFIG_STORE_FORCE_PATH_STYLE="${FORCE_PATH_STYLE:-false}"
export RCLONE_CONFIG_STORE_NO_CHECK_BUCKET=true
STORE="store:$BUCKET/universe-db"
log() { echo "[DB 백업] $*"; }

# 같은 서버의 다른 DB 주소: DATABASE_URL에서 DB 이름 부분만 바꿉니다(주소 뒤 ?옵션은 그대로).
db_url() {
  local base="${DATABASE_URL%%\?*}" query=""
  [ "$base" != "$DATABASE_URL" ] && query="?${DATABASE_URL#*\?}"
  echo "${base%/*}/$1$query"
}

# 백업할 DB 목록 "라벨:DB이름". 첫 줄은 DATABASE_URL의 DB(라벨 universe, 예전 파일 이름 그대로).
# EXTRA_DATABASES="greenbasket:greenbasket howtoplay:railway" 처럼 같은 서버의 DB를 더합니다.
backup_targets() {
  echo "universe:"
  local item
  for item in ${EXTRA_DATABASES:-}; do
    # 형식이 틀린 항목은 "invalid:" 줄로 넘겨, 받는 쪽에서 실패로 셉니다(조용히 빠지지 않게).
    [[ "$item" =~ ^[a-z][a-z0-9_]{1,30}:[a-z][a-z0-9_]{1,40}$ ]] || { echo "invalid:${item//[^A-Za-z0-9_.-]/?}"; continue; }
    echo "$item"
  done
}
target_url() { if [ -z "$1" ]; then echo "$DATABASE_URL"; else db_url "$1"; fi; }
