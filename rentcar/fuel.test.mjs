import assert from 'node:assert/strict';
import test from 'node:test';
import { estimate, quote } from './public/catalog.js';
import { FUEL, GROUPS, breakEven, compareFuel, fuelCost } from './public/fuel-data.js';

const pick = (car, eng) => ({ car, eng, trim: 0, seat: 0, awd: 0, col: 0, opt: [] });

test('연료비: 주행거리 ÷ 연비 × 단가로 계산한다', () => {
  const hybrid = fuelCost(pick('sorento', 1), 20000);
  assert.equal(hybrid.type, 'hybrid');
  assert.ok(Math.abs(hybrid.monthly - 20000 / 15.7 * FUEL.gasoline / 12 / 10000) < 1e-9);
  const ev = fuelCost(pick('ev3', 0), 20000, 'fast');
  assert.ok(Math.abs(ev.monthly - 20000 / 5.2 * FUEL.fast / 12 / 10000) < 1e-9);
  assert.equal(fuelCost(pick('sonata', 2), 20000).type, 'lpg');
  assert.equal(fuelCost(pick('bmw3', 0), 20000), null);
});

test('유종 비교: 모든 묶음이 계산되고 월 부담이 싼 순서다', () => {
  for (const group of Object.keys(GROUPS)) for (const km of [5000, 13000, 20000, 40000]) {
    const rows = compareFuel(group, { km });
    assert.ok(rows.length >= 4, group);
    rows.forEach((r, i) => { assert.ok(r.rent > 0 && r.fuel.monthly > 0); if (i) assert.ok(r.total >= rows[i - 1].total); });
  }
});

test('전기차 보조금은 전기차 렌트료만 낮춘다', () => {
  const find = (subsidy, type) => compareFuel('small', { subsidy }).find(r => r.fuel.type === type).rent;
  assert.ok(find(500, 'ev') < find(0, 'ev'));
  assert.equal(find(500, 'hybrid'), find(0, 'hybrid'));
});

test('손익 거리: 그 거리 앞뒤로 유리한 쪽이 바뀐다', () => {
  const { car, from } = breakEven('small').find(p => p.car === '셀토스');
  const gap = km => { const r = compareFuel('small', { km }).filter(x => x.q.car === car); return r.find(x => x.fuel.type === 'hybrid').total - r.find(x => x.fuel.type === 'gasoline').total; };
  assert.ok(gap(from) <= 0 && gap(from - 1000) > 0);
});

test('주행거리 보정: 표에 있는 값은 그대로이고 사이 값은 이어진다', () => {
  const m = km => estimate(4000, { km }).monthly;
  assert.ok(m(10000) < m(15000) && m(15000) < m(20000) && m(20000) < m(25000) && m(25000) < m(30000) && m(30000) < m(40000));
  assert.equal(m(5000), m(10000));
});

test('새 가격: 투싼·싼타페·그랜저·아반떼가 비교에 들어가고 선택한 옵션 값이 더해진다', () => {
  const price = (car, eng, trim, opt = []) => quote({ ...pick(car, eng), trim, opt }).sum;
  assert.equal(price('tucson', 0, 0), 3140);
  assert.equal(price('santafe', 1, 0), 4314);
  assert.equal(price('grandeur', 0, 2, ['20인치 휠']), 5310 + 45);
  assert.equal(price('avante', 0, 0, ['컨비니언스']), 2398 + 65);
  assert.equal(price('avante', 1, 0, ['컨비니언스']), 3042 + 45);
  const cars = Object.keys(GROUPS).flatMap(g => compareFuel(g).map(r => r.selection.car));
  for (const car of ['tucson', 'santafe', 'grandeur', 'avante']) assert.ok(cars.includes(car), car);
});
