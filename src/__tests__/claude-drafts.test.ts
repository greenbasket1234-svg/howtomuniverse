import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CLAUDE_DRAFT_SCHEMA_SQL, canEditClaudeDrafts, canReadClaudeDrafts, claudeDraftForViewer, normalizeClaudeDraft } from '../../lib/claudeDrafts.mjs';
import { CONNECTOR_API_PATHS, CONNECTOR_TOOLS, CONNECTOR_WRITE_PATHS, runConnectorTool } from '../../lib/claudeConnector.mjs';
import { claudeDraftText } from '../utils/claudeDraftsApi';

const ADV = '11111111-1111-1111-1111-111111111111';

describe('클로드 초안 권한', () => {
  it('광고주 계정은 권한 키가 있어도 보지도 쓰지도 못해요', () => {
    const adv = { isAdvertiserAccount: true, isOwner: true, permissionKeys: ['reports.generate'] };
    expect([canReadClaudeDrafts(adv), canEditClaudeDrafts(adv)]).toEqual([false, false]);
  });
  it('보고서 보기 직원은 보기만, 제안서·보고서 생성 직원은 저장까지', () => {
    expect([canReadClaudeDrafts({ permissionKeys: ['reports.view'] }), canEditClaudeDrafts({ permissionKeys: ['reports.view'] })]).toEqual([true, false]);
    expect(canEditClaudeDrafts({ permissionKeys: ['reports.proposal'] })).toBe(true);
    expect(canEditClaudeDrafts({ isOwner: true })).toBe(true);
    expect([canReadClaudeDrafts(null), canReadClaudeDrafts({ permissionKeys: ['campaigns.view'] })]).toEqual([false, false]);
  });
});

describe('클로드 초안 값 확인', () => {
  it('보고서 문장: 달과 문장이 있어야 하고, 빈 줄은 빼고, 제목은 달로 채워요', () => {
    expect(normalizeClaudeDraft({ kind: 'report-insights', month: '2026-13', lines: ['a'] }).error).toBeTruthy();
    expect(normalizeClaudeDraft({ kind: 'report-insights', month: '2026-12', lines: [' ', ''] }).error).toBeTruthy();
    expect(normalizeClaudeDraft({ kind: 'report-insights', month: '2026-12', lines: 'a' }).error).toBeTruthy();
    expect(normalizeClaudeDraft({ kind: 'report-insights', month: '2026-12', lines: Array(11).fill('a') }).error).toContain('10개');
    expect(normalizeClaudeDraft({ kind: 'report-insights', month: '2026-12', lines: ['x'.repeat(501)] }).error).toContain('500자');
    expect(normalizeClaudeDraft({ kind: 'report-insights', month: '2026-12', lines: [' 첫 줄\r\n이어서 ', '', '둘째'] }).value)
      .toEqual({ kind: 'report-insights', month: '2026-12', title: '12월 보고서 인사이트', body: { lines: ['첫 줄\n이어서', '둘째'] }, note: '' });
  });
  it('광고 문구: 제목이나 본문이 있는 시안만 남기고, 길면 자르지 않고 막아요', () => {
    expect(normalizeClaudeDraft({ kind: 'ad-copy', variants: [{ cta: '구매' }] }).error).toBeTruthy();
    expect(normalizeClaudeDraft({ kind: 'ad-copy', variants: ['문구'] }).error).toBeTruthy();
    expect(normalizeClaudeDraft({ kind: 'ad-copy', variants: [{ headline: 'x'.repeat(121) }] }).error).toContain('120자');
    const ok = normalizeClaudeDraft({ kind: 'ad-copy', channel: '메타', product: '감귤', variants: [{ headline: ' 달콤 ', body: '본문', extra: '무시' }, { cta: '만' }] });
    expect(ok.value).toEqual({ kind: 'ad-copy', month: null, title: '감귤 메타 광고 문구', body: { channel: '메타', product: '감귤', variants: [{ headline: '달콤', description: '', body: '본문', cta: '' }] }, note: '' });
  });
  it('모르는 종류는 받지 않아요', () => {
    expect(normalizeClaudeDraft({ kind: 'blog', lines: ['a'] }).error).toBeTruthy();
    expect(normalizeClaudeDraft(null).error).toBeTruthy();
  });
  it('화면용 모양과 복사 글', () => {
    const d = claudeDraftForViewer({ id: 'd1', advertiser_id: ADV, advertiser_name: '알파', kind: 'ad-copy', month: null, title: 't', note: '', created_by: '직원(Claude)', created_at: 't1', body: { channel: '메타', product: '', variants: [{ headline: 'h', description: '', body: 'b', cta: 'c' }] } });
    expect(d).toMatchObject({ kindLabel: '광고 문구', channel: '메타', createdBy: '직원(Claude)' });
    expect(claudeDraftText(d as never)).toBe('[시안 1]\n제목: h\nb\nCTA: c');
    const r = claudeDraftForViewer({ id: 'd2', advertiser_id: ADV, advertiser_name: '알파', kind: 'report-insights', month: '2026-12', title: 't', note: '', created_by: null, created_at: 't1', body: { lines: ['a', 'b'] } });
    expect(claudeDraftText(r as never)).toBe('a\nb');
    expect(claudeDraftForViewer(null)).toBeNull();
  });
  it('schema.sql과 테이블 정의가 같아요', () => {
    const sql = readFileSync('db/schema.sql', 'utf8');
    for (const line of CLAUDE_DRAFT_SCHEMA_SQL.trim().split('\n')) expect(sql).toContain(line);
  });
});

