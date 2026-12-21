import { describe, expect, it } from 'vitest';
import {
  parseBoardTitle, parseBoardPaste, parseCommission, normalizeMedia, normalizeEntryInput, normalizePartnerInput,
  canViewLedger, canEditLedger, changedFields, planLedgerCleanup, planBoardImport, expandBoardRow, duplicateIds, entryFromRow, ledgerExportTable, describeLedgerHistory,
} from '../../lib/adLedger.mjs';
import { describeAdvertiserActivity, ADVERTISER_ACTIVITY_ACTIONS } from '../../lib/advertiserActivity.mjs';
import { filterLedgerEntries, groupLedgerEntries, ledgerDuplicateIds, emptyLedgerFilters, paginateLedgerGroups, type LedgerEntry } from '../control/adLedgerApi';

describe('게시판 제목 읽기', () => {
  it('6칸: 매체 / 회사명 / 계정 아이디 / yes / 영업 경로 / 수수료', () => {
    const r = parseBoardTitle('네이버 / 주식회사 수림굴비 / 1933239 / yes / 아토모스 / 이선훈 수수료지급')!;
    expect(r).toMatchObject({
      media: '네이버', advertiserName: '주식회사 수림굴비', loginId: '', accountNo: '1933239', taxMode: 'yes',
      partnerName: '아토모스', commissionMode: 'fee', commissionRecipient: '이선훈',
    });
    expect(r.warnings).toEqual([]);
  });
  it('로그인 ID만 있는 줄과 X(수수료 없음)', () => {
    const r = parseBoardTitle('• advoost / kyulegoeun_bc:naver / 261365 / yes / 크레티즈 / X')!;
    expect(r).toMatchObject({ media: 'advoost', advertiserName: 'kyulegoeun_bc:naver', loginId: 'kyulegoeun_bc:naver', accountNo: '261365', partnerName: '크레티즈', commissionMode: 'none', commissionRecipient: '' });
  });
  it('7칸: 회사명과 로그인 ID가 따로 있고 개인지급', () => {
    const r = parseBoardTitle('GFA / (주)아트뮤코리아 / barewall (208737) / 1809312 / yes / 이상근 / 이주연 개인지급')!;
    expect(r).toMatchObject({ media: 'GFA', advertiserName: '(주)아트뮤코리아', loginId: 'barewall (208737)', accountNo: '1809312', taxMode: 'yes', partnerName: '이상근', commissionMode: 'personal', commissionRecipient: '이주연' });
  });
  it('세금계산서 안 받음(no)', () => {
    const r = parseBoardTitle('네이버 / 미담상회 / 722851 / no / 아토모스 / X')!;
    expect(r.taxMode).toBe('no');
    expect(r.partnerName).toBe('아토모스');
  });
  it('yes 칸이 없으면 안내를 붙이고 순서대로 읽음', () => {
    const r = parseBoardTitle('네이버 / 미담상회 / 722851 / 아토모스 / X')!;
    expect(r).toMatchObject({ accountNo: '722851', partnerName: '아토모스', taxMode: 'no', commissionMode: 'none' });
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it('슬래시가 없으면 읽지 않음', () => {
    expect(parseBoardTitle('이선훈 · 2026. 12. 18 · 읽음 2')).toBeNull();
    expect(parseBoardTitle('그냥 메모')).toBeNull();
  });
  it('실제 게시판에 있던 여러 형식', () => {
    const t = (line: string) => parseBoardTitle(line)!;
    expect(t('GFA / jnreturnfarm_seoul / 386345 / 위임 / 아토모스 / X')).toMatchObject({ accountNo: '386345', taxMode: 'delegated', partnerName: '아토모스', commissionMode: 'none', warnings: [] });
    expect(t('Advoost / 주식회사행복을파는사람들 / 1278669 / yas / 아토모스 / x')).toMatchObject({ media: 'advoost', taxMode: 'yes', commissionMode: 'none' });
    expect(t('네이버 / AX Solutions (주식회사 크림) / 2585114 / 발행완료 / 이상근 / x')).toMatchObject({ taxMode: 'yes', partnerName: '이상근' });
    expect(t('구글 / 맵따구 [아토모스] / 381-632-9213 / - / 아토모스 / X')).toMatchObject({ accountNo: '381-632-9213', taxMode: 'no', partnerName: '아토모스', commissionMode: 'none' });
    expect(t('네이버 / 퀴네앤드나겔[가야디지털마케팅] / kuehnenagelkr:naver / x / 구본세 / X')).toMatchObject({ advertiserName: '퀴네앤드나겔[가야디지털마케팅]', accountNo: 'kuehnenagelkr:naver', taxMode: 'no', partnerName: '구본세' });
    expect(t('advoost / 전라도청년 / jeollayouth / 1810223 / yes / 이선훈 / 사업자 지급')).toMatchObject({ advertiserName: '전라도청년', loginId: 'jeollayouth', accountNo: '1810223', commissionMode: 'business', commissionRecipient: '' });
    expect(t('네이버 / 명성엘엔에프/바른제사[바른고사](차림) / mslnf2017(1231367) / 1930578 / 위임 / 이상근 / 고재현 사업자지급'))
      .toMatchObject({ advertiserName: '명성엘엔에프 / 바른제사[바른고사](차림)', loginId: 'mslnf2017(1231367)', accountNo: '1930578', taxMode: 'delegated', partnerName: '이상근', commissionMode: 'business', commissionRecipient: '고재현' });
    expect(t('네이버 / 아사라베이커리 탑동점 (3241234) / yes / 고재현 / 김민영 수수료지급')).toMatchObject({ advertiserName: '아사라베이커리 탑동점', accountNo: '3241234', taxMode: 'yes', partnerName: '고재현', commissionRecipient: '김민영' });
    expect(t('네이버 / 미래영상 1889161 / yes / 여인동 / x')).toMatchObject({ advertiserName: '미래영상', accountNo: '1889161', partnerName: '여인동' });
    const short = t('네이버 / 메가스토어약국 / 2346386 / yes / 아토모스');
    expect(short).toMatchObject({ accountNo: '2346386', taxMode: 'yes', partnerName: '아토모스', commissionMode: 'none' });
    expect(short.warnings.length).toBe(1);
    expect(t('인스타그램 / 갈비연 / galbiyeon / yes / 도반글로벌 / 최시윤')).toMatchObject({ media: 'Meta', commissionMode: 'fee', commissionRecipient: '최시윤', warnings: [] });
    expect(t('페이스북10% / A사 / 123 / yes / B / X')).toMatchObject({ media: 'Meta', memo: '매체 칸: 페이스북10%' });
    expect(t('advoost / kyulegoeun_bc:naver / 261365 / yes / 크레티즈 \u200b/ X')).toMatchObject({ partnerName: '크레티즈', commissionMode: 'none' });
  });
  it('영업 경로가 세금계산서 칸 앞에 적힌 줄, 영업 경로 없이 수수료만 있는 줄', () => {
    expect(parseBoardTitle('네이버 / 기성 / akswlsdldi:naver (1865723) / 여인동 / yes / X')).toMatchObject({ advertiserName: '기성', accountNo: 'akswlsdldi:naver (1865723)', partnerName: '여인동', commissionMode: 'none', taxMode: 'yes', warnings: [] });
    expect(parseBoardTitle('ADN / 퍼스트브릿지엠앤씨 / firstbridge / 위임 /  구본세\u200b / X / 이슈있음')).toMatchObject({ accountNo: 'firstbridge', taxMode: 'delegated', partnerName: '구본세', commissionMode: 'none', memo: '수수료 칸: X / 이슈있음' });
    expect(parseBoardTitle('지그재그 / 에이티티 / - / 아토모스 / yes / x')).toMatchObject({ advertiserName: '에이티티', accountNo: '', partnerName: '아토모스' });
    expect(parseBoardTitle('네이버 / 한국에스미디어 / smedia5884:naver (3448646) / 2059601 / yes / 이선훈 수수료지급'))
      .toMatchObject({ loginId: 'smedia5884:naver (3448646)', accountNo: '2059601', partnerName: '', commissionMode: 'fee', commissionRecipient: '이선훈' });
  });
  it('모르는 수수료 문구는 메모로 옮기고 알림', () => {
    const r = parseBoardTitle('네이버 / A사 / 1 / yes / B / 월 10만원')!;
    expect(r).toMatchObject({ commissionMode: 'fee', commissionRecipient: '', memo: '수수료 칸: 월 10만원' });
    expect(r.warnings.some(w => w.includes('수수료'))).toBe(true);
    expect(parseBoardTitle('GFA / 클릭앤퍼니 / 1373148 / yes / 엘루션 / X (이슈있음)')).toMatchObject({ commissionMode: 'none', memo: '수수료 칸: X (이슈있음)' });
    expect(parseBoardTitle('GFA / 아트뮤코리아 / 65595 / yes / 이상근 / 이주연(아트뮤)')).toMatchObject({ commissionRecipient: '이주연', memo: '수수료 칸: 이주연(아트뮤)' });
  });
});

describe('붙여넣기 여러 줄', () => {
  it('올린 사람·날짜 줄을 바로 위 제목에 붙이고 빈 줄·읽음 줄은 무시', () => {
    const text = [
      '네이버 / 주식회사 수림굴비 / 1933239 / yes / 아토모스 / 이선훈 수수료지급',
      '',
      '이선훈 · 2026. 12. 18 · 읽음 2',
      '• GFA / kyulegoeun_bc:naver / 261365 / yes / 크레티즈 / X',
      '이선훈 · 2026. 12. 9 · 읽음 1',
      '광고관리',
    ].join('\n');
    const { rows, skipped } = parseBoardPaste(text);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ registeredBy: '이선훈', registeredOn: '2026-12-18' });
    expect(rows[1]).toMatchObject({ media: 'GFA', registeredOn: '2026-12-09' });
    expect(skipped).toEqual(['광고관리']);
  });
});

