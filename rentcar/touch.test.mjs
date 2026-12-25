import test from 'node:test';
import assert from 'node:assert/strict';
import { leadTouches, mediaOf, normalizeTouch } from './touch.mjs';

test('광고 값으로 매체를 나눠요', () => {
  assert.equal(mediaOf({ utm_source: 'meta' }), 'meta');
  assert.equal(mediaOf({ utm_source: 'Instagram' }), 'meta');
  assert.equal(mediaOf({ n_media: '27758', n_keyword: '장기렌트' }), 'naver');
  assert.equal(mediaOf({ gclid: 'x' }), 'google');
  assert.equal(mediaOf({ ttclid: 'x' }), 'tiktok');
  assert.equal(mediaOf({ utm_source: 'daangn' }), 'daangn');
  assert.equal(mediaOf({ utm_source: 'kakao_moment' }), 'kakao');
  assert.equal(mediaOf({}, 'm.search.naver.com'), 'naver_organic');
  assert.equal(mediaOf({}, 'blog.example.com'), 'referral');
  assert.equal(mediaOf({}, ''), 'direct');
});

test('캠페인·광고그룹·소재 ID를 칸으로 나눠요', () => {
  const t = normalizeTouch({ params: { utm_source: 'meta', utm_campaign: '겨울', campaign_id: '111', adgroup_id: '222', ad_id: '333', fbclid: 'abc', evil: 'x' }, landing: '/cars', at: new Date().toISOString() });
  assert.equal(t.campaign_id, '111'); assert.equal(t.adgroup_id, '222'); assert.equal(t.ad_id, '333'); assert.equal(t.click_id, 'abc');
  assert.equal(t.params.evil, undefined); assert.equal(t.landing, '/cars'); assert.ok(t.touched_at);
});

test('유입 기록이 없으면 직접 방문으로 남겨요', () => {
  const rows = leadTouches(null);
  assert.equal(rows.length, 1); assert.equal(rows[0][0], 'last'); assert.equal(rows[0][1].media, 'direct');
  const two = leadTouches({ first: { params: { utm_source: 'naver' }, at: new Date().toISOString() }, last: { params: { gclid: 'g' }, at: new Date().toISOString() } });
  assert.deepEqual(two.map(r => [r[0], r[1].media]), [['first', 'naver'], ['last', 'google']]);
});
