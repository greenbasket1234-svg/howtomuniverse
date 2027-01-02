import { describe, expect, it } from 'vitest';
import { AD_PLAN_CONTENT_MAX, adPlanForViewer, canEditAdPlans, canPublishAdPlans, canReadAdPlans, normalizeAdPlan } from '../../lib/adPlans.mjs';
import { adPlanAiState, adPlanUserPrompt, collectAdPlanData, hasAdPlanData, normalizeAdPlanRequest, summarizeReportSheet } from '../../lib/adPlanAi.mjs';
import { SHARE_PATH, newShareToken, renderPlanHtml, shareGonePage, sharePlanPage } from '../../lib/adPlanShare.mjs';
import { advertiserGroupsFromKeys, defaultAdvertiserMenuKeys } from '../data/advertiserMenu';
import { withAdPlansKey } from '../utils/adPlansApi';
import { parseInline, parsePlan } from '../utils/planMarkdown';

const row = {
  id: 'p1', advertiser_id: 'a1', advertiser_name: '테스트 광고주', title: '고치는 중', content: '새 본문', internal_note: '내부 마진', revision: 3,
  updated_by: '직원', updated_at: 't2', published_title: '공개 제목', published_content: '공개 본문', published_revision: 2, published_by: '직원', published_at: 't1',
};

describe('운영 기획안', () => {
  it('광고주에게는 공개한 내용만 보내고, 수정본·내부 메모·직원 이름은 빼요', () => {
    const seen = adPlanForViewer(row, { isAdvertiserAccount: true }, { withContent: true });
    expect(seen).toEqual({ id: 'p1', advertiserId: 'a1', advertiserName: '테스트 광고주', title: '공개 제목', publishedAt: 't1', content: '공개 본문' });
    expect(adPlanForViewer({ ...row, published_at: null }, { isAdvertiserAccount: true })).toBeNull();
    expect(adPlanForViewer({ ...row, published_at: null }, null as any)).toBeNull();
    expect(adPlanForViewer(row, { isOwner: true }, { withContent: true })).toMatchObject({ title: '고치는 중', internalNote: '내부 마진', hasUnpublishedChanges: true });
  });
  it('광고주 계정은 권한 키가 있어도 고치거나 공개할 수 없어요', () => {
    const adv = { isAdvertiserAccount: true, isOwner: true, permissionKeys: ['reports.generate', 'reports.proposal'] };
    expect([canReadAdPlans(adv), canEditAdPlans(adv), canPublishAdPlans(adv)]).toEqual([true, false, false]);
    const writer = { permissionKeys: ['reports.proposal'] };
    expect([canReadAdPlans(writer), canEditAdPlans(writer), canPublishAdPlans(writer)]).toEqual([true, true, false]);
    expect([canReadAdPlans({ permissionKeys: ['reports.view'] }), canEditAdPlans({ permissionKeys: ['reports.view'] }), canReadAdPlans(null)]).toEqual([true, false, false]);
  });
  it('제목이 없거나 너무 길면 자르지 않고 막아요', () => {
    expect(normalizeAdPlan({ title: ' ', content: 'x' }).error).toBeTruthy();
    expect(normalizeAdPlan({ title: 'a', content: 'x'.repeat(AD_PLAN_CONTENT_MAX + 1) }).error).toBeTruthy();
    expect(normalizeAdPlan({ title: ' 제목 ', content: '가\r\n\u0000나' }).value).toEqual({ title: '제목', content: '가\n나', internalNote: '' });
  });
  it('공개한 기획안이 없으면 광고주 메뉴에서 빼고, 있으면 보고서 탭에 보여요', () => {
    const tabs = (keys: string[], published: boolean) => advertiserGroupsFromKeys(withAdPlansKey(keys, published)).flatMap(g => g.items).filter(i => i.label === '보고서').flatMap(i => i.tabs?.map(t => t.key) ?? [i.path]);
    // 2027-01-02: 일간 광고 데이터(ad-data)는 광고 보고서(report-center) 탭으로 합쳐졌어요.
    expect(tabs(['ad-data'], true)).toEqual(['report-center', 'ad-plans']);
    expect(tabs(['ad-data'], false)).toEqual(['/report-center']);
    expect(tabs(defaultAdvertiserMenuKeys(1), false)).not.toContain('ad-plans');
  });
});

