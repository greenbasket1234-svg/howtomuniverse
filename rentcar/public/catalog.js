// 차종·가격 데이터. 브라우저와 서버(rentcar/server.mjs)가 같이 씁니다. 가격 단위는 만원입니다.
// 새 차종을 넣거나 가격을 고칠 때는 제조사 공식 가격표를 보고 date(가격표 기준일)도 같이 바꿔 주세요.
//  - trims: 트림 이름(없으면 TRIMS)   - eng: [엔진 이름, 트림별 가격(0=그 엔진에 없는 트림)]
//  - seat: [좌석, 추가금]   - awd: 4WD 추가금, awdEng: 4WD를 고를 수 있는 엔진 번호(없으면 전부), noawd: 4WD를 못 고르는 트림 번호
//  - colors: [색상, 트림별 추가금(0=선택 불가), 그림 색]
//  - opt: [옵션, 트림별 가격(0=선택 불가), 먼저 필요한 옵션(그 트림에 있을 때만), 고를 수 있는 엔진 번호들(없으면 전부)]
//  - 수입차(brand가 있는 차)는 imports.js에 있습니다.
//  - partial: 가격표의 옵션을 아직 다 옮기지 않은 차종. 화면에 안내 문구가 나옵니다.   - shape: 그림 모양(common.js)
import { IMPORTS, IMPORT_NAMES } from './imports.js';

export const TRIMS = ['프레스티지', '노블레스', '시그니처', 'X-Line', '블랙 에디션'];
const CL = '12.3인치 클러스터';
const PEARL = '스노우 화이트 펄';

