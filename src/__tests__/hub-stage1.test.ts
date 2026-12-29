// 1단계 통합 로그인·조직·권한(lib/hub/*)의 순수 함수 시험
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCodeRequest, clientSecretMatches, isAllowedRedirectUri, pkceChallengeOf, pkceMatches, redirectWithCode, serviceClientsFromEnv, sha256Hex, ssoUserPayload } from '../../lib/hub/sso.mjs';
import { auditFromLog, buildAuditQuery } from '../../lib/hub/audit.mjs';
import { diffUnitGrants, normalizeUnitGrants } from '../../lib/hub/routes.mjs';
import { listHubMigrations, planHubMigrations } from '../../lib/hub/migrate.mjs';
import { readSsoParams } from '../control/hubApi';

const verifier = 'v'.repeat(50);
const challenge = pkceChallengeOf(verifier);
const secret = 's'.repeat(40);
const client = { client_id: 'studio', name: '콘텐츠제작소', secret_hash: sha256Hex(secret), redirect_uris: ['https://studio.howtom.co.kr/sso/callback'], disabled_at: null };
const good = { client_id: 'studio', redirect_uri: 'https://studio.howtom.co.kr/sso/callback', state: 'abc_123', code_challenge: challenge, code_challenge_method: 'S256' };

describe('SSO 요청 확인', () => {
  it('등록된 서비스·주소·PKCE면 통과', () => {
    expect(checkCodeRequest(good, client)).toMatchObject({ ok: true, redirectUri: good.redirect_uri });
  });
  it('돌아갈 주소가 다르면 거절(다른 곳으로 코드가 새지 않게)', () => {
    expect(checkCodeRequest({ ...good, redirect_uri: 'https://studio.howtom.co.kr/sso/callback/evil' }, client).error).toBeTruthy();
    expect(checkCodeRequest({ ...good, redirect_uri: 'https://evil.example/cb' }, client).error).toBeTruthy();
  });
  it('준비 안 된 서비스, 다른 서비스 id, plain PKCE, 이상한 state는 거절', () => {
    expect(checkCodeRequest(good, { ...client, disabled_at: '2026-01-01' }).error).toMatch(/준비/);
    expect(checkCodeRequest(good, { ...client, secret_hash: null }).error).toMatch(/준비/);
    expect(checkCodeRequest({ ...good, client_id: 'gb' }, client).error).toBeTruthy();
    expect(checkCodeRequest({ ...good, code_challenge_method: 'plain' }, client).error).toBeTruthy();
    expect(checkCodeRequest({ ...good, state: 'a b<' }, client).error).toBeTruthy();
    expect(checkCodeRequest(good, null).error).toBeTruthy();
  });
  it('PKCE와 비밀값 비교', () => {
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches('w'.repeat(50), challenge)).toBe(false);
    expect(pkceMatches('short', challenge)).toBe(false);
    expect(clientSecretMatches(secret, client.secret_hash)).toBe(true);
    expect(clientSecretMatches('x'.repeat(40), client.secret_hash)).toBe(false);
    expect(clientSecretMatches(secret, null)).toBe(false);
  });
  it('돌아갈 주소 규칙: https 또는 내 컴퓨터 http만', () => {
    expect(isAllowedRedirectUri('https://studio.howtom.co.kr/sso/callback')).toBe(true);
    expect(isAllowedRedirectUri('http://127.0.0.1:4100/sso/callback')).toBe(true);
    expect(isAllowedRedirectUri('http://studio.howtom.co.kr/sso/callback')).toBe(false);
    expect(isAllowedRedirectUri('https://u:p@studio.howtom.co.kr/x')).toBe(false);
    expect(isAllowedRedirectUri('https://studio.howtom.co.kr/x#frag')).toBe(false);
    expect(isAllowedRedirectUri('javascript:alert(1)')).toBe(false);
  });
  it('코드는 등록 주소에 code·state만 붙여 돌려보냄', () => {
    const u = new URL(redirectWithCode('https://studio.howtom.co.kr/sso/callback', { code: 'C', state: 'S' }));
    expect(u.origin + u.pathname).toBe('https://studio.howtom.co.kr/sso/callback');
    expect(u.searchParams.get('code')).toBe('C'); expect(u.searchParams.get('state')).toBe('S');
  });
  it('서비스 등록은 비밀값이 32자 이상일 때만 켜짐', () => {
    const [studio, gb] = serviceClientsFromEnv({ HUB_CLIENT_STUDIO_SECRET: secret, HUB_CLIENT_GB_SECRET: 'short' });
    expect(studio).toMatchObject({ clientId: 'studio', enabled: true, redirectUris: ['https://studio.howtom.co.kr/sso/callback'] });
    expect(studio.secretHash).toBe(sha256Hex(secret));
    expect(gb.enabled).toBe(false);
    expect(gb.secretHash).toBeNull();
    const [s2] = serviceClientsFromEnv({ HUB_CLIENT_STUDIO_SECRET: secret, HUB_CLIENT_STUDIO_REDIRECT_URIS: 'http://evil.example/cb, https://a.example/cb' });
    expect(s2.redirectUris).toEqual(['https://a.example/cb']);
  });
  it('사용자 정보에는 비밀번호 같은 값이 없음', () => {
    const p = ssoUserPayload({ id: 'u1', email: 'a@b.c', name: '홍', isOwner: false, password_hash: 'x' }, { code: 'studio', role: 'member' }, 100);
    expect(p).toEqual({ sub: 'u1', email: 'a@b.c', name: '홍', is_owner: false, is_advertiser: false, unit: 'studio', role: 'member', auth_time: 100 });
    expect(ssoUserPayload({ id: 'u2', isAdvertiserAccount: true }, { code: 'studio', role: 'member' }, 1).is_advertiser).toBe(true);
    expect(serviceClientsFromEnv({}).map(c => [c.clientId, c.advertisers])).toEqual([['studio', true], ['gb', false]]);
    expect(ssoUserPayload({ id: 'owner', isOwner: true }, { code: 'gb', role: 'admin' }, 1).sub).toBe('owner');
  });
  it('/sso/authorize 주소에서 필요한 값만 읽음', () => {
    expect(readSsoParams('?client_id=studio&redirect_uri=x&state=s&code_challenge=c&extra=1')).toEqual({ client_id: 'studio', redirect_uri: 'x', state: 's', code_challenge: 'c' });
    expect(readSsoParams('?client_id=studio')).toBeNull();
  });
});

