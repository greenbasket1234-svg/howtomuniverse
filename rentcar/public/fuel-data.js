// 연료비 계산 자료. 숫자를 바꾸면 FUEL.date와 EFF_DATE도 같이 고쳐 주세요.
import { CARS, ESTIMATE, estimate, quote } from './catalog.js';

/** 연료 단가(원). 기름과 LPG는 리터당 전국 평균(오피넷), 전기는 공공 충전기 kWh당 요금입니다. */
export const FUEL = {
  date: '2026-12-23', gasoline: 1809, diesel: 1801, lpg: 1178,
  slow: 295, fast: 348.4, chargeDate: '2026-08-01',
};
export const EFF_DATE = '2026-12-24';
export const FUEL_NAME = { gasoline: '가솔린', hybrid: '하이브리드', lpg: 'LPG', ev: '전기' };

/**
 * 공인 복합연비(km/L, 전기는 km/kWh). 엔진 순서는 catalog.js의 eng와 같고 값은 [2WD, 4WD]입니다.
 * 가장 작은 휠, 빌트인 캠이 없는 사양 기준입니다. 확인하지 못한 값은 null로 두면 화면에 나오지 않습니다.
 * 기아: kia.com 차종별 제원. 쏘나타, 코나 가솔린, 캐스퍼 전기: hyundai.com 제원.
 * 나머지(코나 하이브리드, 팰리세이드, 스타리아, 아이오닉5·9, 토레스, 그랑콜레오스): 제조사 공개값을 옮긴 기사와 정리 글.
 * 싼타페, 투싼: hyundai.com 제원표. 그랜저, 아반떼: 공인연비를 옮긴 가격 정리 글.
 */
const EFF = {
  sorento: [[10.8, 9.9], [15.7, 13.8]], carnival: [[9.0], [14.0]], sportage: [[12.3, 11.1], [16.3, 14.7]],
  seltos: [[12.5, 11.0], [19.5]], k5: [[12.6], [13.7], [19.8]], k8: [[12.0], [18.1]], morning: [[14.7]], ray: [[12.9]],
  ev3: [[5.2], [5.4, 4.8]], ev5: [[5.1], [5.0, 4.7]], niro: [[20.2]], ev6: [[5.5], [5.3, 5.0]], ev9: [[4.2], [4.2], [3.8]],
  k9: [[9.0, 8.4], [8.7, 8.1]], sonata: [[12.6], [13.5], [9.7], [19.4]], kona: [[13.6], [13.0, 11.2], [19.8]],
  santafe: [[10.6, 9.6], [15.6, 14.2]], tucson: [[12.2, 10.8], [17.4, 15.2]], grandeur: [[11.6], [10.0, 9.1], [7.7], [18.4]], avante: [[14.3], [21.2]],
  casper: [null, [5.8], [5.6]], palisade: [[9.7, 8.6], [9.7, 8.6], [14.1, 12.5], [14.1, 12.5]], staria: [[6.7], [12.7], null],
  ioniq5: [[5.2], [5.2, 4.8]], ioniq9: [[4.3, 4.1]], torres: [null, [15.7], null], grandkoleos: [[15.7], [11.1, 9.8]],
};

/** 엔진 이름으로 연료를 알아냅니다. */
export const typeOf = (car, engine) => (car.ev || /전기|EV/.test(engine) ? 'ev' : /하이브리드/.test(engine) ? 'hybrid' : /LP/.test(engine) ? 'lpg' : /디젤/.test(engine) ? 'diesel' : 'gasoline');

/** 고른 차의 한 달 연료비(만원). 연비를 모르면 null입니다. */
export function fuelCost(sel, km, charge = 'slow') {
  const eff = EFF[sel?.car]?.[sel.eng]?.[sel.awd ? 1 : 0];
  if (!eff) return null;
  const type = typeOf(CARS[sel.car], CARS[sel.car].eng[sel.eng][0]);
  const price = type === 'ev' ? FUEL[charge] : FUEL[type === 'hybrid' ? 'gasoline' : type];
  return { type, eff, unit: type === 'ev' ? 'km/kWh' : 'km/L', monthly: km / eff * price / 12 / 10000 };
}

