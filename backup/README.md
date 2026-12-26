# 유니버스 DB 백업

매일 새벽 4시(한국시간)에 운영 DB를 `pg_dump`로 떠서 Railway 저장소(버킷)에 올리는 별도 작업입니다.
`DATABASE_URL`의 DB(파일 이름 `universe-…`)와 `EXTRA_DATABASES`에 적은 같은 서버의 DB를 하나씩 담습니다.
예: `EXTRA_DATABASES="greenbasket:greenbasket howtoplay:railway"` → `greenbasket-…`, `howtoplay-…` 파일.
유니버스 서버와 따로 돌아서, 백업이 실패해도 서비스에는 영향이 없습니다.

- 매일 백업 14일, 일요일 백업 8주 보관 (`KEEP_DAILY_DAYS`, `KEEP_WEEKLY_DAYS`)
- 올리기 전에 덤프를 끝까지 읽어 보고, 올린 뒤 크기를 대조합니다. 성공한 뒤에만 오래된 백업을 지웁니다.
- 실패하면 작업이 오류로 끝나 Railway에 실패로 표시됩니다.
- DB마다 따로 확인하고, 한 DB가 실패해도 나머지는 올립니다. 하나라도 실패하면 작업은 실패로 끝나고 그 DB의 오래된 백업은 지우지 않습니다.
- `/data` 볼륨의 파일은 들어가지 않습니다(볼륨은 Railway 볼륨 백업으로 따로 지킵니다).

## Railway 변수 (참조로만 넣고 값을 복사하지 않음)

`DATABASE_URL`은 유니버스 서비스의 값을, `ENDPOINT` `BUCKET` `REGION` `ACCESS_KEY_ID` `SECRET_ACCESS_KEY`는 버킷의 값을 참조합니다.

## 복구

    restore.sh list
    RESTORE_URL=<빈 DB 주소> restore.sh daily/universe-YYYYMMDD-HHMMSS.dump

운영 DB나 테이블이 있는 DB에는 복구하지 않습니다. 새 DB에 복구해 확인한 뒤 유니버스의 `DATABASE_URL`을 바꿉니다.

## Railway 서비스 설정 (DB-backup, 화면에서 직접 설정)

Root Directory `/backup`, Dockerfile `Dockerfile`, Cron `0 19 * * *`(UTC, 한국시간 새벽 4시), 재시작 정책 `NEVER`, Watch Paths `/backup/**`.

## 복구 연습 (drill.sh)

운영과 다른 연습용 Postgres에 라벨마다 최근 백업을 복구하고, 표별 줄 수를 지금 운영 DB와 나란히 보여 줍니다.

    DRILL_URL=<연습용 Postgres 주소> drill.sh

## 서비스별 DB 계정 (roles.sh)

슈퍼유저 주소로 실행합니다. `plan`(보기만) → `apply`(계정 만들기·주인 옮기기·다른 DB 접속 막기) → `check`(계정마다 되는 일·막힌 일 시험).
`rollback`은 서비스 주소를 먼저 슈퍼유저로 되돌린 뒤에만 씁니다.

| 계정 | DB | 쓰는 서비스 |
|---|---|---|
| howtom_app | howtom | 유니버스, 콘텐츠제작소, 홈페이지, 하우투카 |
| greenbasket_app | greenbasket | 그린바스켓 자사몰 |
| howtoplay_app | railway | Howto-play |
| play_reader | railway (문의 3종·코치 읽기, 상태·메모만 수정) | 유니버스의 HOWTO PLAY 문의 화면 |
| backup_reader | 세 DB 읽기 전용 | DB-backup |

비밀번호는 Railway 공유 변수(`HOWTOM_APP_DB_PASSWORD` 등)에 `${{secret(...)}}`로 만들고, 서비스 주소는 그 변수를 참조로만 씁니다.
