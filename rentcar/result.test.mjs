import assert from 'node:assert/strict';
import test from 'node:test';
import { drawCard } from './card.mjs';
import { CARS, prefillFromTalk, quote } from './public/catalog.js';
import { decodeResult, encodeResult, resultText, leadPicks } from './public/result.js';

const sel = (car, eng, trim, opt = [], awd = 0) => ({ selection: { car, eng, trim, seat: 0, awd, col: 0, opt }, why: '' });
const cond = { months: 60, prepayPct: 0, depositPct: 0, km: 20000 };
const compare = { mode: 'compare', picks: [sel('sorento', 0, 0), sel('sorento', 1, 0)], cond };

test('공유 주소는 차, 옵션, 조건을 그대로 되살린다', () => {
  const r = { mode: 'pick', picks: [sel('sorento', 1, 0, ['12.3인치 클러스터', '드라이브 와이즈']), sel('ev3', 0, 0)], cond: { months: 48, prepayPct: 30, depositPct: 10, km: 35000 } };
  assert.deepEqual(decodeResult(encodeResult(r)), r); assert.deepEqual(decodeResult(encodeResult(compare)), compare);
  for (const car of Object.keys(CARS)) {
    const eng = 0; const trim = CARS[car].eng[0][1].findIndex(Boolean); if (!quote(sel(car, eng, trim).selection)) continue;
    assert.ok(decodeResult(encodeResult({ mode: 'pick', picks: [sel(car, eng, trim)], cond })), car);
  }
});

test('고쳐 쓴 공유 주소는 받지 않는다', () => {
  for (const bad of [null, '', 'x', 'c60-0-0-20000_sorento.0.0.0.0', 'c60-0-0-20000_nope.0.0.0.0_k8.0.0.0.0', 'c60-0-0-20500_sorento.0.0.0.0_k8.0.0.0.0', 'c60-0-0-99000_sorento.0.0.0.0_k8.0.0.0.0', 'p60-0-0-20000_sorento.0.0.0.0.99', 'p60-0-0-20000_constructor.0.0.0.0', '"><script>']) assert.equal(decodeResult(bad), null, String(bad));
});

test('공유 제목에 비교 결론이 들어간다', () => {
  assert.equal(resultText(compare).title, '쏘렌토, 연 2만 km면 하이브리드가 월 1.7만 원 덜 들어요');
  assert.match(resultText({ ...compare, mode: 'pick' }).title, /^AI가 고른 차: 쏘렌토/);
});

test('채팅에서 말한 예산, 명의, 시기만 신청서에 채운다', () => {
  assert.deepEqual(prefillFromTalk(['법인차로 월 60만 원 이하', '월 45만 원으로 낮춰 주세요', '다음 달에 필요해요']), { who: '법인', timing: '1개월 안', monthlyBudget: '월 50만 원 이하' });
  assert.deepEqual(prefillFromTalk(['연 2만 타는데 쏘렌토 가솔린이 나아요?']), {});
  assert.equal(prefillFromTalk(['월 150만 원까지']).monthlyBudget, '월 100만 원 넘게');
});

test('비교와 추천 모두 공유 그림이 그려진다', async () => {
  for (const mode of ['compare', 'pick']) { const buf = await drawCard({ ...compare, mode }); assert.equal(buf.readUInt16BE(0), 0xFFD8); assert.ok(buf.length > 20000); }
});

test('상담 신청에 추천받은 차를 모두 담고, 고른 차만 표시한다', () => {
  const at = (car, eng = 0, trim = 0) => ({ car, eng, trim, seat: 0, awd: 0, col: 0, opt: [] });
  const cond = { months: 60, prepayPct: 0, depositPct: 0, km: 20000 };
  const cars = [at('k9'), at('g80'), at('grandeur')];
  const list = leadPicks(cars, at('g80'), cond);
  assert.deepEqual(list.map(p => p.chosen), [false, true, false]);
  assert.ok(list.every(p => p.car && p.engine && p.trim && p.priceManwon > 0 && p.monthlyManwon > 0));
  assert.ok(leadPicks(cars, null, cond).every(p => !p.chosen));
  // 브라우저가 보낸 금액과 이름은 쓰지 않고, 가격표에 없는 차는 뺍니다.
  assert.deepEqual(leadPicks([{ ...cars[0], priceManwon: 1, car: 'k9' }, cars[1], at('nope'), null], null, cond).map(p => p.priceManwon), list.slice(0, 2).map(p => p.priceManwon));
  assert.equal(leadPicks([cars[0]], cars[0], cond), null); assert.equal(leadPicks('x', null, cond), null); assert.equal(leadPicks(undefined, null, null), null);
});