export const CARS = {
  sorento: {
    name: '쏘렌토', kind: '중형 SUV', shape: 'suv', url: 'https://www.kia.com/kr/vehicles/sorento/price', date: '2026-12-01',
    eng: [['2.5 가솔린 터보', [3641, 3966, 4247, 4341, 4441]], ['1.6 터보 하이브리드', [4063, 4399, 4676, 4770, 4895]]],
    seat: [['5인승', 0], ['6인승', 84], ['7인승', 69]], awd: 232,
    colors: [[PEARL, [8, 8, 8, 8, 0], '#f7f6f1']],
    opt: [
      ['스타일', [124, 114, 0, 0, 0]], [CL, [59, 0, 0, 0, 0]], ['드라이브 와이즈', [129, 129, 129, 129, 129], CL],
      ['HUD + 빌트인 캠 2', [119, 119, 119, 119, 119], CL], ['컴포트', [0, 0, 60, 60, 0]], ['스마트 커넥트', [0, 60, 50, 50, 50]],
      ['KRELL 프리미엄 사운드', [0, 64, 64, 64, 64]], ['파노라마 선루프', [109, 109, 109, 109, 109]],
    ],
  },
  carnival: {
    name: '카니발 9인승', kind: '대형 승합', shape: 'van', url: 'https://www.kia.com/kr/vehicles/carnival/price', date: '2026-12-01',
    eng: [['3.5 가솔린', [3686, 4121, 4456, 4532, 4592]], ['터보 하이브리드', [4141, 4576, 4911, 4987, 5047]]],
    seat: [['9인승', 0]], awd: 0,
    colors: [[PEARL, [8, 8, 8, 8, 8], '#f7f6f1']],
    opt: [
      ['컨비니언스', [110, 0, 0, 0, 0]], ['스타일', [70, 70, 70, 0, 0]], [CL, [60, 0, 0, 0, 0]], ['드라이브 와이즈', [120, 75, 75, 75, 75], CL],
      ['모니터링 팩', [90, 120, 120, 120, 120], CL], ['컴포트', [0, 146, 146, 146, 146]], ['스마트 커넥트', [0, 75, 75, 75, 75]],
      ['HUD + 빌트인 캠 2', [0, 120, 120, 120, 120]], ['BOSE 프리미엄 사운드', [0, 0, 90, 90, 90]], ['듀얼 선루프', [0, 80, 80, 80, 80]],
    ],
  },
  sportage: {
    name: '스포티지', kind: '준중형 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/sportage/price', date: '2026-12-01',
    eng: [['1.6 가솔린 터보', [2944, 3322, 3557, 3622, 3587]], ['1.6 터보 하이브리드', [3536, 3903, 4138, 4203, 4168]]],
    seat: [['5인승', 0]], awd: 223, noawd: [4],
    colors: [[PEARL, [8, 8, 8, 8, 0], '#f7f6f1'], ['쉐도우 매트 그레이', [0, 0, 0, 30, 0], '#8a8b88']],
    opt: [
      ['스타일', [69, 89, 0, 0, 0]], ['컴포트 I', [104, 0, 0, 0, 0]], ['컴포트 II', [0, 59, 0, 0, 0]], ['19인치 전면가공 휠', [0, 0, 25, 0, 0]],
      ['프리미엄', [0, 0, 64, 64, 0]], ['드라이브 와이즈', [0, 91, 91, 91, 91]], ['빌트인 캠 2', [45, 45, 45, 45, 45]], ['모니터링', [0, 114, 114, 114, 114]],
      ['KRELL 프리미엄 사운드', [0, 59, 59, 59, 59]], ['헤드업 디스플레이', [0, 59, 0, 0, 0]], ['파노라마 선루프', [119, 109, 109, 109, 109]],
    ],
  },
  seltos: {
    name: '셀토스', kind: '소형 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/seltos/price', date: '2026-12-01', partial: true,
    trims: ['트렌디', '프레스티지', '시그니처', 'X-Line'],
    eng: [['1.6 가솔린 터보', [2575, 2938, 3175, 3293]], ['하이브리드', [3073, 3413, 3650, 3766]]],
    seat: [['5인승', 0]], awd: 198, awdEng: [0], noawd: [0], colors: [],
    opt: [
      ['스타일', [109, 89, 89, 0]], ['컨비니언스', [99, 0, 0, 0]], ['내비게이션', [79, 0, 0, 0], undefined, [0]], ['내비게이션', [54, 0, 0, 0], undefined, [1]],
      ['빌트인 캠 2 플러스', [45, 45, 45, 0], '내비게이션'], [CL, [40, 40, 0, 0], '내비게이션'], ['드라이브 와이즈', [119, 119, 79, 0], CL],
      ['모니터링', [0, 104, 104, 0], CL], ['헤드업 디스플레이', [0, 59, 59, 0], CL], ['컴포트', [0, 99, 40, 0]],
      ['하만카돈 프리미엄 사운드', [0, 0, 89, 0]], ['파노라마 선루프', [0, 109, 109, 0]], ['실내 V2L', [0, 69, 69, 0], undefined, [1]],
    ],
  },
  santafe: {
    name: '싼타페', kind: '중형 SUV, 짐칸이 넓음', shape: 'suv', url: 'https://www.hyundai.com/contents/repn-car/catalog/santafe-2026-price.pdf', date: null, partial: true,
    trims: ['Exclusive', 'Prestige', 'H-Pick', 'Black Exterior', 'Calligraphy', 'Black Ink'],
    eng: [['2.5 가솔린 터보', [3657, 3944, 4209, 4244, 4547, 4547]]],
    seat: [['5인승', 0], ['6인승', 104], ['7인승', 69]], awd: 223, awdName: 'HTRAC', colors: [],
    opt: [
      ['동승석 전동시트', [20, 0, 0, 0, 0, 0]], ['헤드업 디스플레이', [59, 59, 0, 0, 0, 0]], ['시트플러스', [0, 74, 0, 0, 0, 0]], ['파킹 어시스트 플러스', [119, 119, 0, 0, 0, 0]],
      ['디자인 플러스', [0, 135, 0, 0, 0, 0]], ['빌트인 캠 2 + 증강현실 내비게이션', [45, 45, 45, 45, 45, 45]], ['BOSE 프리미엄 사운드', [0, 0, 64, 64, 64, 64]], ['듀얼 와이드 선루프', [99, 89, 89, 89, 89, 89]],
    ],
  },
  k5: {
    name: 'K5', kind: '중형 세단', shape: 'sedan', url: 'https://www.kia.com/kr/vehicles/k5/price', date: '2026-12-01', partial: true,
    trims: ['스마트 셀렉션', '프레스티지', '베스트 셀렉션', '노블레스', '시그니처'],
    eng: [['2.0 가솔린', [2763, 2892, 3014, 3244, 3558]], ['1.6 가솔린 터보', [0, 2973, 3095, 3368, 3637]], ['하이브리드', [0, 3434, 3543, 3770, 4064]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [
      ['스타일', [0, 89, 40, 89, 0], undefined, [0]], ['스타일', [0, 0, 70, 79, 0], undefined, [1]], ['스타일', [0, 0, 70, 89, 0], undefined, [2]],
      ['컴포트', [0, 99, 0, 89, 40]], ['드라이브 와이즈', [0, 45, 0, 45, 0]], ['클러스터 팩', [0, 104, 0, 0, 0], undefined, [0, 1]], ['클러스터 팩', [0, 69, 0, 0, 0], undefined, [2]],
      ['HUD + 빌트인 캠 2', [0, 109, 0, 109, 109], '클러스터 팩'], ['빌트인 캠 2', [0, 0, 45, 0, 0]], ['모니터링', [0, 0, 115, 0, 0]], ['KRELL 프리미엄 사운드', [0, 0, 0, 59, 59]],
      ['블랙 핏', [0, 0, 0, 0, 49], undefined, [0, 1]], ['블랙 핏', [0, 0, 0, 0, 69], undefined, [2]], ['파노라마 선루프', [0, 109, 109, 109, 109]],
    ],
  },
  k8: {
    name: 'K8', kind: '준대형 세단', shape: 'sedan', url: 'https://www.kia.com/kr/vehicles/k8/price', date: '2026-12-01', partial: true,
    trims: ['노블레스 라이트', '베스트 셀렉션', '노블레스', '시그니처', '시그니처 블랙'],
    eng: [['2.5 가솔린', [3731, 3885, 4143, 4502, 4660]], ['하이브리드', [4367, 4520, 4778, 5138, 5275]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [119, 0, 0, 0, 0]], ['드라이브 와이즈', [109, 0, 0, 0, 0]], ['파노라마 선루프', [109, 0, 0, 0, 0]]],
  },
  morning: {
    name: '모닝', kind: '경차', shape: 'mini', url: 'https://www.kia.com/kr/vehicles/morning/price', date: '2026-12-01', partial: true,
    trims: ['트렌디', '프레스티지', '시그니처', 'GT-Line'],
    eng: [['1.0 가솔린', [1421, 1601, 1816, 1911]]], seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [0, 85, 85, 0]], ['드라이브 와이즈', [0, 50, 0, 0]], ['내비게이션', [0, 70, 70, 0]], ['컨비니언스', [0, 15, 0, 0]], ['스마트 패키지', [0, 0, 18, 0]], ['선루프', [0, 0, 40, 0]]],
  },
  ray: {
    name: '레이', kind: '박스형 경차, 짐 싣기 좋음', shape: 'box', url: 'https://www.kia.com/kr/vehicles/ray/price', date: '2026-12-01', partial: true,
    trims: ['트렌디', '프레스티지', '시그니처', 'X-Line'],
    eng: [['1.0 가솔린', [1555, 1815, 1955, 2060]]], seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [50, 50, 50, 0]], ['15인치 휠', [50, 40, 0, 0]], ['컴포트 I', [60, 0, 0, 0]], ['컴포트 II', [0, 30, 0, 0]], ['드라이브 와이즈', [30, 30, 0, 0]], ['8인치 내비게이션', [145, 50, 50, 50]]],
  },
  ev3: {
    name: 'EV3', kind: '소형 전기 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/ev3/price', date: '2026-12-01', partial: true, ev: true,
    trims: ['에어', '어스', 'GT-Line'], eng: [['스탠다드', [4203, 4618, 4708]], ['롱레인지', [4645, 5060, 5150]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [94, 0, 0]], ['드라이브 와이즈', [109, 109, 109]], ['모니터링', [104, 104, 104]], ['헤드업 디스플레이', [59, 59, 59]], ['빌트인 캠 2 플러스', [45, 45, 45]],
      ['하만카돈 프리미엄 사운드', [0, 59, 59]], ['와이드 선루프', [64, 64, 64], '스타일']],
  },
  ev5: {
    name: 'EV5', kind: '준중형 전기 SUV', shape: 'suv', url: 'https://www.kia.com/kr/vehicles/ev5/price', date: '2026-12-01', partial: true, ev: true,
    trims: ['에어', '어스', 'GT-Line'], eng: [['스탠다드', [4401, 4795, 4911]], ['롱레인지', [4842, 5237, 5353]]],
    seat: [['5인승', 0]], awd: 237, awdEng: [1], colors: [],
    opt: [['스타일', [89, 0, 0]], ['컴포트 I', [138, 0, 0]], ['컴포트 II', [0, 64, 64]], ['스마트 커넥트', [128, 74, 74]], ['드라이브 와이즈', [134, 134, 134]], ['모니터링', [138, 138, 138]],
      ['빌트인 캠 2 플러스', [59, 45, 45]], ['하만카돈 프리미엄 사운드', [0, 64, 64]], ['파노라마 선루프', [119, 109, 109]]],
  },
  ...IMPORTS,
};

