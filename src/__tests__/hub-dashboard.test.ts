// 2단계 통합 대시보드: 권한·기간·칸 모양·어댑터 실패 처리·메뉴
import { describe, expect, it } from 'vitest';
import { CATALOG, assembleDashboard, card, dashboardAccess, dashboardRange, filterPeople } from '../../lib/hub/dashboard/cards.mjs';
import { runAdapters } from '../../lib/hub/dashboard/routes.mjs';
import { canOpenDashboard } from '../utils/staffAccess';
import { activeUniverseGroup, HQ_SECTIONS, hqSections, universeMenuGroups, universeMenuTabsFor } from '../data/universeMenu';

const perms = (keys: string[]) => (_u: unknown, k: string) => keys.includes(k);
const owner = { id: 'owner', isOwner: true, name: '대표' };
const staff = (id: string, extra: Record<string, unknown> = {}) => ({ id, isOwner: false, isAdvertiserAccount: false, advertiserIds: null, name: id, ...extra });
const range = dashboardRange({ kind: 'month' }, new Date('2026-12-26T08:00:00Z'));

describe('누가 무엇을 보나', () => {
  it('대표는 모든 사업과 돈 칸', () => {
    const a = dashboardAccess(owner, perms([]), []);
    expect(a).toMatchObject({ canOpen: true, canSeeMoney: true, canSeeAllPeople: true });
    expect([...a.units!].sort()).toEqual(['ad', 'car', 'gb', 'studio']);
  });
  it('정산 담당은 돈 칸, 사업 칸은 자기 사업 권한만', () => {
    const a = dashboardAccess(staff('u1'), perms(['settlement.manage']), ['ad', 'gb']);
    expect(a).toMatchObject({ canOpen: true, canSeeMoney: true });
    expect([...a.units!].sort()).toEqual(['ad', 'gb']);
  });
  it("'통합 대시보드' 권한 직원은 열지만 돈·다른 사람 실적은 못 봄", () => {
    const a = dashboardAccess(staff('u2'), perms(['hub.dashboard.view']), ['ad', 'car']);
    expect(a).toMatchObject({ canOpen: true, canSeeMoney: false, canSeeAllPeople: false });
  });
  it('금액(원) 칸은 대표·정산 담당에게만 보냄: 광고비·결제 금액·AI 비용도 뺌', () => {
    const units = ['ad', 'car', 'gb', 'studio'];
    const values = { 'ad.spend': { state: 'ok', value: 55540166 }, 'gb.paid': { state: 'ok', value: 120000 }, 'ad.results': { state: 'ok', value: 7 } };
    const keysFor = (keys: string[]) => {
      const out = assembleDashboard({ access: dashboardAccess(staff('u2'), perms(keys), units), range, values })!;
      return { json: JSON.stringify(out), won: [...(out.sections.money || []).flatMap((e: any) => e.cards), ...out.sections.customers, ...out.sections.units.flatMap((u: any) => u.cards)].filter((c: any) => c.unitLabel === '원').map((c: any) => c.key), units: out.sections.units };
    };
    const general = keysFor(['hub.dashboard.view']);
    expect(general.won).toEqual([]);
    expect(general.json).not.toMatch(/55540166|120000/);
    expect(general.units.find((u: any) => u.unit === 'ad').cards.find((c: any) => c.key === 'ad.results').value).toBe(7);
    expect(keysFor(['settlement.manage']).won).toEqual(expect.arrayContaining(['ad.spend', 'gb.paid', 'studio.aiCost', 'money.howtom.net']));
  });
  it('권한 없는 직원·광고 일부 담당자·광고주·상담 업체는 못 엶', () => {
    expect(dashboardAccess(staff('u3'), perms([]), ['ad']).canOpen).toBe(false);
    expect(dashboardAccess(staff('u4', { advertiserIds: ['x'] }), perms(['hub.dashboard.view']), ['ad']).canOpen).toBe(false);
    expect(dashboardAccess({ id: 'a', isAdvertiserAccount: true }, perms(['hub.dashboard.view']), []).canOpen).toBe(false);
    expect(dashboardAccess({ id: 'p', rentcarPartnerId: 3 }, perms(['hub.dashboard.view']), []).canOpen).toBe(false);
    expect(dashboardAccess(null, perms([]), []).canOpen).toBe(false);
  });
  it('화면 기준이 서버와 같다', () => {
    expect(canOpenDashboard({ isOwner: true, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: [] } as never)).toBe(true);
    expect(canOpenDashboard({ isOwner: false, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: ['hub.dashboard.view'] } as never)).toBe(true);
    expect(canOpenDashboard({ isOwner: false, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: ['settlement.manage'] } as never)).toBe(true);
    expect(canOpenDashboard({ isOwner: false, isAdvertiserAccount: false, advertiserIds: ['x'], permissionKeys: ['hub.dashboard.view'] } as never)).toBe(false);
    expect(canOpenDashboard({ isOwner: false, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: [] } as never)).toBe(false);
  });
});