describe('칸 값 정리', () => {
  it('매체 표기 맞추기', () => {
    expect(normalizeMedia('NAVER')).toBe('네이버');
    expect(normalizeMedia('gfa')).toBe('GFA');
    expect(normalizeMedia('애드부스트')).toBe('advoost');
    expect(normalizeMedia('토스')).toBe('토스');
  });
  it('수수료', () => {
    expect(parseCommission('X')).toMatchObject({ mode: 'none' });
    expect(parseCommission('이선훈 수수료지급')).toMatchObject({ mode: 'fee', recipient: '이선훈' });
    expect(parseCommission('이주연 개인 지급')).toMatchObject({ mode: 'personal', recipient: '이주연' });
  });
  it('저장 값 검사', () => {
    expect(normalizeEntryInput({ media: '', advertiserName: 'A' }).error).toBeTruthy();
    expect(normalizeEntryInput({ media: '네이버', advertiserName: '' }).error).toBeTruthy();
    expect(normalizeEntryInput({ media: '네이버', advertiserName: 'A', registeredOn: '2026-13-40' }).error).toBeTruthy();
    expect(normalizeEntryInput({ media: '네이버', advertiserName: 'A', advertiserId: 'nope' }).error).toBeTruthy();
    const ok = normalizeEntryInput({ media: 'naver', advertiserName: ' A사 ', commissionMode: 'none', commissionRecipient: '누구', taxInvoice: true, status: 'weird' });
    expect(normalizeEntryInput({ media: '네이버', advertiserName: 'A', taxMode: 'delegated' }).value?.taxMode).toBe('delegated');
    expect(ok.value).toMatchObject({ media: '네이버', advertiserName: 'A사', commissionRecipient: null, taxMode: 'yes', status: 'active' });
    expect(normalizePartnerInput({ name: '아토모스', kind: 'agency' }).value).toMatchObject({ name: '아토모스', kind: 'agency' });
    expect(normalizePartnerInput({ name: 'x', kind: 'hack' }).value?.kind).toBe('unknown');
    expect(normalizePartnerInput({ name: ' ' }).error).toBeTruthy();
  });
});

