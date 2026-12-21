import { describe, expect, it } from 'vitest';
import {
  buildReportCheckView, canChooseReportCheckAdvertisers, canUseReportChecks, isDate, kstDate, markReportChecked, monthDates, normalizeMemo,
} from '../../lib/reportChecks.mjs';
import { shiftMonth, visibleDates } from '../control/reportChecksApi';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const C = '33333333-3333-3333-3333-333333333333';

describe('보고 체크 권한', () => {
  it('광고주 계정은 못 쓰고, 직원은 써요', () => {
    expect(canUseReportChecks(null)).toBe(false);
    expect(canUseReportChecks({ isAdvertiserAccount: true, advertiserIds: [A] })).toBe(false);
    expect(canUseReportChecks({ isAdvertiserAccount: false, advertiserIds: [A] })).toBe(true);
  });
  it('광고주 고르기는 대표·전체 담당 직원만', () => {
    expect(canChooseReportCheckAdvertisers({ isAdvertiserAccount: false, advertiserIds: [A] })).toBe(false);
    expect(canChooseReportCheckAdvertisers({ isAdvertiserAccount: false, advertiserIds: null })).toBe(true);
    expect(canChooseReportCheckAdvertisers({ isOwner: true, isAdvertiserAccount: false, advertiserIds: [A] })).toBe(true);
  });
});

describe('날짜', () => {
  it('한국 날짜(UTC 15시 이후는 다음 날)', () => {
    expect(kstDate(Date.parse('2026-12-21T14:59:00Z'))).toBe('2026-12-21');
    expect(kstDate(Date.parse('2026-12-21T15:00:00Z'))).toBe('2026-12-22');
  });
  it('달의 날짜와 요일', () => {
    const d = monthDates('2026-12');
    expect(d).toHaveLength(31);
    expect(d[20]).toMatchObject({ date: '2026-12-21', weekdayLabel: '월', weekend: false });
    expect(d[19]).toMatchObject({ date: '2026-12-20', weekdayLabel: '일', weekend: true });
    expect(monthDates('2026-13')).toEqual([]);
    expect(monthDates('2028-02')).toHaveLength(29);
  });
  it('날짜 검사', () => {
    expect(isDate('2026-02-29')).toBe(false);
    expect(isDate('2026-12-21')).toBe(true);
    expect(isDate('2026-12-21x')).toBe(false);
  });
  it('달 옮기기', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
});

describe('체크표 만들기', () => {
  const advertisers = [
    { id: A, name: '하오', daily_report_check: true },
    { id: B, name: '가나', daily_report_check: true },
    { id: C, name: '뺀 광고주', daily_report_check: false },
  ];
  it('고른 광고주 + 이 달 기록이 있는 광고주가 열, 오늘 진행 수', () => {
    const v = buildReportCheckView({
      month: '2026-12', today: '2026-12-21', advertisers,
      rows: [
        { advertiser_id: A, report_date: '2026-12-21', source: 'sheet', checked_by: '김', checked_at: '2026-12-21T01:00:00Z' },
        { advertiser_id: C, report_date: '2026-12-02', source: 'manual', checked_by: '이', checked_at: null },
      ],
      memos: [{ report_date: '2026-12-21', memo: '휴무 광고주 있음' }, { report_date: '2026-12-20', memo: '' }],
    });
    expect(v.columns.map(c => c.name)).toEqual(['가나', '뺀 광고주', '하오']);
    expect(v.columns.find(c => c.id === C)?.included).toBe(false);
    expect(v.todaySummary).toEqual({ done: 1, total: 2 });
    expect(v.checks[0]).toMatchObject({ advertiserId: A, date: '2026-12-21', source: 'sheet' });
    expect(v.memos).toEqual({ '2026-12-21': '휴무 광고주 있음' });
    expect(v.allAdvertisers).toHaveLength(3);
  });
  it('보이는 날짜: 오늘까지, 최신 먼저, 주말은 기록 있을 때만', () => {
    const v = buildReportCheckView({ month: '2026-12', today: '2026-12-21', advertisers, rows: [{ advertiser_id: A, report_date: '2026-12-13', source: 'manual' }], memos: [] });
    const dates = visibleDates(v, false).map(d => d.date);
    expect(dates[0]).toBe('2026-12-21');
    expect(dates).not.toContain('2026-12-22');
    expect(dates).not.toContain('2026-12-20');
    expect(dates).toContain('2026-12-13');
    expect(visibleDates(v, true).map(d => d.date)).toContain('2026-12-20');
  });
  it('비고 정리', () => {
    expect(normalizeMemo('  a\u0000b ')).toBe('ab');
    expect(normalizeMemo('x'.repeat(400))).toHaveLength(300);
  });
});

describe('자동 체크', () => {
  it('이미 체크돼 있으면 그대로 두고, 시트 보고면 광고주를 체크표에 넣어요', async () => {
    const calls: Array<[string, unknown[]]> = [];
    const pool = { query: async (sql: string, params: unknown[]) => { calls.push([sql, params]); return { rows: sql.startsWith('INSERT') ? [] : [] }; } };
    const created = await markReportChecked(pool, { tenantId: 't', advertiserId: A, date: '2026-12-21', source: 'sheet', checkedBy: '김', includeAdvertiser: true });
    expect(created).toBe(false);
    expect(calls[0][0]).toContain('ON CONFLICT (advertiser_id, report_date) DO NOTHING');
    expect(calls[0][1]).toEqual(['t', A, '2026-12-21', 'sheet', '김']);
    expect(calls[1][0]).toContain('daily_report_check = true');
    await expect(markReportChecked(pool, { tenantId: 't', advertiserId: A, date: '2026-13-01' })).rejects.toThrow();
  });
});
