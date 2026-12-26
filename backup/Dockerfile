# 유니버스 DB 백업 작업. 운영 DB와 같은 이미지(PostgreSQL 18)의 pg_dump를 써서 버전이 어긋나지 않게 합니다.
FROM ghcr.io/rclone/rclone:1.71 AS rclone

FROM ghcr.io/railwayapp-templates/postgres-ssl:18
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY common.sh backup.sh restore.sh drill.sh roles.sh /app/
RUN chmod +x /app/*.sh
ENTRYPOINT []
CMD ["/app/backup.sh"]
