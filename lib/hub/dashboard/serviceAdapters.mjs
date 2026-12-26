/**
 * lib/hub/dashboard/serviceAdapters.mjs – 2-3 단계: 다른 서비스의 요약 API로 받는 칸
 *
 * - 그린바스켓 자사몰(greenbasket DB)과 콘텐츠제작소의 GET /api/hub-summary 를 서명해서 부릅니다(lib/hub/summarySign.mjs).
 * - 다른 서비스 DB를 직접 읽지 않아요(마스터 기획 4장).
 * - 주소: HUB_SUMMARY_URL_GB / HUB_SUMMARY_URL_STUDIO(Railway 내부 주소 권장), 없으면 hub.business_units.service_url.
 * - 비밀값: 1단계 로그인용 HUB_CLIENT_GB_SECRET / HUB_CLIENT_STUDIO_SECRET. 없으면 그 칸은 '연동 전'.
 * - 서비스가 응답하지 않으면 같은 기간의 마지막 값을 회색(stale)으로 보여 주고, 원본 상태에 오류를 남겨요.
 */
import { SUMMARY_PATH, signSummaryRequest } from '../summarySign.mjs';

const FETCH_TIMEOUT_MS = 5000;

export async function fetchSummary({ baseUrl, secret, range, fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS }) {
  const path = `${SUMMARY_PATH}?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}${path}`, { headers: { Accept: 'application/json', ...signSummaryRequest(secret, path) }, signal: ctrl.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error ? `${res.status} ${body.error}` : `응답 ${res.status}`);
    return body;
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error(`${Math.round(timeoutMs / 1000)}초 안에 응답이 없어요.`);
    if (e instanceof TypeError && /fetch failed/i.test(String(e.message))) throw new Error(`서비스에 연결하지 못했어요(${String(e.cause?.code || '연결 실패')}).`);
    throw e;
  } finally { clearTimeout(t); }
}

/** 자사몰 요약 → 칸 값 */
export function gbValues(s) {
  const src = '그린바스켓 자사몰';
  const asOf = s.generatedAt || null;
  const notLive = { state: 'not_connected', note: '실결제 전이에요(자사몰 결제가 아직 실결제 모드가 아니라 주문·매출로 세지 않아요).' };
  const live = Boolean(s.liveOrders);
  const v = {
    'gb.products': { state: 'ok', value: s.products?.published ?? null, secondary: s.products?.total != null ? { label: '전체', value: s.products.total } : null, source: src, asOf, note: s.products?.soldOutOptions ? `품절 옵션 ${s.products.soldOutOptions}개` : '' },
  };
  if (live) {
    v['gb.orders'] = { state: 'ok', value: s.orders?.count ?? null, source: src, asOf };
    v['gb.paid'] = { state: 'ok', value: s.orders?.paidAmount ?? null, source: src, asOf, note: '실결제 주문 합계(배송비 포함)' };
    v['gb.poPending'] = { state: 'ok', value: s.fulfilment?.poPendingLines ?? null, source: src, asOf, note: s.fulfilment?.trackingPendingLines ? `송장 미반영 ${s.fulfilment.trackingPendingLines}줄` : '지금 기준' };
    v['customers.gb'] = { state: 'ok', value: s.orders?.buyersAllTime ?? null, secondary: { label: '이 기간 주문자', value: s.orders?.buyers ?? 0 }, source: src, asOf };
  } else {
    for (const k of ['gb.orders', 'gb.paid', 'gb.poPending', 'customers.gb']) v[k] = { ...notLive };
  }
  for (const k of Object.keys(v)) if (v[k].state === 'ok' && v[k].value === null) v[k] = { state: 'not_connected', note: '자사몰이 이 숫자를 보내지 않았어요.' };
  return v;
}

/** 제작소 요약 → 칸 값 */
export function studioValues(s) {
  const src = '콘텐츠제작소';
  const asOf = s.generatedAt || null;
  const c = s.created || {};
  const parts = [['블로그', c.blog], ['광고', c.ad], ['영상 대본', c.video], ['문서', c.document]].filter(([, n]) => n !== null && n !== undefined).map(([l, n]) => `${l} ${n}`);
  const d = s.daily || {};
  const v = {};
  v['studio.created'] = c.total === null || c.total === undefined ? { state: 'not_connected', note: '제작소에 아직 제작 기록 표가 없어요.' } : { state: 'ok', value: c.total, source: src, asOf, note: parts.join(' · ') };
  v['studio.dailyPosts'] = d.posts === null || d.posts === undefined ? { state: 'not_connected', note: '매일 자동 글을 아직 쓰지 않았어요.' }
    : { state: 'ok', value: d.posts, source: src, asOf, note: [d.plansTotal != null ? `켜진 계획 ${d.plansOn}/${d.plansTotal}` : '', d.failed ? `생성 실패 ${d.failed}건` : ''].filter(Boolean).join(' · ') };
  v['studio.quota'] = s.autopostSeats === null || s.autopostSeats === undefined ? { state: 'not_connected', note: '오토포스트 좌석 기록이 없어요.' } : { state: 'ok', value: s.autopostSeats, source: src, asOf, note: '지금 등록된 좌석' };
  return v;
}

/**
 * env: process.env, serviceUrl(code): business_units.service_url 읽기
 */
export function createServiceAdapters({ env = process.env, serviceUrl = async () => null, fetchImpl = fetch } = {}) {
  const last = new Map(); // `${key}|${from}|${to}` → values
  const make = ({ key, name, unit, code, urlEnv, secretEnv, toValues }) => ({
    key, name, unit,
    async run({ range }) {
      const secret = String(env[secretEnv] || '');
      const baseUrl = String(env[urlEnv] || '') || await serviceUrl(code);
      if (secret.length < 32 || !baseUrl) return { state: 'not_connected', values: {}, note: `${secret.length < 32 ? `${secretEnv} 없음` : '서비스 주소 없음'} · 연동 전` };
      const cacheKey = `${key}|${range.from}|${range.to}`;
      try {
        const s = await fetchSummary({ baseUrl, secret, range, fetchImpl });
        const values = toValues(s);
        last.set(cacheKey, { values, at: s.generatedAt || new Date().toISOString() });
        return { values, note: code === 'gb' ? (s.liveOrders ? '실결제 주문만 셉니다.' : `결제 모드 ${s.paymentMode || '알 수 없음'}: 실결제 전`) : '' };
      } catch (e) {
        const prev = last.get(cacheKey);
        if (!prev) throw e;
        const values = Object.fromEntries(Object.entries(prev.values).map(([k, v]) => [k, v.state === 'ok' ? { ...v, state: 'stale', note: `마지막 값(${new Date(prev.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}) · 지금 응답 없음` } : v]));
        return { values, state: 'error', note: `응답 없음, 마지막 값 표시: ${String(e?.message || e).slice(0, 120)}` };
      }
    },
  });
  return [
    make({ key: 'gb_summary', name: '그린바스켓 자사몰 요약', unit: 'gb', code: 'gb', urlEnv: 'HUB_SUMMARY_URL_GB', secretEnv: 'HUB_CLIENT_GB_SECRET', toValues: gbValues }),
    make({ key: 'studio_summary', name: '콘텐츠제작소 요약', unit: 'studio', code: 'studio', urlEnv: 'HUB_SUMMARY_URL_STUDIO', secretEnv: 'HUB_CLIENT_STUDIO_SECRET', toValues: studioValues }),
  ];
}
