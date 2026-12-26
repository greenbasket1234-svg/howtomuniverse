-- 002 되돌리기: 시드가 넣고 아무도 고치지 않은 줄만 지웁니다.
DELETE FROM hub.unit_memberships WHERE granted_by = 'seed-002';
