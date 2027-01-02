import { describe, expect, it } from 'vitest';
import { checkByRule, normalizeCheck, normalizePick, parseBudget, recommendByRule } from '../../rentcar/ai.mjs';
import { BRANDS, CARS, FULL, brandOf, fitOptions, isKnownModel, modelLabel, quote, trimsOf, won } from '../../rentcar/public/catalog.js';
import { CONSULT_STATUS as SERVER_CONSULT_STATUS, planConsultUpdate, planLeadUpdate, planPartnerAccount, planPartnerLeadUpdate, rentcarLeadView, rentcarPartnerCanCall, rentcarPartnerLeadView } from '../../lib/rentcarLeads.mjs';
import { CONSULT_STATUS, leadSummary, matchesQuery, type LeadBase } from '../features/howtocar/shared';
import { buildMemo, findCar, memoText } from '../features/howtocar/consultMemo';
import { isValidRefCode, parseCommission, payoutAmount } from '../../rentcar/referral.mjs';
import { parseMonthly } from '../pages/RentcarLeadsPage';
import { universeMenuGroups } from '../data/universeMenu';
import { shouldShowFilterBar } from '../data/sidebarMenuItems';

const base = { car: 'sorento', eng: 1, trim: 1, seat: 0, awd: 0, col: 0, opt: [] as string[] };

describe('하우투카 견적 계산', () => {
  it('트림과 옵션 가격을 더한다', () => {
    expect(quote({ ...base, opt: ['드라이브 와이즈', '파노라마 선루프'] })?.sum).toBe(4399 + 129 + 109);
    // 기아 가격표의 하이브리드 4WD 프레스티지 42,950,000원과 같아야 한다
    expect(quote({ ...base, trim: 0, awd: 1 })?.sum).toBe(4295);
  });
  it('고를 수 없는 조합은 계산하지 않는다', () => {
    expect(quote({ ...base, trim: 0, opt: ['드라이브 와이즈'] })).toBeNull(); // 클러스터 필요
    expect(quote({ ...base, trim: 0, opt: ['스마트 커넥트'] })).toBeNull();
    expect(quote({ ...base, opt: ['없는 옵션'] })).toBeNull();
    expect(quote({ ...base, car: 'carnival', awd: 1 })).toBeNull();
    expect(quote({ ...base, car: 'sportage', trim: 4, awd: 1 })).toBeNull();
    expect(quote({ ...base, car: 'constructor' })).toBeNull();
    expect(quote(null)).toBeNull();
  });
  it('모든 가격이 트림 수만큼 있고 필요한 옵션이 실제로 있다', () => {
    for (const c of Object.values(CARS) as any[]) {
      for (const row of [...c.eng, ...c.opt, ...c.colors]) expect(row[1], `${c.name} ${row[0]}`).toHaveLength(trimsOf(c).length);
      for (const o of c.opt) if (o[2]) expect(c.opt.some((x: any) => x[0] === o[2]), `${c.name} ${o[0]}`).toBe(true);
    }
    for (const [model, key] of Object.entries(FULL)) { expect(CARS).toHaveProperty(key as string); expect(Object.values(BRANDS).flat()).toContain(model); }
  });
});