describe('매체 이름과 장부 정리', () => {
  it('여러 매체·% 정리', () => {
    expect(normalizeMedia('페이스북,구글')).toBe('Meta, 구글');
    expect(normalizeMedia('카카오브랜드검색')).toBe('카카오 브랜드검색');
    expect(normalizeMedia('ADN아크로스')).toBe('ADN 아크로스');
  });
  const base = {
    loginId: '', taxMode: 'yes', partnerId: '', partnerName: '이선훈', partnerKind: 'unknown', commissionMode: 'none', commissionRecipient: '',
    status: 'active', memo: '', registeredBy: '', registeredOn: '', advertiserId: '', advertiserLinkedName: '',
  };
  it('가져온 줄을 다시 읽되 줄을 합치거나 지우지 않음', () => {
    const t0 = '2026-12-21T01:00:00Z';
    const rows = [
      // 예전 방식으로 들어간 줄(매체에 % 그대로, 등록일 없음)
      { ...base, id: 'old', media: '페이스북, 구글10%', advertiserName: '땡큐파머스', accountNo: '406545493512006', source: 'import', sourceText: '페이스북, 구글10% / 땡큐파머스 / 406545493512006 / yes / 이선훈 / X', createdAt: t0, updatedAt: t0 },
      { ...base, id: 'new', media: '페이스북,구글', advertiserName: '땡큐파머스', accountNo: '406545493512006', memo: '매체 칸: 페이스북,구글10%', registeredOn: '2026-12-07', registeredBy: '이선훈', source: 'import', sourceText: '페이스북,구글10% / 땡큐파머스 / 406545493512006 / yes / 이선훈 / X', createdAt: t0, updatedAt: t0 },
      // 예전 방식에서 위임이 영업 경로로 잘못 들어간 줄
      { ...base, id: 'deleg', media: 'GFA', advertiserName: 'jnreturnfarm_seoul', accountNo: '386345', partnerName: '위임', taxMode: 'no', commissionMode: 'fee', commissionRecipient: '아토모스 / X', source: 'import', sourceText: 'GFA / jnreturnfarm_seoul / 386345 / 위임 / 아토모스 / X', createdAt: t0, updatedAt: t0 },
      // 가져온 뒤 직접 고친 줄은 다시 읽지 않음
      { ...base, id: 'edited', media: '네이버', advertiserName: '직접 고침', accountNo: '1', partnerName: '바꾼 경로', source: 'import', sourceText: '네이버 / 원래 / 1 / yes / 원래경로 / X', createdAt: t0, updatedAt: '2026-12-21T02:00:00Z' },
      // 직접 넣은 줄은 매체만 맞춤
      { ...base, id: 'manual', media: '페이스북 15%', advertiserName: 'B사', accountNo: '9', source: 'manual', sourceText: '', createdAt: t0, updatedAt: t0 },
    ];
    const plan = planLedgerCleanup(rows);
    expect(plan.deletes).toEqual([]);
    const byId = Object.fromEntries(plan.updates.map(u => [u.id, u]));
    // 한 글에 매체가 둘인 줄은 여기서 고치지 않고, 백업 zip을 다시 올릴 때 매체마다 한 줄로 나눠요.
    expect(byId.old).toBeUndefined();
    expect(byId.new).toBeUndefined();
    expect(byId.deleg.after).toMatchObject({ taxMode: 'delegated', partnerName: '아토모스', commissionMode: 'none', commissionRecipient: '' });
    expect(byId.edited).toBeUndefined();
    expect(plan.editedSkipped).toBe(1);
    expect(byId.manual.after).toMatchObject({ media: 'Meta', memo: '매체 칸: 페이스북 15%' });
    expect(plan.partnerNames).toContain('아토모스');
    expect(planLedgerCleanup(rows.map(r => ({ ...r, ...(plan.updates.find(u => u.id === r.id)?.after ?? {}) }))).updates.filter(u => u.id !== 'manual')).toEqual([]);
  });
});