describe('기간(한국 시간)', () => {
  const now = new Date('2026-12-26T16:30:00Z'); // 한국 12-27 01:30
  it('이번 달·오늘·이번 주·지난달', () => {
    expect(dashboardRange({ kind: 'month' }, now)).toMatchObject({ from: '2026-12-01', to: '2026-12-27', months: ['2026-12'] });
    expect(dashboardRange({ kind: 'today' }, now)).toMatchObject({ from: '2026-12-27', to: '2026-12-27', days: 1, prev: { from: '2026-12-26', to: '2026-12-26' } });
    expect(dashboardRange({ kind: 'week' }, now)).toMatchObject({ from: '2026-12-21', to: '2026-12-27' });
    expect(dashboardRange({ kind: 'last_month' }, now)).toMatchObject({ from: '2026-11-01', to: '2026-11-30', months: ['2026-11'] });
  });
  it('직접 고른 기간: 순서 바로잡고 1년까지', () => {
    expect(dashboardRange({ kind: 'custom', from: '2026-12-10', to: '2026-11-20' }, now)).toMatchObject({ from: '2026-11-20', to: '2026-12-10', months: ['2026-11', '2026-12'] });
    expect(dashboardRange({ kind: 'custom', from: '2020-01-01', to: '2026-12-10' }, now).from).toBe('2025-12-09');
    expect(dashboardRange({ kind: 'custom', from: 'x', to: '' }, now).kind).toBe('custom'.length ? 'custom' : 'month');
  });
});

describe('칸 모양', () => {
  it('연동 전·오류 칸은 숫자를 버린다(0을 지어내지 않음)', () => {
    expect(card('a', 'A', { value: 5, state: 'not_connected' }).value).toBeNull();
    expect(card('a', 'A', { value: 5, compare: 3, state: 'error' })).toMatchObject({ value: null, compare: null });
    expect(card('a', 'A', { value: 5, state: 'ok' }).value).toBe(5);
    expect(card('a', 'A', { value: 5, state: 'weird' as never }).state).toBe('error');
  });
  it('원본이 없는 칸은 이유를 적어 둔다', () => {
    const car = CATALOG.units.car.cards.find(c => c.key === 'car.contracts')!;
    expect(car.state).toBe('not_connected');
    expect(car.note).toMatch(/계약 성사/);
    expect(CATALOG.units.studio.cards.find(c => c.key === 'studio.aiCost')!.note).toMatch(/금액/);
  });
});