describe('하우투카 수입차', () => {
  it('세부 모델은 한 연료에만 있고 출처와 기준일이 있다', () => {
    const imports = (Object.values(CARS) as any[]).filter(c => c.brand);
    expect(new Set(imports.map(c => c.brand))).toEqual(new Set(['BMW', '벤츠', '포르쉐', '테슬라', '폴스타']));
    for (const c of imports) {
      expect(new Set(c.trims).size, c.name).toBe(c.trims.length);
      c.trims.forEach((t: string, i: number) => expect(c.eng.filter((e: any) => e[1][i] > 3000), `${c.name} ${t}`).toHaveLength(1));
      expect(c.url).toMatch(/^https:/); expect(c.date).toMatch(/^20\d\d-\d\d/); expect(c.date.slice(0, 7) <= new Date(Date.now() + 86400000).toISOString().slice(0, 7), `${c.name} 기준일이 미래`).toBe(true); expect(c.src).toBeTruthy(); expect(brandOf(c)).toBe(c.brand);
    }
  });
  it('브랜드를 붙인 이름으로 견적과 신청을 남긴다', () => {
    expect(quote({ ...base, car: 'bmw3', eng: 0, trim: 0 })).toMatchObject({ car: 'BMW 3시리즈', engine: '가솔린', trim: '320i', sum: 6080 });
    expect(quote({ ...base, car: 'bmw3', eng: 1, trim: 0 })).toBeNull(); // 디젤에는 320i가 없다
    expect(quote({ ...base, car: 'polestar4', eng: 0, trim: 0, opt: ['나파 업그레이드'] })).toBeNull(); // 플러스 팩 필요
    expect(quote({ ...base, car: 'polestar4', eng: 0, trim: 0, opt: ['플러스 팩', '나파 업그레이드'] })?.sum).toBe(7690);
    expect([modelLabel('A5'), modelLabel('폴스타2'), modelLabel('모닝')]).toEqual(['아우디 A5', '폴스타2', '모닝']);
    expect(isKnownModel('A5')).toBe(true);
    expect([won(4399), won(10000), won(17120)]).toEqual(['4,399만 원', '1억 원', '1억 7,120만 원']);
    const all = Object.values(BRANDS).flat(); expect(new Set(all).size).toBe(all.length);
  });
  it('AI를 못 써도 말한 브랜드 안에서 고른다', () => {
    for (const p of recommendByRule('포르쉐 타고 싶어요').picks as any[]) expect(quote(p.selection)!.car).toMatch(/^포르쉐/);
    expect(recommendByRule('테슬라 6천만 원').picks).toHaveLength(2);
    for (const p of recommendByRule('4,500만 원').picks as any[]) expect(CARS[p.selection.car].brand).toBeUndefined();
    expect([parseBudget('1억'), parseBudget('1억 2천'), parseBudget('1억 500만 원')]).toEqual([10000, 12000, 10500]);
  });
  it('짧은 차종 이름을 금액이나 다른 단어로 착각하지 않는다', () => {
    expect(checkByRule('포르쉐 911 60개월').model).toBe('911');
    expect(checkByRule('60개월 월 납입금 911,000원 선납금 3008만 원 YES').model).toBe('');
  });
});

describe('하우투카 AI 견적', () => {
  it('엔진·트림별로 다른 옵션 가격과 필요한 옵션을 반영한다', () => {
    const k5 = (eng: number, trim: number, opt: string[]) => quote({ ...base, car: 'k5', eng, trim, opt })?.sum;
    expect(k5(0, 3, ['스타일'])).toBe(3244 + 89);
    expect(k5(1, 3, ['스타일'])).toBe(3368 + 79);
    expect(k5(1, 0, [])).toBeUndefined(); // 1.6 터보에는 스마트 셀렉션이 없다
    expect(fitOptions(CARS.seltos, 0, 0, ['드라이브 와이즈'])).toEqual(['내비게이션', '12.3인치 클러스터', '드라이브 와이즈']);
  });
  it('AI가 고른 차를 가격표로 다시 확인한다', () => {
    const p = normalizePick({ car: 'ev5', eng: 0, trim: 0, seat: 3, awd: true, opts: ['드라이브 와이즈', '없는 옵션'], why: 'x' });
    expect(p?.selection).toMatchObject({ seat: 0, awd: 0, opt: ['드라이브 와이즈'] }); // 스탠다드에는 4WD가 없다
    expect(normalizePick({ car: 'nope', eng: 0, trim: 0 })).toBeNull();
    expect(normalizePick({ car: 'k5', eng: 1, trim: 0, opts: [] })).toBeNull();
    expect(normalizePick({ car: 'ray', eng: 0, trim: 9, opts: [] })).toBeNull();
  });
  it('AI를 못 쓰면 예산과 인원으로 고른다', () => {
    expect([parseBudget('4,500만 원'), parseBudget('4천5백만'), parseBudget('월 60만 원')]).toEqual([4500, 4500, null]);
    const r = recommendByRule('여섯 명이 타요. 4,500만 원');
    expect(r.ai).toBe(false); expect(r.picks.length).toBeGreaterThan(0);
    for (const p of r.picks as any[]) { const q = quote(p.selection)!; expect(q.sum).toBeLessThanOrEqual(4500); expect(['카니발 9인승', '쏘렌토', '싼타페', '팰리세이드', '렉스턴']).toContain(q.car); }
  });
  it('견적서에 없는 조건을 빠진 것으로 표시한다', () => {
    const c = checkByRule('쏘렌토 60개월 월 698,000원, 선납금 4,637,000원, 연 20,000km');
    expect(c).toMatchObject({ model: '쏘렌토', months: 60, monthly: 698000, prepay: 4637000 });
    expect(c.items.km.state).toBe('ok'); expect(c.items.residual.state).toBe('missing');
    expect(normalizeCheck({ monthly: 'x', months: 9999, model: '없는 차', items: { km: { state: '?' } } })).toMatchObject({ monthly: null, months: null, model: '', items: { km: { state: 'missing' } } });
  });
});