describe('누가 보나', () => {
  const has = (keys: string[]) => (_u: unknown, k: string) => keys.includes(k);
  it('전체 광고주 직원만, 광고주 계정·일부 담당 팀원은 못 봄', () => {
    expect(canViewLedger({ isOwner: true }, has([]))).toBe(true);
    expect(canViewLedger({ advertiserIds: null }, has(['advertisers.view']))).toBe(true);
    expect(canViewLedger({ advertiserIds: ['a1'] }, has(['advertisers.manage']))).toBe(false);
    expect(canViewLedger({ isAdvertiserAccount: true, advertiserIds: ['a1'] }, has(['advertisers.manage']))).toBe(false);
    expect(canViewLedger({ advertiserIds: null }, has([]))).toBe(false);
    expect(canViewLedger(null, has([]))).toBe(false);
  });
  it('고치기는 광고주 관리 권한', () => {
    expect(canEditLedger({ advertiserIds: null }, has(['advertisers.view']))).toBe(false);
    expect(canEditLedger({ advertiserIds: null }, has(['advertisers.manage']))).toBe(true);
    expect(canEditLedger({ isOwner: true }, has([]))).toBe(true);
  });
});

describe('기록·엑셀', () => {
  const row = {
    id: 'e1', media: '네이버', advertiser_name: 'A사', login_id: null, account_no: '123', tax_invoice: true, partner_id: 'p1',
    partner_name: '아토모스', partner_kind: 'agency', commission_mode: 'fee', commission_recipient: '이선훈', status: 'active', memo: '=1+1',
    registered_by: '이선훈', tax_mode: 'yes', registered_on: new Date(2026, 11, 18), advertiser_id: null, linked_advertiser_name: null, source: 'import',
  };
  it('행 변환과 바뀐 칸', () => {
    const e = entryFromRow(row);
    expect(e).toMatchObject({ registeredOn: '2026-12-18', loginId: '', partnerName: '아토모스', taxMode: 'yes' });
    expect(changedFields(e, { ...e, status: 'stopped', memo: '새 메모' })).toEqual(['상태', '메모']);
    expect(changedFields(e, { ...e })).toEqual([]);
  });
  it('엑셀은 수식이 되지 않게 글자로', () => {
    const table = ledgerExportTable([entryFromRow(row)]);
    expect(table[0][0]).toBe('매체');
    expect(table[1]).toContain("'=1+1");
    expect(table[0][2]).toBe('사업자등록번호');
    expect(table[1][5]).toBe('받음');
    expect(table[1][7]).toBe('대대행사');
  });
  it('변경 기록 문장', () => {
    expect(describeLedgerHistory({ id: 3, action: 'ad_ledger_imported', data: { count: 5, skipped: 2, actorName: '하우투엠' } }))
      .toMatchObject({ title: '게시판에서 5건 가져옴', detail: '같은 매체·계정 아이디가 있어 2건 건너뜀', actor: '하우투엠' });
    expect(describeLedgerHistory({ id: 4, action: 'ad_ledger_updated', data: { media: '네이버', advertiserName: 'A사', accountNo: '123', changes: ['상태'] } }).title).toBe('네이버 · A사 · 123 수정');
  });
  it('유니버스 광고주 활동 기록에 연결이 보임', () => {
    expect(ADVERTISER_ACTIVITY_ACTIONS).toContain('ad_ledger_linked');
    const d = describeAdvertiserActivity({ id: 1, action: 'ad_ledger_linked', data: { media: 'GFA', advertiserName: 'A사', accountNo: '9', actorName: '하우투엠' } });
    expect(d).toMatchObject({ category: 'connection', title: '광고계정 장부와 연결', detail: 'GFA · A사 · 9' });
  });
});