describe('대시보드 조립', () => {
  it('값이 없으면 모든 칸이 연동 전', () => {
    const d = assembleDashboard({ access: dashboardAccess(owner, perms([]), []), range })!;
    const all = [...d.sections.money!.flatMap(e => e.cards), ...d.sections.customers, ...d.sections.units.flatMap(u => u.cards)];
    expect(all.length).toBeGreaterThan(20);
    expect(all.every(c => c.state === 'not_connected' && c.value === null)).toBe(true);
    expect(d.sections.people.state).toBe('not_connected');
  });
  it('하우투엠과 안나앤컴퍼니는 따로, 합계 칸 없음', () => {
    const d = assembleDashboard({ access: dashboardAccess(owner, perms([]), []), range })!;
    expect(d.sections.money!.map(e => e.entity)).toEqual(['howtom', 'anna']);
    expect(JSON.stringify(d.sections.money).includes('money.total')).toBe(false);
  });
  it('돈 칸은 정산 권한이 없으면 아예 보내지 않음', () => {
    const d = assembleDashboard({ access: dashboardAccess(staff('u2'), perms(['hub.dashboard.view']), ['ad']), range, values: { 'money.howtom.revenue': { state: 'ok', value: 100 } } })!;
    expect(d.sections.money).toBeUndefined();
    expect(JSON.stringify(d)).not.toContain('money.howtom');
    expect(d.canSeeMoney).toBe(false);
  });
  it('사업 권한 없는 사업 칸·고객 칸·원본은 빠짐', () => {
    const d = assembleDashboard({
      access: dashboardAccess(staff('u2'), perms(['hub.dashboard.view']), ['car']), range,
      values: { 'gb.orders': { state: 'ok', value: 9 } },
      sources: [{ key: 'gb', name: '자사몰', unit: 'gb' }, { key: 'car', name: '상담', unit: 'car' }, { key: 'money', name: '정산', money: true }],
    })!;
    expect(d.sections.units.map(u => u.unit)).toEqual(['car']);
    expect(d.sections.customers.map(c => c.unit)).toEqual(['car']);
    expect(d.sources.map(s => s.key)).toEqual(['car']);
  });
  it('직원 실적: 권한 직원은 자기 줄만, 영업 실적 칸 없음', () => {
    const people = { state: 'ok', columns: [{ key: 'requests', label: '업무요청' }], rows: [
      { key: 'u2', name: 'u2', counts: { requests: 3 }, sales: 1000 }, { key: 'u9', name: '다른 사람', counts: { requests: 7 }, sales: 2000 },
    ] };
    const mine = filterPeople(people, dashboardAccess(staff('u2'), perms(['hub.dashboard.view']), ['ad']));
    expect(mine.rows.map(r => r.key)).toEqual(['u2']);
    expect(mine.rows[0].sales).toBeUndefined();
    const all = filterPeople(people, dashboardAccess(owner, perms([]), []));
    expect(all.rows).toHaveLength(2);
    expect(all.salesVisible).toBe(true);
  });
});

describe('어댑터 실패 처리', () => {
  it('하나가 실패하거나 늦어도 나머지 값은 나가고, 실패는 원본 상태에 남음', async () => {
    const r = await runAdapters([
      { key: 'ok', name: '잘 됨', run: async () => ({ values: { 'car.leads': { state: 'ok', value: 4 } } }) },
      { key: 'bad', name: '고장', run: async () => { throw new Error('연결 끊김'); } },
      { key: 'slow', name: '느림', run: () => new Promise(res => setTimeout(() => res({ values: { 'gb.orders': { state: 'ok', value: 1 } } }), 200)) },
    ], {}, { timeoutMs: 50 });
    expect(r.values['car.leads'].value).toBe(4);
    expect(r.values['gb.orders']).toBeUndefined();
    expect(r.sources.find(s => s.key === 'bad')).toMatchObject({ state: 'error', error: '연결 끊김' });
    expect(r.sources.find(s => s.key === 'slow')!.error).toMatch(/초 안에/);
  });
});