describe('렌트카 디비 배정', () => {
  const lead = { status: 'new', partner_id: null, memo: null, erased_at: null, consent_partners: [{ id: '1', name: 'A' }] };
  it('고객이 동의한 업체에만 배정한다', () => {
    expect(planLeadUpdate(lead, { partnerId: '1' }).value).toMatchObject({ partnerId: '1', assignedChanged: true });
    expect(planLeadUpdate(lead, { partnerId: '2' }).error).toBeTruthy();
  });
  it('업체 제공 동의가 없는 신청은 배정하지 않는다', () => {
    expect(planLeadUpdate({ ...lead, consent_partners: [] }, { partnerId: '1' }).error).toContain('동의');
    expect(planLeadUpdate({ ...lead, consent_partners: [] }, { partnerId: '1', consentConfirmed: true }).error).toBeTruthy(); // 관리자가 아니면 확인해도 안 됨
    expect(planLeadUpdate({ ...lead, consent_partners: [] }, { status: 'valid' }).value).toMatchObject({ status: 'valid', partnerId: null });
  });
  it('관리자는 따로 동의받은 것을 확인하면 다른 업체에도 배정하고 기록한다', () => {
    const none = { ...lead, consent_partners: [] };
    expect(planLeadUpdate(none, { partnerId: '1' }, { isAdmin: true }).error).toContain('동의');
    expect(planLeadUpdate(none, { partnerId: '1', consentConfirmed: true }, { isAdmin: true }).value).toMatchObject({ partnerId: '1', newConsent: true });
    expect(planLeadUpdate({ ...none, extra_consents: [{ id: '1', name: '가' }] }, { partnerId: '1' }).value).toMatchObject({ partnerId: '1', newConsent: false });
    expect(planLeadUpdate({ ...none, status: 'invalid_number' }, { partnerId: '1', consentConfirmed: true }, { isAdmin: true }).error).toBeTruthy();
  });
  it('담당자, 다음 연락일, 월 납입금은 보낸 칸만 바꾸고 업체에는 보내지 않는다', () => {
    expect(planLeadUpdate(lead, { status: 'valid' }).value?.extra).toEqual({});
    expect(planLeadUpdate(lead, { owner: ' 김 ', nextContact: '2026-12-26', dealMonthly: 650000 }).value?.extra).toEqual({ owner: '김', next_contact: '2026-12-26', deal_monthly: 650000 });
    expect(planLeadUpdate(lead, { owner: '', nextContact: null, dealMonthly: null }).value?.extra).toEqual({ owner: null, next_contact: null, deal_monthly: null });
    for (const bad of [{ nextContact: '2026-02-30' }, { dealMonthly: 1.5 }, { dealMonthly: '65만' }]) expect(planLeadUpdate(lead, bad).error).toBeTruthy();
    const view = rentcarPartnerLeadView({ id: 1, owner: '김', next_contact_text: '2026-12-26', deal_monthly: 1 });
    for (const key of ['owner', 'nextContact', 'dealMonthly']) expect(view).not.toHaveProperty(key);
    expect(['65만', '650,000원', '62.5만', '', '협의'].map(parseMonthly)).toEqual([650000, 650000, 625000, null, undefined]);
  });
  it('무효·보관 기간이 지난 디비는 배정하지 않는다', () => {
    expect(planLeadUpdate({ ...lead, status: 'invalid_number' }, { partnerId: '1' }).error).toBeTruthy();
    expect(planLeadUpdate({ ...lead, erased_at: new Date() }, { partnerId: '1' }).error).toBeTruthy();
    expect(planLeadUpdate({ ...lead, partner_id: 1 }, { status: 'invalid_duplicate' }).value).toMatchObject({ partnerId: '1', assignedChanged: false });
    expect(planLeadUpdate(lead, { status: 'x' }).error).toBeTruthy();
  });
  it('플러스 서비스 메뉴에 있다', () => {
    const last = universeMenuGroups.find(group => group.key === 'howtocar')!;
    expect(last).toMatchObject({ key: 'howtocar', label: 'HOWTO CAR', staffOnly: true });
    expect(last.items.map(i => i.path)).toEqual(['/howtocar/leads', '/howtocar/partners', '/howtocar/referral']);
  });
});