/** 전체 차종 목록. FULL에 있으면 옵션·가격까지 고르고, 없으면 차종만 고르고 상담을 신청합니다. */
const DOMESTIC = {
  '기아': ['쏘렌토', '카니발', '스포티지', '셀토스', '레이', '모닝', 'K5', 'K8', '니로', '타스만', 'EV3', 'EV4', 'EV5', 'EV6', 'EV9'],
  '현대': ['그랜저', '쏘나타', '아반떼', '싼타페', '투싼', '팰리세이드', '코나', '스타리아', '아이오닉5', '아이오닉6', '아이오닉9'],
  '제네시스': ['G70', 'G80', 'G90', 'GV60', 'GV70', 'GV80'],
  '르노·KGM': ['그랑콜레오스', '토레스', '액티언'],
};
const importBrands = {};
for (const c of Object.values(IMPORTS)) (importBrands[c.brand] ??= []).push(c.name);
for (const [brand, list] of Object.entries(IMPORT_NAMES)) (importBrands[brand] ??= []).push(...list);
export const BRANDS = { ...DOMESTIC, ...importBrands };
/** 차종이 속한 브랜드 */
export const brandOf = car => car.brand || Object.keys(DOMESTIC).find(b => DOMESTIC[b].includes(car.name.split(' ')[0]));
/** 상담 신청과 견적에 쓰는 이름. 수입차는 브랜드를 붙입니다. */
const withBrand = (brand, name) => (Object.hasOwn(importBrands, brand) && !name.startsWith(brand) ? `${brand} ${name}` : name);
export const fullName = car => withBrand(car.brand, car.name);
/** 목록의 차종 이름을 신청함에 남길 이름으로 바꿉니다. 'A5' → '아우디 A5' */
export const modelLabel = name => withBrand(Object.keys(BRANDS).find(b => BRANDS[b].includes(name)), name);
/** 옵션과 가격까지 고를 수 있는 차종: 목록의 이름 → CARS 키 */
export const FULL = Object.fromEntries(Object.entries(CARS).map(([k, c]) => [c.brand ? c.name : c.name.split(' ')[0], k]));