describe('화면 필터·묶기', () => {
  const base: LedgerEntry = {
    id: '1', media: '네이버', advertiserName: 'kyulegoeun_bc:naver', loginId: 'kyulegoeun_bc:naver', accountNo: '261365', taxMode: 'yes',
    partnerId: 'p2', partnerName: '크레티즈', partnerKind: 'agency', commissionMode: 'none', commissionRecipient: '', status: 'active',
    memo: '', registeredBy: '이선훈', registeredOn: '2026-12-09', advertiserId: '', advertiserLinkedName: '', source: 'import',
  };
  const list: LedgerEntry[] = [
    base,
    { ...base, id: '2', media: 'GFA' },
    { ...base, id: '3', media: 'advoost' },
    { ...base, id: '4', media: '네이버', advertiserName: '주식회사 수림굴비', loginId: '', accountNo: '1933239', partnerId: 'p1', partnerName: '아토모스', commissionMode: 'fee', commissionRecipient: '이선훈' },
    { ...base, id: '5', media: 'GFA', advertiserName: '미담상회', accountNo: '', taxMode: 'no', partnerId: '', partnerName: '', status: 'stopped' },
  ];
  it('같은 광고주 이름은 한 묶음', () => {
    const g = groupLedgerEntries(list);
    expect(g).toHaveLength(3);
    expect(g[0].entries.map(e => e.media)).toEqual(['네이버', 'GFA', 'advoost']);
  });
  it('광고주 이름이 같으면 계정 아이디가 달라도 한 묶음, 이름이 다르면 따로', () => {
    const same = groupLedgerEntries([
      { ...base, id: 'a', advertiserName: '땡큐파머스', media: 'Meta', accountNo: '406545493512006' },
      { ...base, id: 'b', advertiserName: '(주) 땡큐파머스', media: '구글', accountNo: '756-704-4709' },
    ]);
    expect(same).toHaveLength(1);
    const g = groupLedgerEntries([
      { ...base, id: 'a', advertiserName: '대감님김치', accountNo: '2046156' },
      { ...base, id: 'b', advertiserName: '수라상김치', accountNo: '2046156', media: 'GFA' },
    ]);
    expect(g).toHaveLength(2);
  });
  it('쪽 나누기: 묶음이 두 쪽에 걸치지 않음', () => {
    const groupsOf = (sizes: number[]) => sizes.map((n, i) => ({ key: String(i), entries: Array.from({ length: n }, (_, j) => j) }));
    const pages = paginateLedgerGroups(groupsOf([1, 1, 3, 15, 2, 1, 25, 1]), 20);
    expect(pages.map(p => p.map(g => g.entries.length))).toEqual([[1, 1, 3, 15], [2, 1], [25], [1]]);
    expect(paginateLedgerGroups([], 20)).toEqual([]);
    expect(paginateLedgerGroups(groupsOf(Array(45).fill(1)), 20).map(p => p.length)).toEqual([20, 20, 5]);
  });
  it('필터', () => {
    expect(filterLedgerEntries(list, { ...emptyLedgerFilters, media: 'GFA' }).map(e => e.id)).toEqual(['2', '5']);
    expect(filterLedgerEntries(list, { ...emptyLedgerFilters, tax: 'no' }).map(e => e.id)).toEqual(['5']);
    expect(filterLedgerEntries(list, { ...emptyLedgerFilters, tax: 'delegated' }).map(e => e.id)).toEqual([]);
    expect(filterLedgerEntries(list, { ...emptyLedgerFilters, recipient: '이선훈' }).map(e => e.id)).toEqual(['4']);
    expect(filterLedgerEntries(list, { ...emptyLedgerFilters, partnerId: '__none' }).map(e => e.id)).toEqual(['5']);
    expect(filterLedgerEntries(list, { ...emptyLedgerFilters, status: 'stopped' }).map(e => e.id)).toEqual(['5']);
    expect(filterLedgerEntries(list, { ...emptyLedgerFilters, query: '수림' }).map(e => e.id)).toEqual(['4']);
  });
  it('중복 의심: 같은 매체·계정 아이디가 두 줄 이상일 때만, 지우지 않고 표시', () => {
    const rows = [...list, { ...base, id: '6', media: '네이버', advertiserName: '다른 이름' }];
    expect([...ledgerDuplicateIds(rows)].sort()).toEqual(['1', '6']);
    expect([...ledgerDuplicateIds(list)]).toEqual([]);
    expect(filterLedgerEntries(rows, { ...emptyLedgerFilters, duplicate: 'only' }).map(e => e.id)).toEqual(['1', '6']);
  });
});