describe('하우투카 상담 업체 계정', () => {
  it('업체용 API만 부를 수 있다', () => {
    expect(rentcarPartnerCanCall('/api/rentcar-partner/leads')).toBe(true);
    for (const p of ['/api/rentcar/leads', '/api/rentcar/accounts', '/api/advertisers', '/api/rentcar-partners', '/api/users']) expect(rentcarPartnerCanCall(p), p).toBe(false);
  });
  it('고객이 제공에 동의하지 않은 정보와 내부 정보는 보내지 않는다', () => {
    const view = rentcarPartnerLeadView({ id: 1, name: '가', phone: '010', source: { utm_source: 'x' }, memo: '내부', status: 'valid', ip: '1.1.1.1', user_agent: 'ua', consent_partners: [{ id: '2', name: '다른 업체' }], handled_by: '직원', marketing_agreed: true, duplicate: true, consult_memo: '통화함' });
    expect(view).toMatchObject({ id: '1', name: '가', consultStatus: 'waiting', consultMemo: '통화함' });
    for (const key of ['source', 'memo', 'status', 'ip', 'partners', 'handledBy', 'marketingAgreed', 'duplicate', 'entry']) expect(view).not.toHaveProperty(key);
  });
  it('상담 상태 목록이 서버와 화면에서 같다', () => {
    expect(Object.keys(CONSULT_STATUS)).toEqual(SERVER_CONSULT_STATUS);
    expect(planConsultUpdate({ consultStatus: 'prospect' })).toEqual({ value: { status: 'prospect', memo: null } });
    expect(planConsultUpdate({ consultMemo: '' })).toEqual({ value: { status: null, memo: '' } });
    expect(planConsultUpdate({ consultStatus: 'x' }).error).toBeTruthy();
    expect(planConsultUpdate({}).error).toBeTruthy();
  });
  it('영업사원 나눠주기는 업체 관리자만 한다', () => {
    const id = '0b0e7a52-1111-4222-8333-444455556666';
    expect(planPartnerLeadUpdate({ salesUserId: id }, { isSales: false }).value).toEqual({ status: null, memo: null, assigns: true, salesUserId: id });
    expect(planPartnerLeadUpdate({ salesUserId: null }, { isSales: false }).value).toMatchObject({ assigns: true, salesUserId: null });
    expect(planPartnerLeadUpdate({ consultStatus: 'prospect' }, { isSales: true }).value).toMatchObject({ status: 'prospect', assigns: false });
    expect(planPartnerLeadUpdate({ salesUserId: id, consultStatus: 'prospect' }, { isSales: true }).error).toBeTruthy();
    expect(planPartnerLeadUpdate({ salesUserId: 'x' }, { isSales: false }).error).toBeTruthy();
    expect(planPartnerLeadUpdate({}, { isSales: false }).error).toBeTruthy();
  });
  it('아이디 발급 값을 검사한다', () => {
    const ok = { partnerId: '1', loginId: ' Partner01 ', name: '담당', password: '12345678' };
    expect(planPartnerAccount(ok).value).toMatchObject({ loginId: 'partner01' });
    for (const bad of [{ partnerId: '' }, { loginId: 'ab' }, { loginId: '한글아이디' }, { name: ' ' }, { password: '1234567' }]) expect(planPartnerAccount({ ...ok, ...bad }).error).toBeTruthy();
  });
});

