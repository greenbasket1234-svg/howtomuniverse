-- 004_finance 되돌리기: 원장·월 마감·가져오기 기록 표를 지웁니다. 원본(정산·지출요청)은 그대로라 다시 가져오면 초안은 되살아나지만,
-- 확정·마감·수동 입력 줄은 사라집니다. 먼저 백업을 받아 두세요.
DROP TABLE IF EXISTS hub.finance_sheet_links;
DROP TABLE IF EXISTS hub.finance_sync_runs;
DROP TABLE IF EXISTS hub.finance_periods;
DROP TABLE IF EXISTS hub.finance_entries;
DROP FUNCTION IF EXISTS hub.finance_entries_guard();
DROP FUNCTION IF EXISTS hub.finance_entries_no_truncate();