describe('한 글 = 계정마다 한 줄, 다시 올리면 빠진 줄만', () => {
  it('매체가 둘이면 매체마다 한 줄', () => {
    const { rows } = parseBoardPaste('페이스북,구글10% / 땡큐파머스 /406545493512006 / yes / 이선훈 / x\n이선훈 · 2026. 12. 07 · 글 4070000000216499145');
    expect(rows.map(r => [r.media, r.accountNo, r.part, r.postId, r.registeredOn])).toEqual([
      ['Meta', '406545493512006', 0, '4070000000216499145', '2026-12-07'],
      ['구글', '406545493512006', 1, '4070000000216499145', '2026-12-07'],
    ]);
    expect(rows[0].warnings.join()).toContain('매체 2개');
  });
  it('계정이 둘이면 계정마다 한 줄', () => {
    const r = parseBoardTitle('네이버 / 광주대성학원: heeasu(756744), 디퀀텀: azterran33(2899697) (아이디 2개) / yes / 돌체파르니엔테 / 이선훈 수수료지급')!;
    expect(expandBoardRow(r).map(x => [x.advertiserName, x.loginId, x.accountNo, x.partnerName, x.commissionMode])).toEqual([
      ['광주대성학원', 'heeasu', '756744', '돌체파르니엔테', 'fee'],
      ['디퀀텀', 'azterran33', '2899697', '돌체파르니엔테', 'fee'],
    ]);
  });
  it('보통 글은 그대로 한 줄', () => {
    const r = parseBoardTitle('네이버 / 주식회사 수림굴비 / 1933239 / yes / 아토모스 / 이선훈 수수료지급')!;
    expect(expandBoardRow(r)).toHaveLength(1);
  });
  it('같은 계정 아이디가 이미 있어도 건너뛰지 않고 넣음(중복 의심), 같은 글은 다시 넣지 않음', () => {
    const text = [
      '네이버 / 굿엔카 / 742647589515343 / yes / 아토모스 / X', 'a · 2026. 12. 1 · 글 1000001',
      '네이버 / 렌다다이렉트 / 742647589515343 / yes / 아토모스 / X', 'a · 2025. 3. 1 · 글 1000002',
    ].join('\n');
    const { rows } = parseBoardPaste(text);
    const first = planBoardImport(rows, []);
    expect(first.statuses).toEqual(['new', 'new']);
    expect(first.sameAccount).toEqual([false, true]);
    const existing = rows.map((r, i) => ({ id: String(i), media: r.media, accountNo: r.accountNo, sourceText: r.sourceText, registeredOn: r.registeredOn, postId: r.postId, part: r.part }));
    expect(planBoardImport(rows, existing).statuses).toEqual(['already', 'already']);
  });
  it('글 번호 없이 들어간 예전 줄은 이어 두고, 빠진 줄만 새로 넣음', () => {
    const t0 = '2026-12-21T01:00:00Z';
    const { rows } = parseBoardPaste('페이스북,구글10% / 땡큐파머스 /406545493512006 / yes / 이선훈 / x\n이선훈 · 2026. 12. 07 · 글 4070000000216499145\n네이버 / 수림굴비 / 1933239 / yes / 아토모스 / X\nb · 2026. 12. 08 · 글 4070000000000000002');
    const existing = [
      { id: 'old', media: 'Meta, 구글', accountNo: '406545493512006', sourceText: '페이스북,구글10% / 땡큐파머스 /406545493512006 / yes / 이선훈 / x', registeredOn: '2026-12-07', postId: '', part: 0, source: 'import', createdAt: t0, updatedAt: t0 },
    ];
    const plan = planBoardImport(rows, existing);
    expect(plan.statuses).toEqual(['link', 'new', 'new']);
    expect(plan.links).toEqual([expect.objectContaining({ id: 'old', refresh: true })]);
    expect(plan.inserts.map(r => r.media)).toEqual(['구글', '네이버']);
  });
  it('붙여넣기(글 번호 없음): 같은 제목이 있으면 그 글 전체를 건너뜀', () => {
    const { rows } = parseBoardPaste('페이스북,구글 / 땡큐파머스 / 1 / yes / 이선훈 / x');
    expect(planBoardImport(rows, [{ id: 'x', media: 'Meta', accountNo: '1', sourceText: '페이스북,구글 / 땡큐파머스 / 1 / yes / 이선훈 / x', registeredOn: '', postId: '', part: 0 }]).statuses).toEqual(['already', 'already']);
  });
  it('서버 쪽 중복 의심 계산도 같음', () => {
    expect([...duplicateIds([{ id: 'a', media: 'GFA', accountNo: '1' }, { id: 'b', media: 'gfa', accountNo: '1' }, { id: 'c', media: 'GFA', accountNo: '' }])]).toEqual(['a', 'b']);
  });
});

describe('글자가 깨진 채 들어간 예전 줄', () => {
  it('깨진 자리(�)를 빼고 같은 제목·같은 날이면 그 줄과 이어 둠', () => {
    const { rows } = parseBoardPaste('GFA / 닥터디엣 / 22349 / yes / 아토모스 / X\nㄱ · 2024. 02. 19 · 글 4070000000133349884');
    const existing = [{ id: 'g', media: 'GFA', accountNo: '22349', sourceText: 'GFA / 닥터디엣 / 22349 / yes / 아토모\ufffd\ufffd / X', registeredOn: '2024-02-19', postId: '', part: 0 }];
    expect(planBoardImport(rows, existing).links).toEqual([expect.objectContaining({ id: 'g' })]);
    expect(planBoardImport(rows, [{ ...existing[0], registeredOn: '2023-01-01' }]).statuses).toEqual(['new']);
  });
});