describe('감사 기록', () => {
  it('로그인·권한 관련 기록만 옮기고 비밀값 이름은 거름', () => {
    expect(auditFromLog({ action: 'rentcar_lead_created' })).toBeNull();
    const ev = auditFromLog({ action: 'user_roles_changed', targetUserId: 'u1', actorId: 'owner', actorName: '대표', before: ['a'], after: ['b'], token: 'T', email: 'x@y' });
    expect(ev).toMatchObject({ action: 'user_roles_changed', actorKey: 'owner', targetId: 'u1', before: ['a'], after: ['b'] });
    expect(ev.meta.token).toBeUndefined();
    expect(auditFromLog({ action: 'login_failed', email: 'who@x', ip: '1.2.3.4' })).toMatchObject({ targetId: 'who@x', ip: '1.2.3.4' });
    expect(auditFromLog({ action: 'role_updated', roleId: 'r1' }).targetId).toBe('r1');
  });
  it('조회는 숫자 id 순서(글자 순서가 아님)·조건 검증', () => {
    const q = buildAuditQuery({ beforeId: '120', action: 'sso_login', limit: 9999 });
    expect(q.sql).toContain('ORDER BY hub.audit_events.id DESC');
    expect(q.params).toEqual(['120', 'sso_login', 500]);
    expect(buildAuditQuery({ beforeId: "1; drop", action: 'DROP TABLE' }).params).toEqual([100]);
  });
});

describe('사업 권한 변경', () => {
  it('없는 사업·역할은 거절, 같은 사업은 하나로', () => {
    expect(normalizeUnitGrants([{ code: 'zzz' }], ['ad']).error).toBeTruthy();
    expect(normalizeUnitGrants([{ code: 'ad', role: 'owner' }], ['ad']).error).toBeTruthy();
    expect(normalizeUnitGrants('x', ['ad']).error).toBeTruthy();
    expect(normalizeUnitGrants([{ code: 'studio' }, { code: 'ad', role: 'viewer' }, { code: 'studio', role: 'admin' }], ['ad', 'studio']).grants)
      .toEqual([{ code: 'ad', role: 'viewer' }, { code: 'studio', role: 'admin' }]);
  });
  it('전·후 차이', () => {
    const d = diffUnitGrants([{ code: 'ad', role: 'member' }, { code: 'car', role: 'member' }], [{ code: 'ad', role: 'admin' }, { code: 'gb', role: 'member' }]);
    expect(d.added).toEqual([{ code: 'gb', role: 'member' }]);
    expect(d.removed).toEqual([{ code: 'car', role: 'member' }]);
    expect(d.changed).toEqual([{ code: 'ad', from: 'member', to: 'admin' }]);
    expect(diffUnitGrants([{ code: 'ad', role: 'member' }], [{ code: 'ad', role: 'member' }]).same).toBe(true);
  });
});

describe('hub 마이그레이션 파일', () => {
  const dir = path.resolve(__dirname, '../../db/hub');
  const files = listHubMigrations(dir);
  it('번호 순서, 모두 되돌리기 파일이 있음', () => {
    expect(files.map((f: { version: string }) => f.version)).toEqual(['001', '002', '003', '004', '005', '006', '007', '008', '009', '010', '011', '012', '013', '014']);
    expect(files.every((f: { downSql: string | null }) => Boolean(f.downSql))).toBe(true);
  });
  it('001은 기존 public 표를 바꾸지 않음(hub 스키마만 만듦)', () => {
    const sql = files[0].text as string;
    expect(sql).not.toMatch(/ALTER\s+TABLE\s+(public\.)?(app_users|app_memberships|app_roles)/i);
    expect(sql).not.toMatch(/DROP\s+TABLE\s+(?!IF EXISTS hub\.)/i);
    for (const t of sql.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_.]+)/g)) expect(t[1].startsWith('hub.')).toBe(true);
  });
  it('적용한 파일 내용이 바뀌면 멈춤', () => {
    const applied = [{ version: '001', name: files[0].name, checksum: files[0].checksum }];
    expect(planHubMigrations(files, applied)).toMatchObject({ problems: [] });
    expect(planHubMigrations(files, applied).pending.map((f: { version: string }) => f.version)).toEqual(['002', '003', '004', '005', '006', '007', '008', '009', '010', '011', '012', '013', '014']);
    expect(planHubMigrations(files, [{ ...applied[0], checksum: 'other' }]).problems.length).toBe(1);
    expect(planHubMigrations(files, [...applied, { version: '099', name: 'gone', checksum: 'x' }]).problems.length).toBe(1);
  });
});