describe('회사 업무 메뉴(예전 회사 전체를 합침)', () => {
  it('통합 대시보드와 원장·손익이 회사 업무 메뉴에 있다', () => {
    expect(universeMenuGroups.find(x => (x.key as string) === 'company')).toBeUndefined();
    const g = universeMenuGroups.find(x => x.key === 'work')!;
    expect(g.label).toBe('회사 업무');
    expect(g.staffOnly).toBe(true);
    expect(g.items.map(i => i.key)).toContain('company-dashboard');
    expect(g.items.map(i => i.key)).toContain('finance-ledger');
    expect(activeUniverseGroup('/company/dashboard')).toBe('work');
    expect(activeUniverseGroup('/company/finance/entries')).toBe('work');
    expect(activeUniverseGroup('/company')).toBe('work');
    expect(universeMenuTabsFor('/company/finance/periods')?.map(t => t.label)).toEqual(['손익', '원장', '마감·가져오기']);
  });
  it('누가 무엇을 보는지는 합치기 전과 같다', async () => {
    const { canSeeCompanyWorkItem } = await import('../layouts/useVisibleMenuGroups');
    const { canOpenDashboard, canSeeSettlement } = await import('../utils/staffAccess');
    const work = universeMenuGroups.find(x => x.key === 'work')!;
    const users = {
      대표: { isOwner: true, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: [] },
      정산담당: { isOwner: false, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: ['settlement.manage'] },
      대시보드권한: { isOwner: false, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: ['hub.dashboard.view'] },
      일반직원: { isOwner: false, isAdvertiserAccount: false, advertiserIds: null, permissionKeys: ['dashboard.view'] },
    };
    const seen = (u: typeof users['대표']) => work.items
      .filter(i => canSeeCompanyWorkItem(i.key, { canSettle: canSeeSettlement(u), canDashboard: canOpenDashboard(u) }))
      .map(i => i.label);
    // 사내 채팅은 서버 스위치·채팅 권한으로 따로 거릅니다(useVisibleMenuGroups의 chatAllowed).
    const daily = ['사내 채팅', '일정·할 일', '메일', '광고계정 장부', '업무요청', '지출요청', '근태관리'];
    expect(seen(users.대표)).toEqual(['통합 대시보드', '사내 채팅', '일정·할 일', '메일', '광고계정 장부', '업무요청', '지출요청', '근태관리', '정산', '원장·손익']);
    expect(seen(users.정산담당)).toEqual(seen(users.대표));
    expect(seen(users.대시보드권한)).toEqual(['통합 대시보드', ...daily]);
    expect(seen(users.일반직원)).toEqual(daily);
  });
  it('예전 업무·회사 전체 메뉴 노출 설정을 이어받는다', async () => {
    const { isMainMenuVisible, UNIVERSE_MAIN_MENU_LABELS } = await import('../data/universeMenu');
    expect(UNIVERSE_MAIN_MENU_LABELS).toContain('회사 업무');
    expect(UNIVERSE_MAIN_MENU_LABELS).not.toContain('업무');
    expect(UNIVERSE_MAIN_MENU_LABELS).not.toContain('회사 전체');
    expect(isMainMenuVisible({}, '회사 업무')).toBe(true);
    expect(isMainMenuVisible({ '업무': false, '회사 전체': false }, '회사 업무')).toBe(false);
    expect(isMainMenuVisible({ '업무': false, '회사 전체': true }, '회사 업무')).toBe(true);
    expect(isMainMenuVisible({ '업무': false, '회사 업무': true }, '회사 업무')).toBe(true);
  });
  it('첫 화면(홈)은 그대로', () => {
    expect(activeUniverseGroup('/home')).toBe('home');
  });
});