describe('Claude 연결의 초안 도구', () => {
  const sent: any[] = [];
  const api = async (url: string, o: any = {}) => {
    sent.push([o.method || 'GET', url, o.body]);
    if (o.method === 'POST' && o.body.lines?.[0] === '거절') return { status: 403, body: { error: '클로드 초안은 제안서 작성 권한이 있는 직원만 저장하거나 지울 수 있어요.' } };
    if (o.method === 'POST') return { status: 200, body: { draft: { id: 'd1', advertiserName: '알파', kind: o.body.kind, title: 't', month: o.body.month || null, createdAt: 't1', createdBy: '직원(Claude)', lines: o.body.lines, variants: o.body.variants } } };
    return { status: 200, body: { drafts: [{ id: 'd1', advertiserName: '알파', kind: 'report-insights', title: 't', month: '2026-12', createdAt: 't1', createdBy: null, lines: ['a'] }] } };
  };
  const run = (name: string, args: unknown) => runConnectorTool(name, args, { callApi: api, today: '2027-01-02' });

  it('쓰기는 초안 저장(POST)만 열고 지우기는 열지 않아요', () => {
    const canWrite = (m: string, p: string) => CONNECTOR_WRITE_PATHS.some(([method, re]) => method === m && (re as RegExp).test(p));
    expect(canWrite('POST', '/api/claude-drafts')).toBe(true);
    expect([canWrite('DELETE', `/api/claude-drafts/${ADV}`), canWrite('PUT', `/api/claude-drafts/${ADV}`)]).toEqual([false, false]);
    expect(CONNECTOR_API_PATHS.has('/api/claude-drafts')).toBe(true);
    const names = CONNECTOR_TOOLS.map(t => t.name);
    expect(names).toEqual(expect.arrayContaining(['list_claude_drafts', 'save_report_insights', 'save_ad_copy']));
    expect(CONNECTOR_TOOLS.find(t => t.name === 'list_claude_drafts')!.annotations.readOnlyHint).toBe(true);
  });
  it('보고서 문장을 저장하고 어디서 보는지 알려줘요', async () => {
    const out = await run('save_report_insights', { advertiser_id: ADV, month: '2026-12', lines: ['매출이 늘었어요'], note: '12월 데이터' });
    expect(sent.at(-1)).toEqual(['POST', '/api/claude-drafts', { advertiserId: ADV, kind: 'report-insights', month: '2026-12', lines: ['매출이 늘었어요'], title: undefined, note: '12월 데이터' }]);
    expect(out).toMatchObject({ saved: true, where: '유니버스 > 보고서 > 클로드 초안', lines: ['매출이 늘었어요'] });
  });
  it('광고 문구 시안은 정해 둔 글자 항목만 받아요', async () => {
    await run('save_ad_copy', { advertiser_id: ADV, channel: '메타', variants: [{ headline: 'h', body: 'b', cta: 'c' }] });
    expect(sent.at(-1)[2]).toMatchObject({ kind: 'ad-copy', channel: '메타', variants: [{ headline: 'h', body: 'b', cta: 'c' }] });
    await expect(run('save_ad_copy', { advertiser_id: ADV, variants: [{ headline: 'h', price: 1 }] })).rejects.toThrow('올바르지');
    await expect(run('save_ad_copy', { advertiser_id: ADV, variants: ['h'] })).rejects.toThrow('올바르지');
    await expect(run('save_ad_copy', { advertiser_id: ADV, variants: [{ headline: 'x'.repeat(121) }] })).rejects.toThrow('올바르지');
  });
  it('달 모양과 광고주 id를 먼저 확인하고, 서버 거절 이유를 그대로 전해요', async () => {
    await expect(run('save_report_insights', { advertiser_id: ADV, month: '2026-1', lines: ['a'] })).rejects.toThrow('YYYY-MM');
    await expect(run('save_report_insights', { advertiser_id: '../x', month: '2026-12', lines: ['a'] })).rejects.toThrow('올바르지');
    await expect(run('save_report_insights', { advertiser_id: ADV, month: '2026-12', lines: ['거절'] })).rejects.toThrow('제안서 작성 권한');
  });
  it('목록은 광고주·종류·달로 걸러 읽어요', async () => {
    const out = await run('list_claude_drafts', { advertiser_id: ADV, kind: 'report-insights', month: '2026-12' });
    expect(sent.at(-1)[1]).toBe(`/api/claude-drafts?advertiserId=${ADV}&kind=report-insights&month=2026-12`);
    expect(out).toMatchObject({ count: 1, drafts: [{ draft_id: 'd1', lines: ['a'] }] });
  });
});