describe('기획안 본문', () => {
  it('제목·표·목록·할 일·인용을 읽고, 숫자 열을 가려내요', () => {
    const blocks = parsePlan('# 목표\n첫 줄\n둘째 줄\n\n| 월 | 매출 | 일 |\n| --- | ---: | --- |\n| 1월 | 1억 2,000만 원 | a\\|b |\n| 2월 | 약 480% |\n\n- 하나\n  - 둘\n\n- [x] 끝\n1. 첫째\n\n> 주의\n---');
    expect(blocks.map(b => b.type)).toEqual(['heading', 'paragraph', 'table', 'list', 'list', 'quote', 'rule']);
    expect(blocks[2]).toMatchObject({ numeric: [false, true, false], rows: [[[{ text: '1월' }], [{ text: '1억 2,000만 원' }], [{ text: 'a|b' }]], [[{ text: '2월' }], [{ text: '약 480%' }], []]] });
    expect((blocks[3] as any).items.map((i: any) => [i.depth, i.checked])).toEqual([[0, undefined], [1, undefined], [0, true]]);
  });
  it('위험한 링크는 글자만 남기고, 태그는 글자로 둬요', () => {
    expect(parseInline('[누르기](javascript:alert(1))')[0]).toEqual({ text: '누르기' });
    expect(parseInline('**[시트](https://example.com/a)** <b>x</b>')).toEqual([{ text: '시트', href: 'https://example.com/a', bold: true }, { text: ' <b>x</b>' }]);
  });
  it('끝나지 않은 표기나 빈 본문에서도 멈추지 않아요', () => {
    for (const s of ['', '|', '| a |', '**굵게', '- ', '>', '#', '| a |\n| - |', '1.']) expect(Array.isArray(parsePlan(s))).toBe(true);
  });
});

describe('기획안 AI 초안', () => {
  const perf = (spend: number) => ({ advertiser: '테스트', rows: [{ channel: 'meta', current: { spend, revenue: 0 }, previous: {} }] });
  it('보고 시트는 고친 값 → 시트 값 → 자동값 순서로 더하고, 비율 줄과 오늘 이후는 빼요', () => {
    const grid = { month: '2026-12', link: {}, sheetError: null, ga4: null, rows: [
      { label: '자사몰 매출', cells: [{ date: '2026-12-01', edit: 10, sheet: 5, auto: 1 }, { date: '2026-12-02', edit: null, sheet: 7, auto: 1 }, { date: '2026-12-03', edit: null, sheet: null, auto: 2 }, { date: '2026-12-04', edit: 99, sheet: null, auto: null }] },
      { label: '메타 ROAS', cells: [{ date: '2026-12-01', edit: null, sheet: 3.8, auto: null }] },
      { label: '당근 매출', cells: [{ date: '2026-12-01', edit: null, sheet: 4, auto: null }] },
    ] };
    expect(summarizeReportSheet(grid, '2026-12-04')).toEqual({ month: '2026-12', basis: '광고주 보고 시트', rows: [{ item: '자사몰 매출', total: 19, last_date_with_value: '2026-12-03' }, { item: '당근 매출', total: 4, last_date_with_value: '2026-12-01' }] });
    expect(summarizeReportSheet({ ...grid, rows: [] }, '2026-12-04')).toBeNull();
    // 연결이 없거나 시트를 못 읽으면 매체 자동값을 실제 매출로 쓰지 않아요
    expect(summarizeReportSheet({ ...grid, link: null }, '2026-12-04')).toBeNull();
    expect(summarizeReportSheet({ ...grid, sheetError: '권한 없음' }, '2026-12-04')).toBeNull();
  });
  it('일부 자료를 못 읽어도 이어 가고 무엇이 빠졌는지 남겨요. 지난달 성과를 못 읽으면 멈춰요', async () => {
    const months: string[] = [];
    const tool = async (name: string) => { if (name === 'list_ads') throw new Error('x'); return name === 'get_performance' ? perf(100) : { period: {}, total_count: 1, rows: [{ campaign: 'a', campaign_id: '1', spend: 1 }, { campaign: 'b', spend: 0, revenue: 0 }] }; };
    const data = await collectAdPlanData({ advertiserId: 'a', today: '2027-01-02', tool, sheet: async (m: string) => { months.push(m); return { month: m, rows: [] }; } });
    expect(months).toEqual(['2026-12', '2027-01']);
    expect(data.missing).toEqual(['지난달 소재', '보고 시트(연결 안 됨 또는 값 없음)']);
    expect(data.campaigns_last_month!.rows).toEqual([{ campaign: 'a', spend: 1 }]);
    expect(hasAdPlanData(data)).toBe(true);
    await expect(collectAdPlanData({ advertiserId: 'a', today: '2027-01-02', tool: async () => { throw new Error('x'); }, sheet: async () => null })).rejects.toThrow();
  });
  it('성과가 하나도 없으면 만들지 않아요', () => {
    expect(hasAdPlanData({ performance_last_month: perf(0), performance_this_month: { rows: [] }, report_sheet: [] })).toBe(false);
  });
  it('오래된 만드는 중은 실패로 보고, 광고주에게는 AI 상태를 보내지 않아요', () => {
    const now = Date.parse('2027-01-02T01:00:00Z');
    expect(adPlanAiState({ ai_status: 'running', ai_started_at: '2027-01-02T00:55:00Z' }, now).status).toBe('running');
    expect(adPlanAiState({ ai_status: 'running', ai_started_at: '2027-01-02T00:30:00Z' }, now).status).toBe('failed');
    expect(JSON.stringify(adPlanForViewer({ ...row, ai_status: 'failed', ai_request: '요청', ai_error: '오류' }, { isAdvertiserAccount: true }, { withContent: true }))).not.toMatch(/요청|오류|ai/);
  });
  it('고치기 요청에는 지금 기획안을 함께 보내요', () => {
    expect(normalizeAdPlanRequest('  ').error).toBeTruthy();
    const prompt = adPlanUserPrompt({ request: '3억으로', data: {}, current: { title: '제목', content: '본문', internalNote: '' } });
    expect(prompt).toContain('3억으로'); expect(prompt).toContain('지금 기획안 본문:\n본문');
    expect(adPlanUserPrompt({ request: 'x', data: {}, current: null })).not.toContain('지금 기획안');
  });
});