describe('직원별 업무 이름 맞추기', async () => {
  const { peopleRows, PEOPLE_COLUMNS } = await import('../../lib/hub/dashboard/adapters.mjs');
  it('이름이 한 명과 맞으면 그 직원 줄, 같은 이름이 둘이면 확인 필요, 0건 직원도 보임', () => {
    const staff = [{ key: 'owner', name: '대표' }, { key: 'u1', name: '윤지영' }, { key: 'u2', name: '김민수' }, { key: 'u3', name: '김민수' }, { key: 'u4', name: '이선훈' }];
    const rows = peopleRows({ requests: [{ name: '윤지영', count: 3 }, { name: '김민수', count: 2 }, { name: '퇴사자', count: 1 }], reportChecks: [{ name: ' 윤지영 ', count: 4 }] }, staff, PEOPLE_COLUMNS);
    const yoon = rows.find(r => r.key === 'u1')!;
    expect(yoon.counts).toMatchObject({ requests: 3, reportChecks: 4 });
    const kim = rows.find(r => r.name === '김민수')!;
    expect(kim).toMatchObject({ key: 'name:김민수', ambiguous: true });
    expect(rows.find(r => r.key === 'u4')!.counts.requests).toBe(0);
    expect(rows.find(r => r.name === '퇴사자')!.counts.requests).toBe(1);
    expect(rows[0].key).toBe('u1'); // 많이 처리한 순
  });
});

describe('통합 대시보드 매출·비용·이익 칸 정리', async () => {
  const { sharedNoteParts } = await import('../control/DashboardPage');
  const card = (key: string, value: number | null, note: string) => ({ key, label: key, unit: 'won', value, unitLabel: '원', compare: 0, state: 'partial' as const, source: '통합 원장', note, link: '/company/finance' });
  it('모든 칸에 같은 출처·메모는 한 번만 묶음 위로, 칸마다 다른 부분만 칸에 남긴다', () => {
    const base = '2026-12 원장 기준(달 전체) · 확정 전 초안 포함(매출 0원, 비용 44,000원)';
    const cards = [card('rev', 0, base), card('cost', 44000, base), card('contribution', 0, base), card('net', -44000, `${base} · 공통비(사업에 배분하지 않은 비용) 44,000원 포함`)];
    expect(sharedNoteParts(cards)).toEqual(['통합 원장', '2026-12 원장 기준(달 전체)', '확정 전 초안 포함(매출 0원, 비용 44,000원)']);
  });
  it('칸이 하나뿐이거나 메모가 다르면 묶지 않는다', () => {
    expect(sharedNoteParts([card('a', 1, 'x')])).toEqual([]);
    expect(sharedNoteParts([{ ...card('a', 1, 'x'), source: null }, { ...card('b', 2, 'y'), source: null }])).toEqual([]);
  });
});

describe('보고 체크는 보고서 탭으로(직원만)', async () => {
  const { withoutStaffOnlyTabs } = await import('../layouts/useVisibleMenuGroups');
  const { advertiserGroupsFromKeys, defaultAdvertiserMenuKeys } = await import('../data/advertiserMenu');
  const report = universeMenuGroups.flatMap(g => g.items).find(i => i.key === 'report-center')!;
  it('보고서 탭에 보고 체크가 있고, 주소는 예전 그대로', () => {
    expect(report.tabs!.map(t => t.label)).toEqual(['데일리 보고', '시트 데일리 보고', '보고 체크', '광고 보고서', '운영 기획안', '클로드 초안']);
    expect(report.tabs!.find(t => t.key === 'claude-drafts')).toMatchObject({ path: '/claude-drafts', staffOnly: true });
    expect(report.tabs!.find(t => t.key === 'report-checks')).toMatchObject({ path: '/work/report-checks', staffOnly: true });
    expect(activeUniverseGroup('/work/report-checks')).toBe('insights');
    expect(universeMenuTabsFor('/work/report-checks')?.map(t => t.key)).toContain('daily-report');
    expect(universeMenuGroups.find(g => g.key === 'work')!.items.some(i => i.key === 'report-checks')).toBe(false);
  });
  it('직원이 아니면(광고주 한 곳만 보는 팀원) 보고 체크 탭이 안 보인다', () => {
    expect(withoutStaffOnlyTabs(report, true).tabs!.some(t => t.key === 'report-checks')).toBe(true);
    expect(withoutStaffOnlyTabs(report, false).tabs!.some(t => t.key === 'report-checks')).toBe(false);
    expect(withoutStaffOnlyTabs(report, false).tabs!.length).toBe(report.tabs!.length - 2); // 보고 체크·클로드 초안
  });
  it('광고주 계정 메뉴에는 어떤 등급이든 보고 체크가 없다', () => {
    for (const tier of [0, 1, 2, 3, 4]) {
      const items = advertiserGroupsFromKeys(defaultAdvertiserMenuKeys(tier)).flatMap(g => g.items);
      expect(items.flatMap(i => [i.key, ...(i.tabs || []).map(t => t.key)])).not.toContain('report-checks');
    }
  });
  it('업무요청·지출요청, 정산·원장·손익 아이콘이 서로 다르다', () => {
    const work = universeMenuGroups.find(g => g.key === 'work')!;
    const icon = (k: string) => work.items.find(i => i.key === k)!.icon;
    expect(icon('work-requests')).not.toBe(icon('expense-requests'));
    expect(icon('commission-settlement')).not.toBe(icon('finance-ledger'));
  });
});

