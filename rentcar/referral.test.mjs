import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canHaveChildren, generatePartnerToken, generateRefCode, isSelfReferral, isValidPhone, isValidRefCode,
  parseChildValue, parseCommission, parseCompanyCommission, parseIntro, payoutAmount, refCodeFromCookie, refCookieHeader, splitPayout,
} from './referral.mjs';

test('지급액 계산: 정액은 회사 수수료와 상관없이 고정', () => {
  assert.equal(payoutAmount('fixed', 200000, 0), 200000);
  assert.equal(payoutAmount('fixed', 200000, 3000000), 200000);
  assert.equal(payoutAmount('fixed', 0, 3000000), 0);
});

test('지급액 계산: 정률은 회사 수수료의 %를 원 단위로 반올림', () => {
  assert.equal(payoutAmount('rate', 10, 2000000), 200000);
  assert.equal(payoutAmount('rate', 7.5, 1234567), 92593); // 92,592.525 → 반올림
  assert.equal(payoutAmount('rate', 33.33, 100000), 33330);
  assert.equal(payoutAmount('rate', 100, 500000), 500000);
  assert.equal(payoutAmount('rate', 10, 0), 0);
});

test('수수료 조건 검사: 방식과 범위를 지킨다', () => {
  assert.deepEqual(parseCommission('fixed', 300000), { type: 'fixed', value: 300000 });
  assert.deepEqual(parseCommission('rate', '12.5'), { type: 'rate', value: 12.5 });
  assert.ok(parseCommission('percent', 10).error);
  assert.ok(parseCommission('fixed', -1).error);
  assert.ok(parseCommission('fixed', 10000001).error);
  assert.ok(parseCommission('fixed', 100.5).error); // 정액은 원 단위 정수
  assert.ok(parseCommission('rate', 100.01).error);
  assert.ok(parseCommission('rate', 10.123).error); // 소수 둘째 자리까지
  assert.ok(parseCommission('rate', '많이').error);
});

test('회사 수수료 검사: 비우면 0, 범위를 넘으면 오류', () => {
  assert.deepEqual(parseCompanyCommission(undefined), { value: 0 });
  assert.deepEqual(parseCompanyCommission(''), { value: 0 });
  assert.deepEqual(parseCompanyCommission(2500000), { value: 2500000 });
  assert.ok(parseCompanyCommission(-5).error);
  assert.ok(parseCompanyCommission(100000001).error);
  assert.ok(parseCompanyCommission(1.5).error);
});

test('소개 인사: 동의하면 성별과 나이대가 필요하고, 거두면 지운다', () => {
  assert.deepEqual(parseIntro({ agree: true, gender: '여성', ageGroup: '30대' }), { value: { gender: '여성', ageGroup: '30대', agree: true } });
  assert.deepEqual(parseIntro({ agree: false, gender: '여성', ageGroup: '30대' }), { value: { gender: null, ageGroup: null, agree: false } });
  for (const bad of [null, {}, { agree: 'yes' }, { agree: true, gender: '여성' }, { agree: true, gender: 'x', ageGroup: '30대' }]) assert.ok(parseIntro(bad).error);
});

test('추천 코드 형식: 소문자·숫자로 시작하는 3~30자', () => {
  assert.ok(isValidRefCode('abc'));
  assert.ok(isValidRefCode('kim2026'));
  assert.ok(isValidRefCode('my-code_1'));
  assert.ok(!isValidRefCode('ab')); // 너무 짧음
  assert.ok(!isValidRefCode('Kim')); // 대문자
  assert.ok(!isValidRefCode('-kim')); // 기호로 시작
  assert.ok(!isValidRefCode('김철수'));
  assert.ok(!isValidRefCode('a'.repeat(31)));
  assert.ok(!isValidRefCode(null));
  for (let i = 0; i < 50; i++) assert.ok(isValidRefCode(generateRefCode()));
});

test('자기 신청 제외: 같은 번호면 본인 신청으로 본다', () => {
  assert.ok(isSelfReferral('010-1234-5678', '01012345678'));
  assert.ok(isSelfReferral('+82 10-1234-5678', '01012345678'));
  assert.ok(!isSelfReferral('010-9999-8888', '01012345678'));
  assert.ok(isValidPhone('010-1234-5678'));
  assert.ok(!isValidPhone('02-123-4567'));
});

test('쿠키: ref_code를 읽고 30일 쿠키를 만든다', () => {
  assert.equal(refCodeFromCookie('a=1; ref_code=kim2026; b=2'), 'kim2026');
  assert.equal(refCodeFromCookie('a=1'), null);
  assert.equal(refCodeFromCookie(undefined), null);
  const header = refCookieHeader('kim2026');
  assert.match(header, /^ref_code=kim2026; Path=\/; Max-Age=2592000; SameSite=Lax$/);
  assert.ok(!header.includes('HttpOnly')); // 프론트가 읽어야 합니다
});

test('파트너 토큰: 길고 매번 다르다', () => {
  const a = generatePartnerToken(); const b = generatePartnerToken();
  assert.ok(a.length >= 30);
  assert.notEqual(a, b);
});

test('아래 파트너: 30% 파트너가 20%로 등록하면 20%와 10%로 나뉜다', () => {
  assert.deepEqual(splitPayout('rate', 20, 30, 1000000), { child: 200000, parent: 100000, parentValue: 10 });
  assert.deepEqual(splitPayout('rate', 30, 30, 1000000), { child: 300000, parent: 0, parentValue: 0 });
  assert.deepEqual(splitPayout('fixed', 150000, '200000', 0), { child: 150000, parent: 50000, parentValue: 50000 }); // 정액은 회사 수수료와 상관없음
  for (const [a, b, c] of [[20, 30, 1234567], [7.5, 33.33, 999999], [0.5, 12.25, 101]]) {
    const s = splitPayout('rate', a, b, c); assert.equal(s.child + s.parent, payoutAmount('rate', b, c)); // 합계는 위 파트너 비율 그대로
  }
});

test('아래 파트너: 위 파트너 몫 이하, 한 단계까지만', () => {
  assert.deepEqual(parseChildValue('rate', 20, '30'), { type: 'rate', value: 20 });
  assert.deepEqual(parseChildValue('fixed', 150000, '200000'), { type: 'fixed', value: 150000 });
  for (const bad of [0, 31, -1, 'x']) assert.ok(parseChildValue('rate', bad, 30).error);
  for (const bad of [0, 200001, 100.5]) assert.ok(parseChildValue('fixed', bad, 200000).error);
  const p = { active: true, commission_type: 'rate', commission_value: '30', parent_id: null };
  assert.ok(canHaveChildren(p));
  assert.ok(canHaveChildren({ ...p, commission_type: 'fixed', commission_value: '200000' }));
  for (const over of [{ active: false }, { parent_id: '4' }, { commission_value: '0' }]) assert.ok(!canHaveChildren({ ...p, ...over }));
});
