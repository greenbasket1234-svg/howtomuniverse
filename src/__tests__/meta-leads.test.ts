import { describe, expect, it } from 'vitest';
import {
  missingLeadPermissions, normalizeLeadRange, leadTimeFilter, normalizeLeadForm, normalizeLead, leadTable, safeCell, toLeadCsv,
  safeFileName, portalLeadsMenuOpen, portalLeadsAllowed, actId, pageIdsFromAds, kstToday,
} from '../../lib/metaLeads.mjs';

describe('메타 리드 권한 확인', () => {
  it('허용된 권한만 있는 것으로 보고 빠진 것을 돌려준다', () => {
    const res = { data: [
      { permission: 'ads_management', status: 'granted' },
      { permission: 'leads_retrieval', status: 'declined' },
      { permission: 'pages_show_list', status: 'granted' },
    ] };
    expect(missingLeadPermissions(res)).toEqual(['leads_retrieval', 'pages_read_engagement', 'pages_manage_ads']);
    expect(missingLeadPermissions(null)).toHaveLength(5);
  });
});

describe('조회 기간', () => {
  const now = Date.parse('2026-12-15T04:00:00+09:00');
  it('기본은 한국 시간 오늘 포함 최근 30일', () => {
    const r = normalizeLeadRange('', '', now);
    expect(kstToday(now)).toBe('2026-12-15');
    expect(r).toMatchObject({ from: '2026-11-16', to: '2026-12-15' });
    if ('error' in r) throw new Error('range');
    expect(r.fromTs).toBe(Date.parse('2026-11-16T00:00:00+09:00') / 1000);
    expect(r.toTs).toBe(Date.parse('2026-12-16T00:00:00+09:00') / 1000);
  });
  it('형식이 틀리거나 순서가 뒤집히면 오류', () => {
    expect(normalizeLeadRange('2026/12/01', '2026-12-02', now)).toHaveProperty('error');
    expect(normalizeLeadRange('2026-12-10', '2026-12-01', now)).toHaveProperty('error');
  });
  it('Meta filtering 파라미터', () => {
    expect(JSON.parse(leadTimeFilter(1, 2))).toEqual([
      { field: 'time_created', operator: 'GREATER_THAN_OR_EQUAL', value: 1 },
      { field: 'time_created', operator: 'LESS_THAN', value: 2 },
    ]);
  });
});

describe('양식·리드 정리와 표', () => {
  const form = normalizeLeadForm({ id: 9, name: '상담 신청', status: 'ACTIVE', leads_count: '12', questions: [
    { key: 'full_name', label: '이름', type: 'FULL_NAME' }, { key: 'phone_number', label: '전화번호', type: 'PHONE' },
  ] }, { id: 77, name: '광고주 페이지' });
  it('양식', () => {
    expect(form).toMatchObject({ id: '9', name: '상담 신청', leadsCount: 12, pageId: '77', pageName: '광고주 페이지' });
    expect(form.questions.map(q => q.label)).toEqual(['이름', '전화번호']);
  });
  const lead = normalizeLead({
    id: 'L1', created_time: '2026-12-14T15:30:00+0000', is_organic: false, platform: 'ig', campaign_name: '겨울', adset_name: 'A', ad_name: '소재1',
    field_data: [{ name: 'full_name', values: ['홍길동'] }, { name: 'phone_number', values: ['+821012345678'] }, { name: 'extra', values: ['a', 'b'] }],
    custom_disclaimer_responses: [{ checkbox_key: 'privacy', is_checked: '1' }],
  });
  it('질문 순서대로 열을 만들고, 양식에 없는 응답은 뒤에 붙인다', () => {
    const table = leadTable(form.questions, [lead]);
    expect(table[0]).toEqual(['접수 시각', '이름', '전화번호', 'extra', '동의: privacy', '캠페인', '광고 세트', '광고', '유입', '플랫폼', '리드 ID']);
    expect(table[1]).toEqual(['2026-12-15 00:30:00', '홍길동', '+821012345678', 'a, b', '동의', '겨울', 'A', '소재1', '광고', '인스타그램', 'L1']);
  });
  it('CSV에서 수식으로 실행될 값은 글자로 바꾸고, 전화번호는 그대로 둔다', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(safeCell('+SUM(1,2)')).toBe(`'+SUM(1,2)`);
    expect(safeCell('-1+cmd|x')).toBe(`'-1+cmd|x`);
    expect(safeCell('@x')).toBe(`'@x`);
    expect(safeCell('+82 10-1234-5678')).toBe('+82 10-1234-5678');
    expect(safeCell('+821012345678')).toBe('+821012345678');
    expect(safeCell('홍길동')).toBe('홍길동');
    const csv = toLeadCsv([['a', '=1+1'], ['say "hi"', '@x']]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain(`"'=1+1"`);
    expect(csv).toContain(`"say ""hi"""`);
  });
});

describe('기타', () => {
  it('광고주 계정은 계약·구독에서 메타 잠재고객을 체크한 경우만', () => {
    expect(portalLeadsMenuOpen({ menuKeys: ['dashboard', 'meta-leads'] })).toBe(true);
    expect(portalLeadsMenuOpen({ menuKeys: ['dashboard'] })).toBe(false);
    expect(portalLeadsMenuOpen(null)).toBe(false);
  });
  it('광고주 계정 DB 데이터: 유료 플랜(자동화 사용)이면 열리고, 플랜이 없어도 직원이 직접 연 경우는 열린다', () => {
    expect(portalLeadsAllowed({ entitlements: { automationEnabled: true }, status: 'active' })).toBe(true);
    expect(portalLeadsAllowed({ entitlements: { automationEnabled: true }, status: 'paused' })).toBe(false);
    expect(portalLeadsAllowed({ entitlements: { automationEnabled: true }, status: 'cancelled' })).toBe(false);
    expect(portalLeadsAllowed({ entitlements: { menuKeys: ['meta-leads'] }, status: 'active' })).toBe(true);
    expect(portalLeadsAllowed({ entitlements: { automationEnabled: false }, status: 'active' })).toBe(false);
    expect(portalLeadsAllowed(undefined)).toBe(false);
  });
  it('파일 이름과 광고 계정 ID', () => {
    expect(safeFileName('a/b:c*?')).toBe('a b c');
    expect(actId('123')).toBe('act_123');
    expect(actId('act_123')).toBe('act_123');
    expect(actId('')).toBe('');
  });
  it('광고 소재에서 페이지 ID', () => {
    expect(pageIdsFromAds([
      { creative: { object_story_spec: { page_id: '11' } } },
      { creative: { effective_object_story_id: '22_33' } },
      { creative: { actor_id: '44' } },
    ])).toEqual(['11', '22', '44']);
  });
});

import { advertiserForFilter } from '../utils/advertiserMatch';
describe('advertiserForFilter (상단 광고주 선택 따라가기)', () => {
  const list = [{ id: 1, name: '다방이사' }, { id: 2, name: '다방 이사 플러스' }, { id: 3, name: '리얼메타' }];
  it('이름이 정확히 같으면 그 광고주', () => { expect(advertiserForFilter(list, '다방이사')?.id).toBe(1); });
  it('부분 일치가 한 곳이면 그 광고주', () => { expect(advertiserForFilter(list, '리얼')?.id).toBe(3); });
  it('여러 곳이 걸리면 고르지 않음', () => { expect(advertiserForFilter(list, '다방')).toBeNull(); });
  it('비어 있으면 고르지 않음', () => { expect(advertiserForFilter(list, '  ')).toBeNull(); });
});
