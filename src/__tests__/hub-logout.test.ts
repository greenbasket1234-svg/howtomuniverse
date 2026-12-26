import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sessionClaims } from '../../lib/sessionPolicy.mjs';
import { auditTargetLabel } from '../control/HubOrgPages';

describe('로그인 번호(sid)', () => {
  it('새 로그인마다 새 번호, 연장하면 같은 번호를 이어 감', () => {
    const a = sessionClaims({ sub: 'u1', email: 'a@x' }, 1000, 1800);
    const b = sessionClaims({ sub: 'u1', email: 'a@x' }, 1000, 1800);
    expect(typeof a.sid).toBe('string');
    expect(a.sid.length).toBeGreaterThanOrEqual(20);
    expect(a.sid).not.toBe(b.sid);
    const refreshed = sessionClaims({ sub: 'u1', email: 'a@x', sid: a.sid }, 1500, 1800, a.auth_time);
    expect(refreshed.sid).toBe(a.sid);
    expect(refreshed.auth_time).toBe(1000);
  });
});

describe('003 마이그레이션', () => {
  const dir = path.resolve(__dirname, '../../db/hub');
  it('기존 표는 지우거나 바꾸지 않고 더하기만 함', () => {
    const sql = fs.readFileSync(path.join(dir, '003_session_end.sql'), 'utf8');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS hub\.ended_sessions/);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS hub_sid/);
    expect(sql).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE)\b/i);
    expect(sql).not.toMatch(/public\./);
  });
});

describe('감사 기록 대상 칸', () => {
  const depts = [{ id: 'd1', name: '지원실' }];
  it('부서 기록은 부서 이름, 대표는 대표로', () => {
    expect(auditTargetLabel({ target_type: 'department', target_id: 'd1', meta: {} }, depts)).toBe('지원실');
    expect(auditTargetLabel({ target_type: 'department', target_id: 'gone', meta: {} }, depts)).toBe('(지운 부서)');
    expect(auditTargetLabel({ target_type: 'user', target_id: 'owner', meta: {} }, depts)).toBe('대표(비상 계정)');
    expect(auditTargetLabel({ target_type: 'user', target_id: 'u1', meta: { name: '조한나' } }, depts)).toBe('조한나');
    expect(auditTargetLabel({ target_type: 'user', target_id: null, meta: {} }, depts)).toBe('-');
  });
});