describe('기획안 공유 링크', () => {
  const token = newShareToken();
  const shared = { published_title: '3월 "매출" <b>기획안</b>', published_content: '## 목표\n\n| 월 | 매출 |\n| --- | --- |\n| 1월 | 1억 원 |\n\n<script>alert(1)</script> [x](javascript:alert(1)) [시트](https://example.com/?a=1&b="2")\n\n- [x] 끝', published_at: '2027-01-02T00:00:00Z', advertiser_name: '테스트 & 농장' };
  it('카톡 미리보기용 제목을 넣고, 본문과 제목의 태그는 실행되지 않게 바꿔요', () => {
    const html = sharePlanPage(shared, { origin: 'https://x.test', token });
    expect(html).toContain('<meta property="og:title" content="3월 &quot;매출&quot; &lt;b&gt;기획안&lt;/b&gt;">');
    expect(html).toContain('content="https://x.test/plan-share.png"');
    expect(html).toContain('<td class="num">1억 원</td>');
    expect(html).not.toMatch(/<script|javascript:|<b>/);
    expect(renderPlanHtml(shared.published_content)).toContain('href="https://example.com/?a=1&amp;b=&quot;2&quot;"');
    expect(html).toContain('noindex');
    expect(html).toContain('href="/?signup=1"');
    expect(html).toContain('href="/ad-plans">유니버스에서 확인하기');
  });
  it('주소는 추측할 수 없게 길고, 다른 모양은 받지 않아요', () => {
    expect(`/plan/${token}`).toMatch(SHARE_PATH);
    for (const bad of ['/plan/', '/plan/abc', `/plan/${token}x`, `/plan/${token}/../x`]) expect(bad).not.toMatch(SHARE_PATH);
    expect(newShareToken()).not.toBe(token);
    expect(shareGonePage()).not.toContain('og:title');
  });
  it('공유 주소는 직원에게만, 공개 중일 때만 보내요', () => {
    const r = { ...row, share_token: token };
    expect(adPlanForViewer(r, { isOwner: true }, { withContent: true })).toMatchObject({ sharePath: `/plan/${token}?v=2b` });
    expect(adPlanForViewer({ ...r, published_at: null }, { isOwner: true }, { withContent: true })).toMatchObject({ sharePath: null });
    expect(JSON.stringify(adPlanForViewer(r, { isAdvertiserAccount: true }, { withContent: true }))).not.toContain(token);
  });
});
