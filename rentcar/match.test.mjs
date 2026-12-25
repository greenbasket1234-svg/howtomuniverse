import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS } from './public/catalog.js';
import { budgetRange, matchCars } from './public/match.js';

test('예산 선택지를 월 금액 범위로 읽어요', () => {
  assert.deepEqual(budgetRange('월 50만 원 이하'), [0, 50]);
  assert.deepEqual(budgetRange('월 100만 원 넘게'), [100, 250]);
  assert.equal(budgetRange('상관없어요'), null);
});

test('예산 안의 차는 예산을 넘지 않고, 서로 다른 차 3대예요', () => {
  const r = matchCars({ budget: '월 50만 원 이하', body: 'SUV' });
  assert.equal(r.picks.length, 3);
  assert.equal(new Set(r.picks.map(p => p.selection.car)).size, 3);
  for (const p of r.picks) { assert.equal(p.over, false); assert.ok(p.est.monthly <= 50); }
});

test('차 종류와 국산/수입 조건을 지켜요', () => {
  for (const p of matchCars({ origin: '수입차' }).picks) assert.ok(CARS[p.selection.car].brand);
  for (const p of matchCars({ origin: '국산차', body: '전기차' }).picks) { assert.ok(!CARS[p.selection.car].brand); assert.ok(CARS[p.selection.car].ev); }
});

test('예산 안에 드는 차가 없으면 예산 초과로 표시해요', () => {
  const r = matchCars({ budget: '월 30만 원 이하', origin: '수입차' });
  assert.equal(r.over, true);
  assert.ok(r.picks.every(p => p.over && p.est.monthly > 30));
});
