// 첫 화면 "내 조건에 맞는 차" 추천. AI 없이 가격표(catalog.js)와 같은 추정식으로 고릅니다.
// 브라우저와 서버 테스트가 같이 씁니다. 금액은 모두 비교용 추정치(만원)이고 실제 견적이 아닙니다.
import { CARS, ESTIMATE, estimate, quote, trimsOf } from './catalog.js';

/** 첫 화면 선택지. 값은 상담 신청에도 그대로 남습니다. */
export const FINDER = {
  budget: ['상관없어요', '월 30만 원 이하', '월 40만 원 이하', '월 50만 원 이하', '월 70만 원 이하', '월 100만 원 이하', '월 100만 원 넘게'],
  body: ['상관없어요', 'SUV', '세단', '전기차', '승합·RV', '경차·소형'],
  origin: ['상관없어요', '국산차', '수입차'],
  contract: ['아직 모름', '장기렌트', '리스'],
};

/** 예산 선택지 → [최소, 최대] 월 금액(만원). null이면 제한 없음 */
export function budgetRange(label) {
  if (label === '월 100만 원 넘게') return [100, 250];
  const m = String(label || '').match(/월 (\d+)만 원 이하/);
  return m ? [0, Number(m[1])] : null;
}

/** 많이 찾는 차종 순서(편집 목록). 상담 신청이 쌓이면 신청 많은 순서로 바꿀 수 있어요. */
export const POPULAR = [
  'sorento', 'grandeur', 'carnival', 'sportage', 'avante', 'tucson', 'santafe', 'k5', 'sonata', 'palisade', 'k8', 'ray', 'casper',
  'ev3', 'kona', 'seltos', 'niro', 'ioniq5', 'ev6', 'gv70', 'g80', 'staria', 'ev5', 'ev9', 'morning', 'torres', 'grandkoleos',
  'bmw5', 'mbe', 'teslay', 'bmwx3', 'mbglc', 'bmw3', 'mbc', 'tesla3', 'bmwx5', 'mbgle', 'bmwx1', 'mbcla', 'polestar4', 'bmwi5',
];
const rank = key => { const i = POPULAR.indexOf(key); return i < 0 ? POPULAR.length + 1 : i; };

const BODY = {
  SUV: c => !c.ev && (c.shape === 'suv' || c.shape === 'suvS'),
  세단: c => !c.ev && c.shape === 'sedan',
  전기차: c => Boolean(c.ev),
  '승합·RV': c => c.shape === 'van' || c.shape === 'box',
  '경차·소형': c => c.shape === 'mini' || (c.shape === 'box' && !c.brand),
};
const ORIGIN = { 국산차: c => !c.brand, 수입차: c => Boolean(c.brand) };

/** 차 한 종의 기본 사양(엔진×트림, 옵션 없음)과 추정 월 납입금 */
function variants(key, cond) {
  const car = CARS[key]; const list = [];
  car.eng.forEach((e, eng) => trimsOf(car).forEach((_, trim) => {
    if (!e[1][trim]) return;
    const selection = { car: key, eng, trim, seat: 0, awd: 0, col: 0, opt: [] };
    const q = quote(selection); if (!q) return;
    const est = estimate(q.sum, cond); if (!est) return;
    list.push({ selection, q, est });
  }));
  return list.sort((a, b) => a.q.sum - b.q.sum);
}

function reasons(car, v, all, range) {
  const out = [car.kind];
  if (range && range[0] === 0) {
    const room = range[1] - v.est.monthly;
    if (v !== all[0] && room >= 0) out.push(`월 ${range[1]}만 원 안에서 고를 수 있는 높은 트림이에요`);
    else if (room >= 3) out.push(`예산보다 월 ${Math.round(room)}만 원쯤 여유가 있어요`);
  }
  if (/하이브리드/.test(v.q.engine)) out.push('하이브리드라 연료비 부담이 적어요');
  if (car.ev) out.push('전기차라 충전비가 적어요 (보조금은 빼지 않은 가격)');
  return out;
}

/**
 * 조건에 맞는 차 3대. input: { budget, body, origin } (FINDER 값), cond: 추정 조건(없으면 기본값)
 * 반환: { picks: [{ selection, q, est, over(예산 초과), why[] }], over: 예산 안에 드는 차가 하나도 없는지, cond }
 */
export function matchCars(input = {}, cond = ESTIMATE.defaults, count = 3) {
  const range = budgetRange(input.budget);
  const keys = Object.keys(CARS).filter(k => {
    const c = CARS[k];
    return (!BODY[input.body] || BODY[input.body](c)) && (!ORIGIN[input.origin] || ORIGIN[input.origin](c));
  });
  const rows = []; let chosen;
  for (const key of keys) {
    const all = variants(key, cond); if (!all.length) continue;
    let v;
    if (!range) v = all[0];
    else {
      const fit = all.filter(x => x.est.monthly >= range[0] && x.est.monthly <= range[1]);
      v = range[0] === 0 ? fit.at(-1) : fit[0];
    }
    if (v) rows.push({ key, v, all });
  }
  chosen = rows.sort((a, b) => rank(a.key) - rank(b.key)).slice(0, count).map(r => ({ ...r, over: false }));
  if (range && chosen.length < count) {
    // 예산 안에 드는 차가 모자라면 예산을 가장 조금 넘는 차를 "예산 초과"로 솔직하게 덧붙입니다.
    const taken = new Set(chosen.map(r => r.key));
    const extra = keys.filter(k => !taken.has(k)).map(key => {
      const all = variants(key, cond); const v = range[0] === 0 ? all[0] : all.at(-1);
      return { key, v, all, over: true };
    }).filter(r => r.v).sort((a, b) => Math.abs(a.v.est.monthly - range[1]) - Math.abs(b.v.est.monthly - range[1]));
    chosen.push(...extra.slice(0, count - chosen.length));
  }
  const over = chosen.length > 0 && chosen.every(r => r.over);
  return {
    over, cond,
    picks: chosen.map(({ key, v, all, over: o }) => ({ selection: v.selection, q: v.q, est: v.est, over: o, why: reasons(CARS[key], v, all, o ? null : range) })),
  };
}
