import { describe, expect, it } from 'vitest';
import { BRANDS, CARS, FULL, TRIMS, quote } from '../../rentcar/public/catalog.js';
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
      for (const row of [...c.eng, ...c.opt, ...c.colors]) expect(row[1], `${c.name} ${row[0]}`).toHaveLength(TRIMS.length);
      for (const o of c.opt) if (o[2]) expect(c.opt.some((x: any) => x[0] === o[2] && x[1][0] > 0)).toBe(true);
    }
    for (const [model, key] of Object.entries(FULL)) { expect(CARS).toHaveProperty(key as string); expect(Object.values(BRANDS).flat()).toContain(model); }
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