describe('하우투카 화면 상단', () => {
  it('광고주 선택칸은 하우투카 메뉴에서만 숨긴다', () => {
    const paths = universeMenuGroups.find(group => group.key === 'howtocar')!.items.map(item => item.path);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) expect(shouldShowFilterBar(path)).toBe(false);
    expect(shouldShowFilterBar('/dashboard')).toBe(true);
    expect(shouldShowFilterBar('/campaigns')).toBe(true);
  });
});

describe('하우투카 부업 파트너', () => {
  it('수수료 조건은 사람마다 정액/정률로 검사한다', () => {
    expect(parseCommission('fixed', 200000)).toEqual({ type: 'fixed', value: 200000 });
    expect(parseCommission('rate', 12.5)).toEqual({ type: 'rate', value: 12.5 });
    for (const [type, value] of [['fixed', -1], ['fixed', 10000001], ['fixed', 1.5], ['rate', 101], ['rate', 1.234], ['x', 10]] as const) {
      expect(parseCommission(type, value).error, `${type} ${value}`).toBeTruthy();
    }
  });
  it('지급액은 정액은 그대로, 정률은 회사 수수료에 비율을 곱해 반올림한다', () => {
    expect(payoutAmount('fixed', 200000, 0)).toBe(200000);
    expect(payoutAmount('rate', 20, 1000000)).toBe(200000);
    expect(payoutAmount('rate', 12.5, 333333)).toBe(41667);
  });
  it('추천 링크 코드 형식을 검사한다', () => {
    expect(isValidRefCode('minsu')).toBe(true);
    for (const bad of ['ab', 'Minsu', '한글', '-abc', 'a b']) expect(isValidRefCode(bad), bad).toBe(false);
  });
});

