-- 005_dashboard 되돌리기: 매일 기록과 실행 기록 표를 지웁니다(원본 데이터는 그대로라 다음 실행부터 다시 쌓여요).
DROP TABLE IF EXISTS hub.job_runs;
DROP TABLE IF EXISTS hub.metric_snapshots;
