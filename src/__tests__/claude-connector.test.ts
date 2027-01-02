import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import {
  CONNECTOR_API_PATHS, CONNECTOR_WRITE_PATHS, CONNECTOR_REDIRECT_URIS, CONNECTOR_TABLE_SQL, CONNECTOR_TOOLS, authorizeRedirect, changeOf, checkAuthorizeRequest, connectorLoginPage, connectorMetadata,
  handleMcpMessage, metricsOf, pkceMatches, previousPeriod, registerConnectorClient, resolvePeriod, runConnectorTool, sameResource,
} from '../../lib/claudeConnector.mjs';

const SECRET = 's';
const ORIGIN = 'https://app.howtom.co.kr';
const CB = CONNECTOR_REDIRECT_URIS[0];
const TODAY = '2026-12-24'; // 목요일
const verifier = 'v'.repeat(43);
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const clientId = () => registerConnectorClient({ redirect_uris: [CB] }, SECRET).client!.client_id;
const query = (over: Record<string, string> = {}) => new URLSearchParams({
  response_type: 'code', client_id: clientId(), redirect_uri: CB, state: 'x', code_challenge: challenge, code_challenge_method: 'S256', resource: `${ORIGIN}/mcp`, scope: 'universe.read offline_access', ...over,
});

describe('Claude 연결 로그인 절차', () => {
  it('Claude 주소로만 등록되고, 등록 값은 위조할 수 없음', () => {
    expect(registerConnectorClient({ redirect_uris: ['https://evil.com/cb'] }, SECRET).error).toBe('invalid_redirect_uri');
    expect(registerConnectorClient({ redirect_uris: [CB, 'https://evil.com/cb'] }, SECRET).error).toBe('invalid_redirect_uri');
    expect(registerConnectorClient(null, SECRET).error).toBe('invalid_redirect_uri');
    expect(checkAuthorizeRequest(query(), ORIGIN, SECRET).error).toBeUndefined();
    expect(checkAuthorizeRequest(query(), ORIGIN, 'other').fatal).toBeTruthy();
    expect(checkAuthorizeRequest(query({ redirect_uri: 'https://evil.com/cb' }), ORIGIN, SECRET).fatal).toBeTruthy();
  });
  it('PKCE S256과 이 서버용 요청만 받음', () => {
    expect(checkAuthorizeRequest(query({ code_challenge_method: 'plain' }), ORIGIN, SECRET).error).toBe('invalid_request');
    expect(checkAuthorizeRequest(query({ resource: 'https://other.com/mcp' }), ORIGIN, SECRET).error).toBe('invalid_target');
    expect(checkAuthorizeRequest(query({ scope: 'universe.write' }), ORIGIN, SECRET).error).toBe('invalid_scope');
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches('w'.repeat(43), challenge)).toBe(false);
    expect(sameResource(`${ORIGIN}/mcp/`, ORIGIN)).toBe(true);
  });
  it('돌아가는 주소에 state와 iss를 붙이고, 화면에 넣는 값은 이스케이프함', () => {
    const { request } = checkAuthorizeRequest(query({ state: '"><script>' }), ORIGIN, SECRET);
    const u = new URL(authorizeRedirect(request!, ORIGIN, { code: 'c' }));
    expect([u.searchParams.get('code'), u.searchParams.get('state'), u.searchParams.get('iss')]).toEqual(['c', '"><script>', ORIGIN]);
    expect(connectorLoginPage({ request, email: '"><script>' } as never)).not.toContain('<script>');
  });
  it('안내 문서의 resource는 커넥터 주소와 같음', () => {
    expect(connectorMetadata(ORIGIN, '/.well-known/oauth-protected-resource/mcp')).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });
    expect(connectorMetadata(ORIGIN, '/.well-known/openid-configuration')).toBeNull();
  });
  it('schema.sql과 테이블 정의가 같음', () => {
    expect(readFileSync('db/schema.sql', 'utf8')).toContain(CONNECTOR_TABLE_SQL);
  });
});

describe('기간과 계산', () => {
  it('한국 날짜, 월요일 시작', () => {
    const p = (period: string) => { const r = resolvePeriod({ period }, TODAY); return [r.from, r.to]; };
    expect(p('this_week')).toEqual(['2026-12-21', '2026-12-24']);
    expect(p('last_week')).toEqual(['2026-12-14', '2026-12-20']);
    expect(p('last_7_days')).toEqual(['2026-12-17', '2026-12-23']);
    expect(p('last_month')).toEqual(['2026-11-01', '2026-11-30']);
    expect(previousPeriod(resolvePeriod({ period: 'this_week' }, TODAY))).toEqual({ from: '2026-12-17', to: '2026-12-20', days: 4 });
    expect(() => resolvePeriod({ from: '2026-01-01', to: '2026-12-01' }, TODAY)).toThrow();
    expect(() => resolvePeriod({ from: '2026-12-01' }, TODAY)).toThrow();
  });
  it('나눌 값이 없으면 단가를 0이 아니라 null로 둠', () => {
    expect(metricsOf({ spend: 1000, clicks: 10, impressions: 100 })).toMatchObject({ cpc: 100, ctr: 10, db_cpa: null, roas: 0 });
    expect(changeOf(metricsOf({ spend: 1500, dbCount: 1 }), metricsOf({ spend: 1000, dbCount: 1 }))).toMatchObject({ db_cpa: 50, revenue: null });
  });
});