describe('통합 대시보드·원장·손익에는 상단 광고주 선택이 없다', async () => {
  const { shouldShowFilterBar } = await import('../data/sidebarMenuItems');
  it('통합 대시보드에서는 숨기고, 다른 화면은 그대로', () => {
    expect(shouldShowFilterBar('/company/dashboard')).toBe(false);
    expect(shouldShowFilterBar('/work/ledger')).toBe(false);
    expect(shouldShowFilterBar('/company/finance')).toBe(false);
    expect(shouldShowFilterBar('/company/finance/periods')).toBe(false);
    expect(shouldShowFilterBar('/dashboard')).toBe(true);
    expect(shouldShowFilterBar('/commission-settlement')).toBe(true);
  });
  it('대시보드 화면과 API는 광고주 선택을 읽지 않는다', async () => {
    const fs = await import('node:fs');
    for (const f of ['src/control/DashboardPage.tsx', 'src/control/dashboardApi.ts', 'src/control/FinancePage.tsx', 'src/control/financeApi.ts']) {
      expect(fs.readFileSync(f, 'utf8')).not.toMatch(/useAdvertiserFilter|matchesAdvertiserFilter|data-advertiser-name/);
    }
  });
});

describe('서비스 메뉴는 HOWTOM HQ 아래로', async () => {
  const { hqMenu, isHqGroupKey } = await import('../data/universeMenu');
  const pick = (keys: string[]) => universeMenuGroups.filter(g => keys.includes(g.key));
  it('회사 업무와 서비스가 HQ 메뉴에 함께 들어간다', async () => {
    const hq = hqMenu(universeMenuGroups);
    expect(hq.items.map(i => i.key)[0]).toBe('company-dashboard');
    expect(hq.services.map(g => g.label)).toEqual(['HOWTO CAR', 'HOWTO PLAY', '그린바스켓']);
    const { isMainMenuVisible } = await import('../data/universeMenu');
    expect(isMainMenuVisible({ '하우투카': false }, 'HOWTO CAR')).toBe(false);
    expect(isMainMenuVisible({}, 'HOWTO CAR')).toBe(true);
    expect(hq.entryPath).toBe('/company/dashboard');
    for (const p of ['/howtocar/leads', '/howtocar/referral', '/howtoplay/inquiries', '/work/ledger', '/company/finance']) expect(isHqGroupKey(activeUniverseGroup(p))).toBe(true);
    for (const p of ['/home', '/dashboard', '/advertisers', '/settings']) expect(isHqGroupKey(activeUniverseGroup(p))).toBe(false);
  });
  it('보는 메뉴는 그대로: 그룹이 안 보이는 계정에는 HQ에도 안 생긴다', () => {
    // 하우투카 권한이 없는 직원: 넘겨받은 메뉴에 하우투카가 없으면 HQ에도 없음
    const hq = hqMenu(pick(['work', 'howtoplay']));
    expect(hq.services.map(g => g.key)).toEqual(['howtoplay']);
    // 회사 업무가 안 보이고 서비스만 보이면 첫 서비스 화면으로 들어감
    expect(hqMenu(pick(['howtocar', 'greenbasket'])).entryPath).toBe('/howtocar/leads');
    // 들어갈 내부 화면이 없으면(그린바스켓 새 탭 링크만) HQ를 열지 않음 → 서비스는 유니버스 메뉴에 남음
    expect(hqMenu(pick(['greenbasket'])).entryPath).toBeNull();
    // 광고주 계정처럼 아무것도 없으면 HQ 없음
    expect(hqMenu(pick(['insights'])).entryPath).toBeNull();
  });
});

