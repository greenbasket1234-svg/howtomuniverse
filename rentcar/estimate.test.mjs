import assert from 'node:assert/strict';
import test from 'node:test';
import { budgetFitOptions, estimate, parseBudget, parseMonthlyBudget, quote } from './public/catalog.js';
import { recommendByRule } from './ai.mjs';

test('월 납입금 추정: 조건을 바꾸면 방향이 맞게 움직인다', () => {
  const base = estimate(4500);
  assert.ok(base.monthly > 60 && base.monthly < 72, `기본 추정 ${base.monthly}`);
  assert.ok(estimate(4500, { months: 36, prepayPct: 10, depositPct: 0, km: 20000 }).monthly > base.monthly);
  assert.ok(estimate(4500, { months: 60, prepayPct: 30, depositPct: 0, km: 20000 }).monthly < base.monthly);
  assert.ok(estimate(4500, { months: 60, prepayPct: 10, depositPct: 20, km: 20000 }).monthly < base.monthly);
  assert.ok(estimate(4500, { months: 60, prepayPct: 10, depositPct: 0, km: 10000 }).monthly < base.monthly);
  // 총 납입액 = 선납금 + 월 납입금 합계, 보증금은 제외
  const withDeposit = estimate(4500, { months: 60, prepayPct: 10, depositPct: 20, km: 20000 });
  assert.ok(Math.abs(withDeposit.total - (withDeposit.prepay + withDeposit.monthly * 60)) < 1e-9);
});

test('예산 파싱: 월 예산과 차량 가격 예산을 구분한다', () => {
  assert.equal(parseMonthlyBudget('가족 4명, 월 50만 원 이하 SUV'), 50);
  assert.equal(parseMonthlyBudget('한 달에 45만원'), 45);
  assert.equal(parseMonthlyBudget('4,500만 원 안쪽'), null);
  assert.equal(parseBudget('월 50만, 차량은 4,500만 안쪽'), 4500);
  assert.equal(parseBudget('4천5백만'), 4500);
  assert.equal(parseBudget('1억 2천'), 12000);
});

test('예산 맞추기 대안: 선납·보증금으로 예산 안에 드는지 표시한다', () => {
  const fits = budgetFitOptions(4063, { months: 60, prepayPct: 10, depositPct: 0, km: 20000 }, 50);
  assert.ok(fits.length >= 2);
  assert.ok(fits.some(f => f.fits));
  assert.ok(fits.every(f => f.est.monthly < estimate(4063).monthly));
});

test('규칙 추천: 월 예산을 말하면 추정치가 예산 근처인 차만 고른다', () => {
  const r = recommendByRule('가족 4명, 월 50만 원 이하 SUV');
  assert.ok(r.picks.length > 0);
  for (const p of r.picks) assert.ok(estimate(quote(p.selection).sum).monthly <= 50);
  assert.match(r.reply, /월 50만 원 예산/);
});

test('새 차종 견적: 아반떼 하이브리드와 팰리세이드 HTRAC 계산', () => {
  const avante = quote({ car: 'avante', eng: 1, trim: 2, seat: 0, awd: 0, col: 0, opt: ['와이드 선루프'] });
  assert.equal(avante.sum, 3699 + 90);
  const palisade = quote({ car: 'palisade', eng: 3, trim: 3, seat: 0, awd: 1, col: 0, opt: [] });
  assert.equal(palisade.sum, 6436 + 228);
  // 코나 하이브리드는 HTRAC를 고를 수 없다
  assert.equal(quote({ car: 'kona', eng: 2, trim: 3, seat: 0, awd: 1, col: 0, opt: [] }), null);
});