describe('조회 도구', () => {
  const calls: string[] = [];
  const callApi = async (url: string) => {
    calls.push(url);
    if (url === '/api/advertisers') return { status: 200, body: [{ id: 'a1', name: '알파', business_reg_no: '123', phone: '010', accounts: [] }] };
    return { status: 200, body: { rows: [{ channel: 'naver', campaignName: '가', spend: 10 }, { channel: 'naver', campaignName: '나', spend: 30 }] } };
  };
  const run = (name: string, args?: unknown) => runConnectorTool(name, args, { callApi, today: TODAY });

  it('쓰기는 기획안 저장·수정과 클로드 초안 저장뿐이고, 성과 도구는 정해진 API만 읽음', async () => {
    expect(CONNECTOR_TOOLS.filter(t => !t.annotations.readOnlyHint).map(t => t.name)).toEqual(['create_ad_plan', 'update_ad_plan', 'save_report_insights', 'save_ad_copy']);
    expect(CONNECTOR_TOOLS.some(t => t.annotations.destructiveHint || /publish|delete|remove/.test(t.name))).toBe(false);
    const canWrite = (m: string, p: string) => CONNECTOR_WRITE_PATHS.some(([method, re]) => method === m && (re as RegExp).test(p));
    const id = '11111111-1111-1111-1111-111111111111';
    expect([canWrite('POST', '/api/ad-plans'), canWrite('PUT', `/api/ad-plans/${id}`)]).toEqual([true, true]);
    expect([canWrite('POST', `/api/ad-plans/${id}/publish`), canWrite('DELETE', `/api/ad-plans/${id}`), canWrite('POST', `/api/ad-plans/${id}/ai`), canWrite('PUT', '/api/campaigns')]).toEqual([false, false, false, false]);
    await run('list_campaigns', { advertiser_id: 'a1' });
    expect(calls.every(u => CONNECTOR_API_PATHS.has(u.split('?')[0]))).toBe(true);
  });
  it('볼 수 없는 광고주는 성과 API를 부르기 전에 거절', async () => {
    calls.length = 0;
    await expect(run('list_campaigns', { advertiser_id: 'b2' })).rejects.toThrow('권한');
    expect(calls).toEqual(['/api/advertisers']);
  });
  it('사업자번호·연락처는 내보내지 않음', async () => {
    expect(JSON.stringify(await run('list_advertisers'))).not.toMatch(/123|010/);
  });
  it('정렬과 개수 제한', async () => {
    expect(await run('list_campaigns', { advertiser_id: 'a1', limit: 1 })).toMatchObject({ total_count: 2, returned: 1, rows: [{ campaign: '나' }] });
  });
  it('기획안 저장: 메모를 생략하면 지금 메모를 지키고, 서버의 거절 이유를 전함', async () => {
    const id = '11111111-1111-1111-1111-111111111111';
    const sent: any[] = [];
    const api = async (url: string, o: any = {}) => {
      sent.push([o.method, url, o.body]);
      if (o.method === 'PUT' && o.body.revision === 1) return { status: 409, body: { error: '다른 직원이 먼저 고쳤어요.' } };
      return { status: 200, body: { plan: { id, title: '제목', revision: 2, internalNote: '기존 메모', content: '본문' } } };
    };
    const plan = (name: string, args: unknown) => runConnectorTool(name, args, { callApi: api, today: TODAY });
    expect(await plan('create_ad_plan', { advertiser_id: id, title: '제목', content: '가'.repeat(5000) })).toMatchObject({ saved: true, published: false });
    expect(sent[0][0] + sent[0][1]).toBe('POST/api/ad-plans');
    await plan('update_ad_plan', { plan_id: id, revision: 2, title: '제목', content: '새 본문' });
    expect(sent.at(-1)[2]).toMatchObject({ revision: 2, internalNote: '기존 메모' });
    await expect(plan('update_ad_plan', { plan_id: id, revision: 1, title: '제목', content: 'x' })).rejects.toThrow('먼저 고쳤어요');
    await expect(plan('get_ad_plan', { plan_id: '../campaigns' })).rejects.toThrow('올바르지');
    await expect(plan('create_ad_plan', { advertiser_id: id, title: '제목', content: '가'.repeat(60001) })).rejects.toThrow('60000자');
    await expect(plan('create_ad_plan', { advertiser_id: id, title: '제목', content: ' ' })).rejects.toThrow('비어');
  });
  it('MCP: 알림은 답하지 않고, 내부 오류 내용은 숨김', async () => {
    const deps = { runTool: async () => { throw new Error('password=1'); } };
    const msg = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 1, method, params });
    expect(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, deps)).toBeNull();
    expect(await handleMcpMessage(msg('initialize', { protocolVersion: '2099-01-01' }), deps)).toMatchObject({ result: { protocolVersion: '2025-11-25' } });
    const r = await handleMcpMessage(msg('tools/call', { name: 'list_advertisers' }), deps);
    expect(r).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(r)).not.toContain('password');
    expect(await handleMcpMessage(msg('tools/call', { name: 'delete_all' }), deps)).toMatchObject({ error: { code: -32602 } });
  });
});