export const CHOICES = {
  who: ['개인', '개인사업자', '법인'],
  term: ['60개월', '48개월', '36개월', '상담 후 결정'],
  km: ['2만 km', '1만 km', '3만 km', '3만 km 넘게'],
  timing: ['1개월 안', '3개월 안', '아직 알아보는 중'],
};
export const CONSENT_VERSION = '2026-12-24-draft4';

/** 만원 단위 금액을 읽기 쉽게 씁니다. 17120 → '1억 7,120만 원' */
export const won = n => {
  const rest = n % 10000; const parts = [];
  if (n >= 10000) parts.push(`${Math.floor(n / 10000)}억`);
  if (rest || n < 10000) parts.push(`${rest.toLocaleString('ko-KR')}만`);
  return `${parts.join(' ')} 원`;
};

export const trimsOf = car => car.trims || TRIMS;
export const colorsOf = (car, trim) => [['기본 색상', 0, '#5d6670'], ...car.colors.filter(c => c[1][trim]).map(c => [c[0], c[1][trim], c[2]])];
export const hasAwd = (car, eng, trim) => Boolean(car.awd) && !(car.noawd || []).includes(trim) && (!car.awdEng || car.awdEng.includes(eng));
export const awdName = car => car.awdName || '전자식 4WD';
/** 이 엔진·트림에서 고를 수 있는 옵션 [{ name, price, need }] */
export function optionsOf(car, eng, trim) {
  const list = car.opt.filter(o => o[1][trim] && (!o[3] || o[3].includes(eng)));
  return list.map(o => ({ name: o[0], price: o[1][trim], need: o[2] && list.some(x => x[0] === o[2]) ? o[2] : null }));
}
/** 고를 수 없는 옵션은 빼고, 먼저 필요한 옵션은 채웁니다. */
export function fitOptions(car, eng, trim, names) {
  const all = optionsOf(car, eng, trim); const out = new Set();
  const add = name => { const o = all.find(x => x.name === name); if (!o || out.has(name)) return; out.add(name); if (o.need) add(o.need); };
  names.forEach(add);
  return all.filter(o => out.has(o.name)).map(o => o.name);
}

