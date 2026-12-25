import assert from 'node:assert/strict';
import test from 'node:test';
import { answerWithoutAi, condByRule, normalizeCompare, normalizeCond, recommend } from './ai.mjs';
import { compareCars, crossover } from './public/fuel-data.js';

const cond = { months: 60, prepayPct: 0, depositPct: 0, km: 20000 };
const pick = (car, eng, trim) => ({ car, eng, trim, seat: 0, awd: false, opts: [], why: '' });
const selections = r => r.picks.map(p => p.selection);

test('묻는 말에 따라 비교, 용어 설명, 추천으로 나뉜다', () => {
  const r = answerWithoutAi(['연 2만 타는데 쏘렌토 가솔린이 나아요, 하이브리드가 나아요?']);
  assert.equal(r.mode, 'compare'); assert.deepEqual(r.cond, { km: 20000 });
  assert.deepEqual(selections(r).map(s => [s.car, s.eng]), [['sorento', 0], ['sorento', 1]]);
  const next = answerWithoutAi(['앞의 말', '3만 타면요?'], selections(r), 'compare');
  assert.equal(next.mode, 'compare'); assert.equal(next.cond.km, 30000); assert.deepEqual(selections(next), selections(r));
  assert.equal(answerWithoutAi(['선납금이랑 보증금은 뭐가 달라요?']).mode, 'answer');
  assert.equal(answerWithoutAi(['가족 4명, 월 50만 원 이하 SUV']).mode, 'pick');
});

test('말로 적은 조건을 읽고, 월 예산은 주행거리로 읽지 않는다', () => {
  assert.deepEqual(condByRule('48개월 선납금 20% 1년에 2만 5천 km'), { km: 25000, months: 48, prepayPct: 20 });
  assert.deepEqual(condByRule('월 50만 원 이하'), {});
  assert.deepEqual(normalizeCond({ km: 999999, months: 50, prepayPct: null, depositPct: 10 }), { km: 60000, depositPct: 10 });
});

test('같은 차의 엔진 비교는 트림을 맞추고, 없는 차와 겹치는 차는 뺀다', () => {
  const list = normalizeCompare([pick('sorento', 0, 0), pick('sorento', 1, 2), pick('nope', 0, 0), pick('sorento', 0, 0)]);
  assert.deepEqual(list.map(p => [p.selection.eng, p.selection.trim]), [[0, 0], [1, 0]]);
});

test('유리해지는 거리 앞뒤로 1위가 바뀐다', () => {
  const [a, b] = normalizeCompare([pick('sorento', 0, 0), pick('sorento', 1, 0)]).map(p => p.selection);
  const turn = crossover(a, b, cond);
  assert.equal(turn.less.selection, a); assert.equal(turn.more.selection, b);
  assert.equal(compareCars([a, b], { ...cond, km: turn.km - 1000 })[0].selection, a);
  assert.equal(compareCars([a, b], { ...cond, km: turn.km })[0].selection, b);
});

test('공인 연비를 모르는 차가 섞이면 모두 연료비를 뺀다', () => {
  const rows = compareCars(normalizeCompare([pick('g80', 0, 0), pick('k8', 0, 0)]).map(p => p.selection), cond);
  assert.ok(rows.every(r => r.fuel === null && r.total === r.rent));
});

test('선납금은 기간으로 나눠 월 부담에 더한다', () => {
  const [row] = compareCars(normalizeCompare([pick('k8', 0, 0)]).map(p => p.selection), { ...cond, prepayPct: 30 });
  assert.ok(Math.abs(row.total - (row.rent + row.est.prepay / 60 + row.fuel.monthly)) < 1e-9);
});

test('차가 아닌 선택값이 와도 멈추지 않는다', async () => {
  const r = await recommend(['3만 타면요?'], [null, { car: 'x' }], 'compare', false);
  assert.equal(r.ai, false);
});

test('대화에서 계약 조건을 찾고, 말하지 않은 건 비워 둡니다', async () => {
  const { leadByRule, normalizeLead } = await import('./ai.mjs');
  assert.deepEqual(leadByRule(['월 50만 원 리스로 알아보고 있어요', '다음 달에 타고 싶어요, 선납 20% 가능', '상담 받고 싶어요']),
    { contractType: '리스', timing: '1개월 안', prepayPlan: '선납금 20% 가능', wantsConsult: true });
  assert.deepEqual(leadByRule(['리스랑 렌트 뭐가 나아?']), { contractType: '아직 모름' });
  assert.deepEqual(leadByRule(['쏘렌토 추천해 줘']), {});
  assert.deepEqual(normalizeLead({ contractType: '할부', who: '법인', timing: '', wantsConsult: 'yes' }), { who: '법인' });
});
