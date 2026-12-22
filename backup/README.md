# 유니버스 DB 백업

매일 새벽 4시(한국시간)에 운영 DB 전체를 `pg_dump`로 떠서 Railway 저장소(버킷)에 올리는 별도 작업입니다.
유니버스 서버와 따로 돌아서, 백업이 실패해도 서비스에는 영향이 없습니다.

- 매일 백업 14일, 일요일 백업 8주 보관 (`KEEP_DAILY_DAYS`, `KEEP_WEEKLY_DAYS`)
- 올리기 전에 덤프를 끝까지 읽어 보고, 올린 뒤 크기를 대조합니다. 성공한 뒤에만 오래된 백업을 지웁니다.
- 실패하면 작업이 오류로 끝나 Railway에 실패로 표시됩니다.
- `DATABASE_URL`의 DB 하나만 담습니다. `/data` 볼륨의 파일은 들어가지 않습니다.

## Railway 변수 (참조로만 넣고 값을 복사하지 않음)

`DATABASE_URL`은 유니버스 서비스의 값을, `ENDPOINT` `BUCKET` `REGION` `ACCESS_KEY_ID` `SECRET_ACCESS_KEY`는 버킷의 값을 참조합니다.

## 복구

    restore.sh list
    RESTORE_URL=<빈 DB 주소> restore.sh daily/universe-YYYYMMDD-HHMMSS.dump

운영 DB나 테이블이 있는 DB에는 복구하지 않습니다. 새 DB에 복구해 확인한 뒤 유니버스의 `DATABASE_URL`을 바꿉니다.

## Railway 서비스 설정 (DB-backup, 화면에서 직접 설정)

Root Directory `/backup`, Dockerfile `Dockerfile`, Cron `0 19 * * *`(UTC, 한국시간 새벽 4시), 재시작 정책 `NEVER`, Watch Paths `/backup/**`.