/** 고른 내용으로 가격 줄과 합계를 계산합니다. 고를 수 없는 조합이면 null입니다. */
export function quote(sel) {
  const car = Object.hasOwn(CARS, String(sel?.car)) ? CARS[sel.car] : null;
  if (!car || !Array.isArray(sel.opt)) return null;
  const eng = car.eng[sel.eng]; const trimName = trimsOf(car)[sel.trim]; const seat = car.seat[sel.seat];
  if (!eng || !trimName || !seat || !eng[1][sel.trim]) return null;
  const color = colorsOf(car, sel.trim)[sel.col];
  if (!color || (sel.awd && !hasAwd(car, sel.eng, sel.trim))) return null;
  const lines = [[`${eng[0]} ${trimName}`, eng[1][sel.trim]]];
  if (car.seat.length > 1) lines.push([seat[0], seat[1]]);
  if (sel.awd) lines.push([awdName(car), car.awd]);
  if (color[1]) lines.push([color[0], color[1]]);
  const names = new Set(sel.opt);
  for (const o of optionsOf(car, sel.eng, sel.trim)) {
    if (!names.delete(o.name)) continue;
    if (o.need && !sel.opt.includes(o.need)) return null;
    lines.push([o.name, o.price]);
  }
  if (names.size) return null;
  return { car: fullName(car), engine: eng[0], trim: trimName, lines, extras: lines.slice(1).map(l => l[0]), sum: lines.reduce((a, l) => a + l[1], 0), date: car.date };
}

/** 어떤 차종 이름이든 전체 목록에 있는지 */
export const isKnownModel = name => Object.values(BRANDS).some(list => list.includes(name));

/** 견적서 점검 항목: [키, 이름, 업체에 물어볼 말, 확인해야 하는 이유] */
export const CHECK_ITEMS = [
  ['months', '계약 기간', '계약 기간은 몇 개월이고, 연장할 수 있나요?', '기간이 다르면 월 납입금을 바로 비교할 수 없어요.'],
  ['km', '약정 거리', '1년에 몇 km까지 탈 수 있나요?', '짧게 잡으면 월 납입금은 줄지만 초과 요금이 생길 수 있어요.'],
  ['prepay', '선납금·보증금', '선납금과 보증금은 각각 얼마이고, 만기에 돌려받는 돈인가요?', '선납금은 돌려받지 못하고, 보증금은 만기에 돌려받는 돈이에요.'],
  ['residual', '만기 인수 가격', '만기에 차를 인수하면 얼마를 내야 하나요?', '이 금액을 알아야 다른 견적과 비교할 수 있어요.'],
  ['service', '정비 포함 범위', '엔진오일, 타이어 같은 소모품 정비가 월 납입금에 들어 있나요?', '빠져 있으면 소모품 비용을 따로 내요.'],
  ['ins', '보험·운전자 연령', '보험 보장 범위와 운전할 수 있는 나이는 어떻게 되나요?', '가족이 함께 운전하면 나이 조건이 중요해요.'],
  ['deduct', '사고 때 자기부담금', '사고가 나면 제가 내는 돈은 건당 얼마인가요?', '사고 때마다 내는 돈이라 꼭 확인해야 해요.'],
  ['cancel', '중도 해지 위약금', '중간에 해지하면 위약금을 어떻게 계산하나요?', '사정이 생겨 일찍 반납하면 큰 비용이 될 수 있어요.'],
  ['over', '초과 주행 요금', '약정 거리를 넘으면 1km에 얼마를 내나요?', '많이 타는 분은 만기에 추가 비용이 생겨요.'],
];