describe('HQ 화면은 브라우저 탭 이름·아이콘이 다르다', async () => {
  const { browserTabFor, tabIconFor } = await import('../data/universeMenu');
  it('HQ 화면: HOWTOM HQ · 화면 이름, 검은 H 아이콘', () => {
    expect(browserTabFor('/company/dashboard')).toEqual({ title: 'HOWTOM HQ · 통합 대시보드', icon: '/favicon-hq.svg' });
    expect(browserTabFor('/work/expenses/greenbasket').title).toBe('HOWTOM HQ · 지출요청 · 그린바스켓');
    expect(browserTabFor('/work/expenses').title).toBe('HOWTOM HQ · 지출요청');
    expect(browserTabFor('/howtocar/leads')).toEqual({ title: 'HOWTOM HQ · 상담 DB', icon: '/favicon-hq.svg' });
    expect(browserTabFor('/howtoplay/inquiries').title).toBe('HOWTOM HQ · 문의 확인');
  });
  it('안 읽은 채팅이 있으면 HQ 탭 아이콘만 빨간 점', () => {
    expect(tabIconFor('/work/chat', true)).toBe('/favicon-hq-unread.svg');
    expect(tabIconFor('/work/chat', false)).toBe('/favicon-hq.svg');
    expect(tabIconFor('/dashboard', true)).toBe('/favicon-universe.svg');
  });
  it('유니버스 화면은 예전 그대로', () => {
    for (const p of ['/home', '/dashboard', '/daily-report', '/work/report-checks', '/settings/control/team']) {
      expect(browserTabFor(p)).toEqual({ title: 'HOWTOM 유니버스', icon: '/favicon-universe.svg' });
    }
  });
});

describe('HQ 대메뉴(홈·소통·업무·재무)', () => {
  const work = universeMenuGroups.find(group => group.key === 'work')!.items;
  const shape = (items: typeof work) => hqSections(items).map(section => [section.label, section.items.map(item => item.label)]);
  it('회사 업무 항목을 빠짐없이 한 번씩 묶음', () => {
    expect(shape(work)).toEqual([
      ['홈', ['통합 대시보드']],
      ['소통', ['사내 채팅', '메일', '일정·할 일']],
      ['업무', ['업무요청', '지출요청', '근태관리']],
      ['재무', ['광고계정 장부', '정산', '원장·손익']],
    ]);
    expect(HQ_SECTIONS.flatMap(section => section.itemKeys).sort()).toEqual(work.map(item => item.key).sort());
  });
  it('볼 수 없는 항목은 빠지고, 빈 대메뉴는 숨김', () => {
    const staffItems = work.filter(item => !['company-dashboard', 'commission-settlement', 'finance-ledger'].includes(item.key));
    expect(shape(staffItems).map(([label]) => label)).toEqual(['소통', '업무', '재무']);
    expect(shape(staffItems).at(-1)).toEqual(['재무', ['광고계정 장부']]);
    expect(shape(staffItems.filter(item => item.key !== 'ad-ledger')).map(([label]) => label)).toEqual(['소통', '업무']);
  });
  it('묶음에 없는 새 항목은 업무에 보임', () => {
    expect(shape([{ key: 'new-one', label: '새 메뉴', path: '/work/new-one' }])).toEqual([['업무', ['새 메뉴']]]);
  });
});
