import { describe, expect, it } from 'vitest';
import { checkByRule, normalizeCheck, normalizePick, parseBudget, recommendByRule } from '../../rentcar/ai.mjs';
import { BRANDS, CARS, FULL, fitOptions, quote, trimsOf } from '../../rentcar/public/catalog.js';
import { planLeadUpdate } from '../../lib/rentcarLeads.mjs';
import { universeMenuGroups } from '../data/universeMenu';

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
    for (const p of r.picks as any[]) { const q = quote(p.selection)!; expect(q.sum).toBeLessThanOrEqual(4500); expect(['카니발 9인승', '쏘렌토', '싼타페']).toContain(q.car); }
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
  it('무효·보관 기간이 지난 디비는 배정하지 않는다', () => {
    expect(planLeadUpdate({ ...lead, status: 'invalid_number' }, { partnerId: '1' }).error).toBeTruthy();
    expect(planLeadUpdate({ ...lead, erased_at: new Date() }, { partnerId: '1' }).error).toBeTruthy();
    expect(planLeadUpdate({ ...lead, partner_id: 1 }, { status: 'invalid_duplicate' }).value).toMatchObject({ partnerId: '1', assignedChanged: false });
    expect(planLeadUpdate(lead, { status: 'x' }).error).toBeTruthy();
  });
  it('플러스 서비스 메뉴에 있다', () => {
    expect(universeMenuGroups.find(g => g.key === 'plus')?.items.map(i => i.key)).toContain('rentcar-leads');
  });
});