describe('하우투카 상담 준비 메모', () => {
  const lead = (over: Partial<LeadBase> = {}): LeadBase => ({
    id: '1', name: '김가람', phone: '01000000001', customerType: '개인', term: '60개월', km: '2만 km', timing: '1개월 안', car: '쏘렌토', engine: '2.5 가솔린 터보', trim: '노블레스', options: ['5인승'],
    priceManwon: 4000, need: null, check: null, createdAt: '', erased: false, consultStatus: 'waiting', consultMemo: null, consultedAt: null,
    contactChannel: '문자', contactTime: '오후 6시 이후', monthlyBudget: '월 50만 원 이하', prepayPlan: '선납금 없이', estimateSeen: null, aiPicks: null, referrer: null, ...over,
  });
  const text = (l: LeadBase) => memoText(l, buildMemo(l));
  it('가격표의 모든 차를 저장된 이름으로 다시 찾는다', () => {
    for (const [car, c] of Object.entries(CARS) as any[]) c.eng.forEach((e: any, eng: number) => e[1].forEach((p: number, trim: number) => {
      if (!p) return;
      const q = quote({ car, eng, trim, seat: 0, awd: 0, col: 0, opt: [] })!;
      const l = lead({ car: q.car, engine: q.engine, trim: q.trim, options: q.extras, priceManwon: q.sum });
      expect(findCar(l)?.selection, q.car).toMatchObject({ car, eng, trim });
      expect(text(l)).not.toMatch(/undefined|NaN|null|Infinity/);
    }));
  });
  it('예산을 넘으면 맞추는 방법과 연료비, 연락 방법을 보여준다', () => {
    const t = text(lead());
    expect(t).toContain('예산 월 50만 원보다'); expect(t).toContain('문자, 오후 6시 이후'); expect(t).toContain('하이브리드 손익');
  });
  it('추천받은 차를 모두 보여주고 고른 차를 표시한다', () => {
    const picks = [['쏘렌토', true], ['싼타페', false], ['카니발', false]].map(([car, chosen]) => ({ car: String(car), engine: '2.5 가솔린', trim: '기본', priceManwon: 4000, monthlyManwon: 62.5, chosen: Boolean(chosen) }));
    const l = lead({ aiPicks: picks });
    for (const t of [text(l), leadSummary(l)]) { expect(t).toContain('[고른 차] 쏘렌토'); expect(t).toContain('카니발'); }
    expect(matchesQuery(l, '싼타페')).toBe(true);
    const none = lead({ aiPicks: picks.map(p => ({ ...p, chosen: false })) });
    expect(leadSummary(none)).toContain('아직 못 정함'); expect(text(none)).not.toContain('고른 차'); expect(buildMemo(none).questions[0]).toContain('쏘렌토, 싼타페, 카니발');
    expect(rentcarLeadView({ id: 1, ai_picks: picks }).aiPicks).toEqual(picks); expect(rentcarPartnerLeadView({ id: 1 }).aiPicks).toBeNull();
  });
  it('소개한 분은 본인과 고객이 모두 동의한 신청만 업체에 보여준다', () => {
    const row = { id: 1, ref_partner_name: '박소개', ref_gender: '남성', ref_age_group: '40대', ref_intro_agreed_at: '2026-12-25', consent_version: '2026-12-25-referrer' };
    const shown = { name: '박소개', gender: '남성', ageGroup: '40대', agreed: true };
    expect(rentcarPartnerLeadView(row).referrer).toEqual(shown); expect(rentcarLeadView(row).referrer).toEqual(shown);
    for (const over of [{ consent_version: '2026-12-25-picks' }, { ref_intro_agreed_at: null }, { erased_at: '2027-12-25' }, { ref_partner_name: null }]) expect(rentcarPartnerLeadView({ ...row, ...over }).referrer).toBeNull();
    expect(rentcarLeadView({ ...row, ref_intro_agreed_at: null }).referrer).toEqual({ name: '박소개', gender: null, ageGroup: null, agreed: false });
    const t = text(lead({ referrer: shown })); expect(t).toContain('박소개님 (40대 남성)'); expect(t).toContain('박소개님 소개로 연락드렸어요');
    expect(text(lead({ referrer: { ...shown, gender: null, ageGroup: null, agreed: false } }))).not.toContain('소개로 연락드렸어요');
  });
  it('예전 신청과 차종을 정하지 않은 신청도 만든다', () => {
    const old = lead({ car: '차종 상담', engine: null, trim: null, options: [], priceManwon: null, contactChannel: null, contactTime: null, monthlyBudget: null, prepayPlan: null, term: '상담 후 결정', km: '3만 km 넘게', customerType: '법인' });
    expect(buildMemo(old).questions[0]).toContain('몇 분이 타시고'); expect(buildMemo(old).questions).toHaveLength(6);
    for (const name of Object.values(BRANDS).flat() as string[]) expect(text(lead({ car: modelLabel(name), engine: null, trim: null, options: [], priceManwon: null }))).not.toMatch(/undefined|NaN|null|Infinity/);
  });
});
