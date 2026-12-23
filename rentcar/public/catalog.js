// 차종·가격 데이터. 브라우저와 서버(rentcar/server.mjs)가 같이 씁니다. 가격 단위는 만원입니다.
// 새 차종을 넣거나 가격을 고칠 때는 제조사 공식 가격표를 보고 date(가격표 기준일)도 같이 바꿔 주세요.
//  - eng: [엔진 이름, 트림별 가격]   - seat: [좌석, 추가금]   - awd: 4WD 추가금, noawd: 4WD를 못 고르는 트림 번호
//  - colors: [색상, 트림별 추가금(0=선택 불가), 그림 색]
//  - opt: [옵션, 트림별 가격(0=선택 불가), 프레스티지에서 먼저 필요한 옵션]
export const TRIMS = ['프레스티지', '노블레스', '시그니처', 'X-Line', '블랙 에디션'];
const CL = '12.3인치 클러스터';
const PEARL = '스노우 화이트 펄';

export const CARS = {
  sorento: {
    name: '쏘렌토', url: 'https://www.kia.com/kr/vehicles/sorento/price', date: '2026-12-01',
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
    name: '카니발 9인승', url: 'https://www.kia.com/kr/vehicles/carnival/price', date: '2026-12-01',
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
    name: '스포티지', url: 'https://www.kia.com/kr/vehicles/sportage/price', date: '2026-12-01',
    eng: [['1.6 가솔린 터보', [2944, 3322, 3557, 3622, 3587]], ['1.6 터보 하이브리드', [3536, 3903, 4138, 4203, 4168]]],
    seat: [['5인승', 0]], awd: 223, noawd: 4,
    colors: [[PEARL, [8, 8, 8, 8, 0], '#f7f6f1'], ['쉐도우 매트 그레이', [0, 0, 0, 30, 0], '#8a8b88']],
    opt: [
      ['스타일', [69, 89, 0, 0, 0]], ['컴포트 I', [104, 0, 0, 0, 0]], ['컴포트 II', [0, 59, 0, 0, 0]], ['19인치 전면가공 휠', [0, 0, 25, 0, 0]],
      ['프리미엄', [0, 0, 64, 64, 0]], ['드라이브 와이즈', [0, 91, 91, 91, 91]], ['빌트인 캠 2', [45, 45, 45, 45, 45]], ['모니터링', [0, 114, 114, 114, 114]],
      ['KRELL 프리미엄 사운드', [0, 59, 59, 59, 59]], ['헤드업 디스플레이', [0, 59, 0, 0, 0]], ['파노라마 선루프', [119, 109, 109, 109, 109]],
    ],
  },
};

/** 전체 차종 목록. full이 있으면 옵션·가격까지 고르고, 없으면 차종만 고르고 상담을 신청합니다. */
export const BRANDS = {
  '기아': ['쏘렌토', '카니발', '스포티지', '셀토스', '레이', '모닝', 'K5', 'K8', '니로', '타스만', 'EV3', 'EV4', 'EV5', 'EV6', 'EV9'],
  '현대': ['그랜저', '쏘나타', '아반떼', '싼타페', '투싼', '팰리세이드', '코나', '스타리아', '아이오닉5', '아이오닉6', '아이오닉9'],
  '제네시스': ['G70', 'G80', 'G90', 'GV60', 'GV70', 'GV80'],
  '테슬라': ['모델3', '모델Y'],
  'BMW': ['3시리즈', '5시리즈', 'X3', 'X5'],
  '벤츠': ['C클래스', 'E클래스', 'GLC', 'GLE'],
  '르노·KGM': ['그랑콜레오스', '토레스', '액티언'],
};
export const FULL = { '쏘렌토': 'sorento', '카니발': 'carnival', '스포티지': 'sportage' };

export const CHOICES = {
  who: ['개인', '개인사업자', '법인'],
  term: ['60개월', '48개월', '36개월', '상담 후 결정'],
  km: ['2만 km', '1만 km', '3만 km', '3만 km 넘게'],
  timing: ['1개월 안', '3개월 안', '아직 알아보는 중'],
};
export const CONSENT_VERSION = '2026-12-23-draft';

export const colorsOf = (car, trim) => [['기본 색상', 0, '#5d6670'], ...car.colors.filter(c => c[1][trim]).map(c => [c[0], c[1][trim], c[2]])];
export const hasAwd = (car, trim) => Boolean(car.awd) && car.noawd !== trim;
export const requiredFor = (opt, trim) => (trim === 0 ? opt[2] : undefined);

/** 고른 내용으로 가격 줄과 합계를 계산합니다. 고를 수 없는 조합이면 null입니다. */
export function quote(sel) {
  const car = Object.hasOwn(CARS, String(sel?.car)) ? CARS[sel.car] : null;
  if (!car || !Array.isArray(sel.opt)) return null;
  const eng = car.eng[sel.eng]; const trimName = TRIMS[sel.trim]; const seat = car.seat[sel.seat];
  if (!eng || !trimName || !seat) return null;
  const color = colorsOf(car, sel.trim)[sel.col];
  if (!color || (sel.awd && !hasAwd(car, sel.trim))) return null;
  const lines = [[`${eng[0]} ${trimName}`, eng[1][sel.trim]]];
  if (car.seat.length > 1) lines.push([seat[0], seat[1]]);
  if (sel.awd) lines.push(['전자식 4WD', car.awd]);
  if (color[1]) lines.push([color[0], color[1]]);
  const names = new Set(sel.opt);
  for (const o of car.opt) {
    if (!names.delete(o[0])) continue;
    const need = requiredFor(o, sel.trim);
    if (!o[1][sel.trim] || (need && !sel.opt.includes(need))) return null;
    lines.push([o[0], o[1][sel.trim]]);
  }
  if (names.size) return null;
  return { car: car.name, engine: eng[0], trim: trimName, lines, extras: lines.slice(1).map(l => l[0]), sum: lines.reduce((a, l) => a + l[1], 0), date: car.date };
}

/** 어떤 차종 이름이든 전체 목록에 있는지 */
export const isKnownModel = name => Object.values(BRANDS).some(list => list.includes(name));