describe('월간 보고서 인사이트 추가에서 클로드 문장 고르기', () => {
  it('여러 초안의 문장을 최근 것부터 한 줄씩, 같은 문장은 한 번만 보여줘요', async () => {
    const { claudeInsightChoices } = await import('../utils/claudeDraftsApi');
    const d = (id: string, at: string, lines: string[]) => ({ id, advertiserId: ADV, advertiserName: '알파', kind: 'report-insights', kindLabel: '', month: '2026-12', title: 't', note: '', createdBy: null, createdAt: at, lines }) as never;
    expect(claudeInsightChoices([d('2', 't2', ['새 문장', '겹침']), d('1', 't1', ['겹침', '예전 문장', ''])]))
      .toEqual([{ text: '새 문장', savedAt: 't2' }, { text: '겹침', savedAt: 't2' }, { text: '예전 문장', savedAt: 't1' }]);
    expect(claudeInsightChoices([])).toEqual([]);
  });
  it('고른 문장을 끝에 넣고, 빈 안내 줄은 빼고, 같은 문장은 두 번 넣지 않아요', async () => {
    const { addPickedInsight } = await import('../utils/claudeDraftsApi');
    const P = '새 인사이트를 입력하세요.';
    expect(addPickedInsight(['기존', P], '클로드', P)).toEqual(['기존', '클로드']);
    expect(addPickedInsight(['기존', '클로드'], '클로드', P)).toEqual(['기존', '클로드']);
    expect(addPickedInsight([], '클로드', P)).toEqual(['클로드']);
  });
});