/** 크기가 비슷한 차끼리 묶습니다. 숫자는 비교할 엔진 번호입니다. */
export const GROUPS = {
  small: ['소형 SUV', { seltos: [0, 1], kona: [0, 2], niro: [0], ev3: [0] }],
  mid: ['중형 SUV', { sportage: [0, 1], tucson: [0, 1], sorento: [0, 1], santafe: [0, 1], grandkoleos: [1, 0], ev5: [0], ioniq5: [0] }],
  sedan: ['중형 이하 세단', { avante: [0, 1], k5: [0, 2], sonata: [0, 2, 3] }],
  grand: ['준대형 세단', { k8: [0, 1], grandeur: [0, 2, 3] }],
  large: ['대형·패밀리', { carnival: [0, 1], palisade: [0, 2], staria: [0, 1], ev9: [0], ioniq9: [0] }],
  light: ['경차', { morning: [0], ray: [0], casper: [1, 2] }],
};

/** 선납금과 보증금이 다르면 월 금액을 견줄 수 없어서 둘 다 없는 조건으로 맞춥니다. */
const condOf = (km, months) => ({ ...ESTIMATE.defaults, months, prepayPct: 0, depositPct: 0, km });

/** 같은 차는 모든 엔진에 있는 가장 낮은 트림으로 맞춰, 월 렌트료와 연료비를 더해 싼 순서로 돌려줍니다. */
export function compareFuel(group, { km = 20000, months = 60, charge = 'slow', subsidy = 0 } = {}) {
  return Object.entries(GROUPS[group][1]).flatMap(([car, engines]) => {
    const { eng } = CARS[car];
    const shared = eng[engines[0]][1].findIndex((_, i) => engines.every(e => eng[e][1][i]));
    return engines.map(e => {
      const trim = shared >= 0 ? shared : eng[e][1].findIndex(Boolean);
      const selection = { car, eng: e, trim, seat: 0, awd: 0, col: 0, opt: [] };
      const q = quote(selection); const fuel = fuelCost(selection, km, charge);
      // 전기차 보조금은 지역마다 달라서 고객이 고른 금액만큼 차량 가격에서 뺍니다.
      const rent = estimate(q.sum - (fuel.type === 'ev' ? subsidy : 0), condOf(km, months)).monthly;
      return { selection, q, fuel, rent, total: rent + fuel.monthly };
    });
  }).sort((a, b) => a.total - b.total);
}

/** 같은 차의 가솔린과 하이브리드를 견줘, 하이브리드가 싸지는 연 주행거리(km)를 찾습니다. 6만 km까지 없으면 null입니다. */
export function breakEven(group, months = 60) {
  return Object.entries(GROUPS[group][1]).flatMap(([car]) => {
    const at = km => { const rows = compareFuel(group, { km, months }).filter(r => r.selection.car === car); return [rows.find(r => r.fuel.type === 'gasoline'), rows.find(r => r.fuel.type === 'hybrid')]; };
    const [gas, hybrid] = at(20000);
    if (!gas || !hybrid) return [];
    let from = null;
    for (let km = 5000; km <= 60000 && from === null; km += 1000) { const [g, h] = at(km); if (h.total <= g.total) from = km; }
    return [{ car: gas.q.car, from, saving: (gas.fuel.monthly - hybrid.fuel.monthly) * 12, rentGap: hybrid.rent - gas.rent }];
  });
}

/**
 * 고른 차들을 같은 조건으로 견줘 월 부담이 적은 순서로 돌려줍니다. 월 부담 = 월 납입금 + 월 연료비 + 선납금을 기간으로 나눈 값.
 * 한 대라도 공인 연비를 모르면 공평하지 않으므로 모두 연료비를 뺍니다(fuel: null).
 */
export function compareCars(selections, cond) {
  const rows = selections.map(selection => {
    const q = quote(selection); const est = estimate(q.sum, cond);
    return { selection, q, est, rent: est.monthly, upfront: est.prepay / cond.months, fuel: fuelCost(selection, cond.km), type: typeOf(CARS[selection.car], q.engine) };
  });
  const known = rows.every(r => r.fuel);
  return rows.map(r => ({ ...r, fuel: known ? r.fuel : null, total: r.rent + r.upfront + (known ? r.fuel.monthly : 0) })).sort((a, b) => a.total - b.total);
}

/** 두 차의 순서가 바뀌는 연 주행거리. { km, less: 그보다 적게 탈 때 유리한 차, more: 많이 탈 때 유리한 차 }, 바뀌지 않으면 null입니다. */
export function crossover(a, b, cond) {
  const best = km => compareCars([a, b], { ...cond, km })[0];
  const less = best(5000);
  if (!less.fuel) return null;
  for (let km = 6000; km <= 60000; km += 1000) { const now = best(km); if (now.selection !== less.selection) return { km, less, more: now }; }
  return null;
}
