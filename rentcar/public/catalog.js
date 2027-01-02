// 차종·가격 데이터. 브라우저와 서버(rentcar/server.mjs)가 같이 씁니다. 가격 단위는 만원입니다.
// 새 차종을 넣거나 가격을 고칠 때는 제조사 공식 가격표를 보고 date(가격표 기준일)도 같이 바꿔 주세요.
//  - trims: 트림 이름(없으면 TRIMS)   - eng: [엔진 이름, 트림별 가격(0=그 엔진에 없는 트림)]
//  - seat: [좌석, 추가금]   - awd: 4WD 추가금, awdEng: 4WD를 고를 수 있는 엔진 번호(없으면 전부), noawd: 4WD를 못 고르는 트림 번호
//  - colors: [색상, 트림별 추가금(0=선택 불가), 그림 색]
//  - opt: [옵션, 트림별 가격(0=선택 불가), 먼저 필요한 옵션(그 트림에 있을 때만), 고를 수 있는 엔진 번호들(없으면 전부)]
//  - 하이브리드는 세제혜택(약 100만 원)을 빼지 않은 가격으로 맞춥니다. 2026-12-31 출고분까지만 주는 혜택이라 2027년 출고 차에는 없습니다.
//    토레스·액티언·스타리아 하이브리드는 혜택을 뺀 값인지 확인하지 못했습니다.
//  - 전기차도 세제혜택과 보조금을 빼지 않은 가격입니다(가격표의 '세제혜택 전'). 토레스 EVX는 최신 가격표를 찾지 못해 혜택을 뺀 예전 값입니다.
//  - 수입차(brand가 있는 차)는 imports.js에 있습니다.
//  - partial: 가격표의 옵션을 아직 다 옮기지 않은 차종. 화면에 안내 문구가 나옵니다.   - shape: 그림 모양(common.js)
import { IMPORTS, IMPORT_NAMES } from './imports.js';

export const TRIMS = ['프레스티지', '노블레스', '시그니처', 'X-Line', '블랙 에디션'];
const CL = '12.3인치 클러스터';
const PEARL = '스노우 화이트 펄';

export const CARS = {
  sorento: {
    name: '쏘렌토', kind: '중형 SUV', shape: 'suv', url: 'https://www.kia.com/kr/vehicles/sorento/price', date: '2027-01-01',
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
    name: '카니발 9인승', kind: '대형 승합', shape: 'van', url: 'https://www.kia.com/kr/vehicles/carnival/price', date: '2027-01-01',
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
    name: '스포티지', kind: '준중형 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/sportage/price', date: '2027-01-01',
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
    name: '셀토스', kind: '소형 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/seltos/price', date: '2027-01-01', partial: true,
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
    name: '싼타페', kind: '중형 SUV, 짐칸이 넓음', shape: 'suv', url: 'https://www.hyundai.com/kr/ko/e/vehicles/the-new-santafe/price', date: '2026-12-18', partial: true,
    trims: ['Exclusive', 'H-Pick', 'XRT', 'Calligraphy', 'Black Ink'],
    eng: [['2.5 가솔린 터보', [3856, 4229, 4379, 4809, 4859]], ['1.6 터보 하이브리드', [4314, 4693, 4843, 5239, 5289]]],
    seat: [['5인승', 0], ['6인승', 104], ['7인승', 69]], awd: 250, awdName: 'HTRAC', colors: [],
    opt: [
      ['17인치 플레오스 커넥트', [75, 0, 0, 0, 0]], ['빌트인 캠 2 Plus', [70, 70, 70, 70, 70], '17인치 플레오스 커넥트'], ['헤드업 디스플레이', [65, 0, 0, 0, 0]], ['플래티넘', [60, 0, 0, 0, 0]],
      ['익스테리어 디자인', [105, 105, 0, 0, 0]], ['인테리어 디자인', [0, 95, 0, 0, 0]], ['컴포트', [0, 95, 95, 0, 0]], ['디지털 키 2', [0, 40, 40, 0, 0]],
      ['BOSE 프리미엄 사운드', [0, 70, 70, 70, 70]], ['디지털 센터 미러', [0, 0, 0, 60, 60]], ['듀얼 와이드 선루프', [120, 110, 110, 110, 110]],
    ],
  },
  k5: {
    name: 'K5', kind: '중형 세단', shape: 'sedan', url: 'https://www.kia.com/kr/vehicles/k5/price', date: '2027-01-01', partial: true,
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
    name: 'K8', kind: '준대형 세단', shape: 'sedan', url: 'https://www.kia.com/kr/vehicles/k8/price', date: '2027-01-01', partial: true,
    trims: ['노블레스 라이트', '베스트 셀렉션', '노블레스', '시그니처', '시그니처 블랙'],
    eng: [['2.5 가솔린', [3731, 3885, 4143, 4502, 4660]], ['하이브리드', [4367, 4520, 4778, 5138, 5275]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [119, 0, 0, 0, 0]], ['드라이브 와이즈', [109, 0, 0, 0, 0]], ['파노라마 선루프', [109, 0, 0, 0, 0]]],
  },
  morning: {
    name: '모닝', kind: '경차', shape: 'mini', url: 'https://www.kia.com/kr/vehicles/morning/price', date: '2027-01-01', partial: true,
    trims: ['트렌디', '프레스티지', '시그니처', 'GT-Line'],
    eng: [['1.0 가솔린', [1421, 1601, 1816, 1911]]], seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [0, 85, 85, 0]], ['드라이브 와이즈', [0, 50, 0, 0]], ['내비게이션', [0, 70, 70, 0]], ['컨비니언스', [0, 15, 0, 0]], ['스마트 패키지', [0, 0, 18, 0]], ['선루프', [0, 0, 40, 0]]],
  },
  ray: {
    name: '레이', kind: '박스형 경차, 짐 싣기 좋음', shape: 'box', url: 'https://www.kia.com/kr/vehicles/ray/price', date: '2027-01-01', partial: true,
    trims: ['트렌디', '프레스티지', '시그니처', 'X-Line'],
    eng: [['1.0 가솔린', [1555, 1815, 1955, 2060]]], seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [50, 50, 50, 0]], ['15인치 휠', [50, 40, 0, 0]], ['컴포트 I', [60, 0, 0, 0]], ['컴포트 II', [0, 30, 0, 0]], ['드라이브 와이즈', [30, 30, 0, 0]], ['8인치 내비게이션', [145, 50, 50, 50]]],
  },
  ev3: {
    name: 'EV3', kind: '소형 전기 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/ev3/price', date: '2027-01-01', partial: true, ev: true,
    trims: ['에어', '어스', 'GT-Line'], eng: [['스탠다드', [4203, 4618, 4708]], ['롱레인지', [4645, 5060, 5150]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['스타일', [94, 0, 0]], ['드라이브 와이즈', [109, 109, 109]], ['모니터링', [104, 104, 104]], ['헤드업 디스플레이', [59, 59, 59]], ['빌트인 캠 2 플러스', [45, 45, 45]],
      ['하만카돈 프리미엄 사운드', [0, 59, 59]], ['와이드 선루프', [64, 64, 64], '스타일']],
  },
  ev5: {
    name: 'EV5', kind: '준중형 전기 SUV', shape: 'suv', url: 'https://www.kia.com/kr/vehicles/ev5/price', date: '2027-01-01', partial: true, ev: true,
    trims: ['에어', '어스', 'GT-Line'], eng: [['스탠다드', [4401, 4795, 4911]], ['롱레인지', [4842, 5237, 5353]]],
    seat: [['5인승', 0]], awd: 237, awdEng: [1], colors: [],
    opt: [['스타일', [89, 0, 0]], ['컴포트 I', [138, 0, 0]], ['컴포트 II', [0, 64, 64]], ['스마트 커넥트', [128, 74, 74]], ['드라이브 와이즈', [134, 134, 134]], ['모니터링', [138, 138, 138]],
      ['빌트인 캠 2 플러스', [59, 45, 45]], ['하만카돈 프리미엄 사운드', [0, 64, 64]], ['파노라마 선루프', [119, 109, 109]]],
  },

  avante: {
    name: '아반떼', kind: '준중형 세단', shape: 'sedan', url: 'https://www.hyundai.com/contents/repn-car/catalog/the-all-new-avante-hybrid_price.pdf', date: '2026-10-01', partial: true,
    trims: ['모던', '프리미엄', '인스퍼레이션'],
    eng: [['가솔린 2.0', [2398, 2771, 3152]], ['하이브리드 1.6', [3042, 3361, 3699]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['와이드 선루프', [0, 90, 90]], ['현대 스마트센스', [96, 40, 0]], ['9.9인치 클러스터', [35, 0, 0]], ['14.6인치 화면 + 9.9인치 클러스터', [0, 83, 0]],
      ['컨비니언스', [65, 0, 0], undefined, [0]], ['컨비니언스', [45, 0, 0], undefined, [1]], ['컴포트', [0, 76, 0]], ['플래티넘', [0, 93, 90]], ['익스테리어 디자인', [0, 140, 0]],
      ['17인치 휠', [32, 30, 0], undefined, [0]], ['18인치 휠', [0, 0, 50]], ['빌트인 캠 2 Plus', [0, 0, 65]], ['파킹 어시스트Ⅱ', [0, 0, 130]], ['뱅앤올룹슨 사운드', [0, 0, 110]]],
  },
  sonata: {
    name: '쏘나타', kind: '중형 세단', shape: 'sedan', url: 'https://www.hyundai.com/contents/repn-car/catalog/sonata-2027-price.pdf', date: null, partial: true,
    trims: ['프리미엄', 'S', '익스클루시브', '인스퍼레이션', '블랙 N Line'],
    eng: [['가솔린 2.0', [2876, 3028, 3321, 3615, 3675]], ['가솔린 1.6 터보', [2943, 3095, 3388, 3681, 3741]], ['LPG 2.0', [2961, 0, 3371, 3640, 0]], ['하이브리드 2.0', [3428, 3550, 3842, 4152, 4212]]],
    seat: [['5인승', 0]], awd: 0, colors: [['세레니티 화이트 펄', [10, 10, 10, 10, 10], '#f7f6f1']],
    opt: [['인포테인먼트 내비', [140, 0, 0, 0, 0]], ['빌트인 캠 2·증강현실 내비', [45, 45, 45, 45, 45], '인포테인먼트 내비'],
      ['현대 스마트센스', [45, 0, 0, 0, 0]], ['컴포트', [64, 0, 67, 0, 0]], ['파킹 어시스트', [98, 98, 0, 0, 0]],
      ['헤드업 디스플레이', [0, 70, 0, 0, 0], '파킹 어시스트'], ['플래티넘', [0, 0, 130, 0, 0]], ['파노라마 선루프', [0, 0, 0, 119, 0]], ['BOSE 프리미엄 사운드', [0, 0, 0, 64, 0]]],
  },
  grandeur: {
    name: '그랜저', kind: '준대형 세단', shape: 'sedan', url: 'https://www.hyundai.com/kr/ko/e/vehicles/the-new-grandeur/price', date: '2027-01-01', partial: true,
    trims: ['프리미엄', '익스클루시브', '캘리그래피', '블랙 잉크'],
    eng: [['가솔린 2.5', [4245, 4694, 5310, 5400]], ['가솔린 3.5', [4491, 4941, 5557, 5647]], ['LPG 3.5', [4393, 4842, 0, 0]], ['하이브리드 1.6 터보', [4933, 5382, 5999, 6089]]],
    seat: [['5인승', 0]], awd: 220, awdName: 'HTRAC', awdEng: [1], colors: [],
    opt: [['파노라마 선루프', [120, 120, 120, 120]], ['빌트인 캠 2 Plus', [65, 65, 65, 65]], ['프리미엄 초이스', [120, 0, 0, 0]], ['현대 스마트센스', [140, 140, 0, 0]],
      ['파킹 어시스트', [170, 0, 0, 0]], ['플래티넘', [0, 205, 0, 0]], ['20인치 휠', [0, 25, 45, 0], '플래티넘'], ['BOSE 프리미엄 사운드 패키지', [0, 120, 0, 0]], ['시트 컴포트 플러스', [0, 0, 150, 150]]],
  },
  tucson: {
    name: '투싼', kind: '준중형 SUV', shape: 'suvS', url: 'https://www.hyundai.com/kr/ko/e/vehicles/the-all-new-tucson/price', date: '2027-01-01', partial: true,
    trims: ['H-Pick', '익스클루시브', 'XRT', '인스퍼레이션'],
    eng: [['가솔린 1.6 터보', [3140, 3530, 3680, 3790]], ['하이브리드 1.6 터보', [3715, 4090, 4265, 4370]]],
    seat: [['5인승', 0]], awd: 240, awdName: 'HTRAC', colors: [],
    opt: [['파노라마 선루프', [120, 110, 110, 110]], ['현대 스마트센스', [50, 50, 50, 0]], ['익스테리어 디자인', [60, 85, 0, 105]], ['하이패스', [20, 0, 0, 0]],
      ['컴포트Ⅰ', [79, 0, 0, 0], undefined, [0]], ['컴포트Ⅱ', [0, 69, 69, 0]], ['커넥트 플러스', [0, 95, 95, 0]], ['스마트 익스테리어', [0, 135, 0, 0], '커넥트 플러스'],
      ['빌트인 캠 2 Plus', [0, 0, 65, 65], '커넥트 플러스'], ['컨비니언스', [0, 0, 0, 95]], ['뱅앤올룹슨 사운드', [0, 0, 110, 110]]],
  },
  palisade: {
    name: '팰리세이드', kind: '대형 SUV', shape: 'suv', url: 'https://www.hyundai.com/contents/repn-car/catalog/palisade-2027-price.pdf', date: '2027-01-01', partial: true,
    trims: ['익스클루시브', 'H-Pick', 'XRT', '캘리그래피', '블랙 잉크', '하이루프'],
    eng: [['가솔린 2.5 터보 9인승', [4478, 5040, 5211, 5606, 5767, 7244]], ['가솔린 2.5 터보 7인승', [4610, 5203, 5382, 5807, 5977, 7530]],
      ['하이브리드 2.5 터보 9인승', [5077, 5640, 0, 6206, 6367, 7844]], ['하이브리드 2.5 터보 7인승', [5240, 5832, 0, 6436, 6606, 0]]],
    seat: [['9인승·7인승은 엔진에서 선택', 0]], awd: 228, awdName: 'HTRAC', colors: [['크리미 화이트 펄', [9, 9, 9, 9, 9, 9], '#f7f6f1']],
    opt: [['듀얼 와이드 선루프', [85, 85, 85, 85, 85, 0]], ['빌트인 캠 2 Plus·증강현실 내비', [66, 66, 66, 66, 66, 66]],
      ['컴포트', [133, 0, 0, 0, 0, 0]], ['파킹 어시스트', [113, 0, 0, 0, 0, 0]], ['컴포트 플러스', [0, 185, 0, 0, 0, 0]],
      ['BOSE 프리미엄 사운드', [0, 66, 0, 0, 0, 0]], ['프리뷰 전자제어 서스펜션', [0, 0, 0, 123, 0, 0]]],
  },
  kona: {
    name: '코나', kind: '소형 SUV', shape: 'suvS', url: 'https://www.hyundai.com/contents/repn-car/catalog/kona-2027-price.pdf', date: null, partial: true,
    trims: ['모던', 'H-Pick', '프리미엄', '인스퍼레이션', '블랙 익스테리어', 'N Line'],
    eng: [['가솔린 2.0', [2393, 2625, 0, 0, 0, 0]], ['가솔린 1.6 터보', [2463, 2685, 2915, 3146, 3181, 3245]], ['하이브리드 1.6', [3038, 3220, 3467, 3663, 3698, 3762]]],
    seat: [['5인승', 0]], awd: 203, awdName: 'HTRAC', awdEng: [1], noawd: [0, 1], colors: [],
    opt: [['와이드 선루프', [0, 0, 59, 59, 59, 59]], ['빌트인 캠 2·증강현실 내비', [0, 45, 45, 45, 45, 45]],
      ['현대 스마트센스', [110, 55, 55, 0, 0, 0]], ['파킹 어시스트', [0, 99, 99, 99, 99, 99]], ['BOSE 프리미엄 사운드', [0, 0, 0, 59, 59, 59]],
      ['12.3인치 클러스터', [0, 40, 40, 0, 0, 0]], ['내비게이션 패키지', [55, 0, 0, 0, 0, 0], undefined, [0, 1]], ['내비게이션 패키지', [30, 0, 0, 0, 0, 0], undefined, [2]]],
  },
  venue: {
    name: '베뉴', kind: '소형 SUV', shape: 'suvS', url: 'https://www.hyundai.com/contents/repn-car/catalog/venue-2027-price.pdf', date: null, partial: true,
    trims: ['스마트', '프리미엄', '플럭스'], eng: [['가솔린 1.6', [1994, 2292, 2440]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['내비게이션 패키지', [50, 0, 0]], ['하이패스', [20, 0, 0]], ['선루프', [0, 40, 40]], ['스타일', [0, 55, 0]], ['테크', [0, 35, 0]]],
  },
  casper: {
    name: '캐스퍼', kind: '경차 SUV', shape: 'mini', url: 'https://casper.hyundai.com/wcontents/repn-car/catalog/AX08/AX_CASPER_price.pdf', date: '2026-07-15', partial: true,
    trims: ['스마트', '디 에센셜', '인스퍼레이션', '프리미엄 (전기)', '인스퍼레이션 (전기)', '크로스 (전기)', '라운지 (전기)'],
    eng: [['가솔린 1.0', [1546, 1792, 2035, 0, 0, 0, 0]], ['전기 42kWh', [0, 0, 0, 2995, 0, 0, 0]], ['전기 49kWh', [0, 0, 0, 0, 3379, 3590, 3637]]],
    seat: [['4인승', 0]], awd: 0, colors: [],
    opt: [['선루프', [40, 40, 40, 0, 40, 40, 40]], ['캐스퍼 액티브 (터보)', [95, 95, 90, 0, 0, 0, 0], undefined, [0]],
      ['인포테인먼트 내비 플러스', [90, 0, 0, 0, 0, 0, 0], undefined, [0]], ['현대 스마트센스', [0, 110, 0, 100, 0, 0, 0]],
      ['컨비니언스 플러스', [0, 0, 0, 0, 60, 60, 60], undefined, [2]], ['파킹 어시스트', [0, 0, 0, 0, 70, 70, 70], undefined, [2]]],
  },
  staria: {
    name: '스타리아', kind: '대형 승합', shape: 'van', url: 'https://www.hyundai.com/contents/repn-car/catalog/the-new-staria-hybrid_price.pdf', date: null, partial: true,
    trims: ['투어러 11인승 스마트', '투어러 11인승 모던', '투어러 9인승 스마트', '투어러 9인승 모던', '라운지 9인승 프레스티지', '라운지 9인승 인스퍼레이션', '라운지 11인승 프레스티지', '라운지 7인승 프레스티지', '라운지 7인승 인스퍼레이션'],
    eng: [['LPG 3.5', [3502, 3659, 0, 0, 0, 0, 0, 0, 4772]], ['하이브리드 1.6 터보', [3870, 3999, 3876, 3999, 4499, 4876, 0, 0, 5092]],
      ['전기 84kWh', [0, 6029, 0, 0, 0, 0, 6549, 6690, 7081]]],
    seat: [['좌석은 트림에서 선택', 0]], awd: 0, colors: [],
    opt: [['듀얼 와이드 선루프', [90, 90, 90, 90, 85, 85, 85, 89, 89]], ['빌트인 캠 2 Plus·증강현실 내비', [67, 67, 67, 67, 0, 67, 0, 0, 70]],
      ['테크 패키지', [0, 135, 0, 135, 190, 0, 190, 200, 0]], ['BOSE 프리미엄 사운드', [0, 0, 0, 0, 60, 0, 0, 64, 64]]],
  },
  ioniq5: {
    name: '아이오닉5', kind: '준중형 전기 SUV', shape: 'suvS', url: 'https://www.hyundai.com/contents/repn-car/catalog/ioniq-5-2027-price.pdf', date: null, partial: true, ev: true,
    trims: ['E-Value+', 'E-Lite', '모던', '프리미엄', 'N Line', '인스퍼레이션'],
    eng: [['스탠다드 63kWh', [4812, 0, 0, 0, 0, 0]], ['롱레인지 84kWh', [0, 5012, 5565, 6127, 6254, 6447]]],
    seat: [['5인승', 0]], awd: 247, awdName: 'HTRAC (듀얼 모터)', awdEng: [1], colors: [],
    opt: [['현대 스마트센스', [110, 0, 110, 0, 0, 0]], ['컴포트', [110, 0, 150, 0, 0, 0]], ['스타일', [0, 0, 120, 0, 0, 0], undefined, [1]],
      ['파킹 어시스트', [0, 0, 150, 150, 150, 0], undefined, [1]], ['빌트인 캠 2·증강현실 내비', [0, 0, 45, 45, 45, 45], undefined, [1]],
      ['비전루프', [0, 0, 0, 74, 74, 74], undefined, [1]], ['플래티넘 (BOSE 포함)', [0, 0, 0, 110, 110, 0], undefined, [1]]],
  },
  ioniq9: {
    name: '아이오닉9', kind: '대형 전기 SUV', shape: 'suv', url: 'https://www.hyundai.com/contents/repn-car/catalog/ioniq9-2027-price.pdf', date: null, partial: true, ev: true,
    trims: ['익스클루시브', '프레스티지', '캘리그래피'], eng: [['롱레인지 110.3kWh', [7110, 7705, 8217]]],
    seat: [['7인승', 0], ['6인승', 61]], awd: 280, awdName: 'HTRAC (듀얼 모터)', colors: [],
    opt: [['파노라마 선루프', [119, 119, 119]], ['빌트인 캠 2·증강현실 내비', [59, 59, 59]], ['파킹 어시스트', [135, 0, 0]],
      ['BOSE 프리미엄 사운드', [119, 0, 0]], ['플래티넘', [0, 110, 0]], ['컴포트 플러스', [0, 63, 0]]],
  },
  niro: {
    name: '니로', kind: '소형 하이브리드 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/niro/price', date: '2027-01-01', partial: true,
    trims: ['트렌디', '프레스티지', '시그니처'], eng: [['1.6 하이브리드', [3027, 3342, 3615]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['컨비니언스', [65, 0, 0]], ['스타일', [0, 97, 97]], ['프리미엄', [0, 124, 124]], ['12.3인치 클러스터 팩', [115, 40, 0]],
      ['드라이브 와이즈', [42, 99, 99]], ['스마트 커넥트', [0, 85, 85]], ['빌트인 캠 2 플러스', [45, 45, 45]], ['HUD', [0, 0, 59]], ['하만카돈 프리미엄 사운드', [0, 0, 59]]],
  },
  ev6: {
    name: 'EV6', kind: '준중형 전기 SUV', shape: 'suvS', url: 'https://www.kia.com/kr/vehicles/ev6/price', date: '2027-01-01', partial: true, ev: true,
    trims: ['라이트', '에어', '어스', 'GT-Line'],
    eng: [['스탠다드 63kWh', [4587, 5113, 5533, 0]], ['롱레인지 84kWh', [5008, 5533, 5954, 6017]]],
    seat: [['5인승', 0]], awd: 247, awdName: '듀얼 모터 4WD', awdEng: [1], colors: [],
    opt: [['드라이브 와이즈', [110, 65, 65, 65]], ['스마트 커넥트', [40, 65, 70, 70]], ['빌트인 캠 2', [0, 45, 45, 45]],
      ['메리디안 프리미엄 사운드', [0, 0, 99, 99]], ['와이드 선루프', [0, 0, 64, 64]]],
  },
  ev9: {
    name: 'EV9', kind: '대형 전기 SUV', shape: 'suv', url: 'https://www.kia.com/kr/vehicles/ev9/price', date: '2027-01-01', partial: true, ev: true,
    trims: ['라이트', '에어', '어스', 'GT-Line'],
    eng: [['스탠다드 76.1kWh 2WD', [6519, 6745, 7249, 0]], ['롱레인지 99.8kWh 2WD', [6987, 7214, 7717, 0]], ['롱레인지 99.8kWh 4WD', [7354, 7580, 8089, 8281]]],
    seat: [['7인승', 0], ['6인승', 49]], awd: 0, colors: [],
    opt: [['컨비니언스', [109, 109, 0, 0]], ['헤드업 디스플레이', [59, 59, 0, 0]], ['스타일', [0, 148, 148, 69]],
      ['메리디안 프리미엄 사운드', [0, 119, 0, 0]], ['빌트인 캠 2', [59, 59, 59, 59]], ['듀얼 선루프', [0, 119, 119, 119]]],
  },
  k9: {
    name: 'K9', kind: '대형 세단', shape: 'sedan', url: 'https://www.kia.com/kr/vehicles/k9/price', date: '2027-01-01', partial: true,
    trims: ['플래티넘', '베스트 셀렉션 I', '마스터즈', '베스트 셀렉션 II'],
    eng: [['3.8 가솔린', [6034, 6899, 7520, 8229]], ['3.3 터보 가솔린', [6688, 7475, 7994, 8703]]],
    seat: [['5인승', 0]], awd: 247, noawd: [1, 2, 3], colors: [],
    opt: [['모니터링팩', [178, 0, 0, 0]], ['컴포트팩', [119, 0, 0, 0]], ['헤드업 디스플레이', [119, 0, 0, 0]],
      ['프리미엄 팩', [0, 326, 326, 0]], ['Lexicon 프리미엄 사운드', [0, 138, 138, 0]], ['VIP 컬렉션', [0, 257, 257, 0]],
      ['뒷좌석 듀얼 모니터', [0, 247, 247, 247]], ['선루프', [79, 79, 79, 79]], ['빌트인 캠', [74, 74, 74, 74]]],
  },
  torres: {
    name: '토레스', kind: '준중형 SUV', shape: 'suvS', url: 'https://www.kg-mobility.com/attached/contents/display/file/2000001000100010011/20260828113456848_rGjOVI.pdf', date: null, partial: true,
    trims: ['T5', 'T7', 'E5 (전기)', 'E7 (전기)'],
    eng: [['가솔린 1.5 터보', [2996, 3337, 0, 0]], ['하이브리드 1.5 터보', [3302, 3754, 0, 0]], ['전기 EVX', [0, 0, 4602, 4800]]],
    seat: [['5인승', 0]], awd: 220, awdEng: [0], colors: [],
    opt: [['밸류업 패키지', [120, 0, 0, 0], undefined, [0, 1]], ['내비게이션 패키지', [120, 0, 0, 0], undefined, [0, 1]],
      ['파노라마 선루프', [0, 120, 120, 120]], ['3D 어라운드 뷰', [0, 110, 0, 110]], ['컨비니언스 패키지', [0, 110, 110, 0]],
      ['스타일 패키지', [0, 70, 0, 70]], ['알파인 오디오', [0, 62, 62, 62]]],
  },
  actyon: {
    name: '액티언', kind: '준중형 SUV', shape: 'suvS', url: 'https://www.kg-mobility.com/attached/contents/display/file/200000200010003/20260831232329244_8m62NZ.pdf', date: null, partial: true,
    trims: ['S8'], eng: [['가솔린 1.5 터보', [3617]], ['하이브리드 1.5 터보', [3895]]],
    seat: [['5인승', 0]], awd: 220, awdEng: [0], colors: [],
    opt: [['파노라마 선루프', [120]], ['3D 어라운드 뷰', [110]], ['딥 컨트롤 패키지', [65]], ['알파인 오디오', [62]]],
  },
  tivoli: {
    name: '티볼리', kind: '소형 SUV', shape: 'suvS', url: 'https://www.kg-mobility.com/attached/contents/display/file/200000200010006/20261031233439456_cSdPO4.pdf', date: null, partial: true,
    trims: ['V1', 'V3', 'V5', 'V7'],
    eng: [['가솔린 1.6', [2097, 2487, 0, 0]], ['가솔린 1.5 터보', [0, 0, 2407, 2747]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['밸류업 패키지', [122, 0, 122, 0]], ['내비게이션 패키지', [65, 0, 0, 0], undefined, [0]], ['세이프티 선루프', [0, 51, 0, 51]],
      ['딥 컨트롤 패키지', [0, 61, 0, 0], undefined, [0]], ['천연 가죽시트 패키지', [0, 67, 0, 67]], ['12.3인치 디지털 클러스터', [0, 47, 0, 47]]],
  },
  rexton: {
    name: '렉스턴', kind: '대형 SUV', shape: 'suv', url: 'https://www.kg-mobility.com/attached/contents/display/file/200000200010005/20260831232350328_AtDuRV.pdf', date: null, partial: true,
    trims: ['프리미엄', '노블레스'], eng: [['디젤 2.2', [4106, 4420]]],
    seat: [['5인승', 0], ['7인승', 39]], awd: 205, colors: [],
    opt: [['세이프티 선루프', [52, 52]], ['블랙 엣지', [0, 164]], ['스마트 드라이빙 패키지', [0, 60]], ['하이컨비니언스 패키지', [0, 60]],
      ['인피니티 프리미엄 사운드', [0, 100]], ['3D 어라운드 뷰', [0, 101]]],
  },
  grandkoleos: {
    name: '그랑콜레오스', kind: '중형 SUV', shape: 'suv', url: 'https://cdn.renault.co.kr/upload/asset/price/price_rkm_202610.pdf', date: '2026-10-01', partial: true,
    trims: ['techno', 'iconic', 'esprit Alpine', '에뚜알', 'iconic 4WD'],
    eng: [['하이브리드 1.5 터보', [4006, 4325, 4605, 4675, 0]], ['가솔린 2.0 터보', [3581, 3891, 4185, 0, 4160]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['동승석 디스플레이 패키지', [165, 165, 0, 0, 165]], ['파노라마 선루프', [115, 115, 115, 115, 115]],
      ['BOSE 프리미엄 사운드', [135, 135, 135, 135, 135]], ['증강현실 HUD 패키지', [125, 125, 125, 125, 125]]],
  },
  arkana: {
    name: '아르카나', kind: '소형 쿠페 SUV', shape: 'suvS', url: 'https://cdn.renault.co.kr/upload/asset/price/price_Arkana_202610.pdf', date: '2026-10-01', partial: true,
    trims: ['iconic'], eng: [['가솔린 1.6', [2677]], ['하이브리드 1.6', [3461]]],
    seat: [['5인승', 0]], awd: 0, colors: [],
    opt: [['가죽 시트 패키지', [75]], ['360도 어라운드 뷰', [66], undefined, [0]], ['360도 어라운드 뷰', [50], undefined, [1]], ['BOSE 서라운드 사운드', [70]]],
  },

  // 제네시스는 트림 대신 '기본 모델 + 필수 선택(엔진·구동·휠·내장) + 선택 품목' 구조라
  // 분류(기본/스포츠/Black 등)를 트림으로 두고, 휠·내장 디자인 같은 필수 선택은 partial로 남겼습니다.
  g70: {
    name: 'G70', kind: '준중형 세단', shape: 'sedan', url: 'https://www.genesis.com/kr/ko/support/download-center/genesis-models.html', date: null, partial: true,
    trims: ['기본 모델', '스포츠 패키지', '그래파이트 에디션'],
    eng: [['가솔린 2.5 터보', [4550, 4886, 0]], ['가솔린 3.3 터보', [5045, 0, 5875]]],
    seat: [['5인승', 0]], awd: 247, awdName: 'AWD', colors: [],
    opt: [['파퓰러 패키지', [410, 410, 0]], ['와이드 선루프', [79, 79, 79]]],
  },
  g80: {
    name: 'G80', kind: '준대형 세단', shape: 'sedan', url: 'https://www.genesis.com/kr/ko/support/download-center/genesis-models.html', date: '2026-12-17', partial: true,
    trims: ['기본 모델', '스포츠 패키지', 'Black'],
    eng: [['가솔린 2.5 터보', [6185, 6720, 8605]], ['2.5 터보 하이브리드', [6880, 0, 9625]], ['가솔린 3.5 터보 (AWD 기본)', [7125, 7820, 9035]]],
    seat: [['5인승', 0]], awd: 280, awdName: 'AWD', awdEng: [0, 1], noawd: [2],
    colors: [['매트 컬러 (무광)', [100, 100, 0], '#8a8b88']],
    opt: [['파퓰러 패키지', [365, 365, 0]], ['드라이빙 어시스턴스 패키지', [295, 295, 0]], ['빌트인 캠 패키지', [85, 85, 0]],
      ['파노라마 선루프', [140, 140, 0], undefined, [0, 2]], ['비전 루프', [130, 0, 0], undefined, [1]],
      ['컴포트 패키지', [450, 450, 0], undefined, [0, 2]], ['컴포트 패키지', [395, 0, 0], undefined, [1]],
      ['도어 컴포트 패키지', [170, 0, 0], undefined, [1]], ['뱅앤올룹슨 사운드 패키지', [190, 190, 0]]],
  },
  g90: {
    name: 'G90', kind: '대형 세단', shape: 'sedan', url: 'https://www.genesis.com/kr/ko/support/download-center/genesis-models.html', date: '2026-12-01', partial: true,
    trims: ['기본 모델', 'Black', '롱휠베이스', '롱휠베이스 Black'],
    eng: [['가솔린 3.5 터보', [9748, 12944, 0, 0]], ['가솔린 3.5 터보 48V 일렉트릭 슈퍼차저', [10348, 13564, 16769, 17498]]],
    seat: [['5인승', 0], ['4인승 (퍼스트 클래스 VIP 시트)', 340]], awd: 350, awdName: 'AWD', noawd: [1, 2, 3],
    colors: [['매트 컬러 (무광)', [80, 0, 80, 0], '#8a8b88']],
    opt: [['파퓰러 컬렉션', [560, 0, 0, 0]], ['프리미엄 컬렉션', [1710, 0, 0, 0]], ['프레스티지 컬렉션', [2300, 0, 0, 0]],
      ['뱅앤올룹슨 사운드 패키지', [390, 0, 0, 0]]],
  },
  gv60: {
    name: 'GV60', kind: '소형 전기 SUV', shape: 'suvS', url: 'https://www.genesis.com/kr/ko/support/download-center/genesis-models.html', date: '2026-12-01', partial: true, ev: true,
    trims: ['스탠다드', '퍼포먼스 (AWD 기본)', '마그마'],
    eng: [['전기 (세제혜택 전)', [6828, 7668, 9788]]],
    seat: [['5인승', 0]], awd: 380, awdName: 'AWD', noawd: [1, 2], colors: [],
    opt: [['파퓰러 패키지 I', [470, 470, 0]], ['파퓰러 패키지 II', [680, 680, 0]], ['헤드업 디스플레이', [130, 130, 0]],
      ['컨비니언스 패키지', [200, 200, 0]], ['드라이빙 어시스턴스 패키지 I', [195, 195, 0]], ['드라이빙 어시스턴스 패키지 II', [200, 200, 0]],
      ['2열 컴포트 패키지', [85, 85, 0]], ['빌트인 캠 패키지', [150, 150, 0]], ['뱅앤올룹슨 사운드 패키지', [180, 180, 0]], ['비전 루프', [100, 100, 0]]],
  },
  gv70: {
    name: 'GV70', kind: '중형 SUV', shape: 'suv', url: 'https://www.genesis.com/kr/ko/support/download-center/genesis-models.html', date: '2026-08-01', partial: true,
    trims: ['기본', '스포츠 패키지', '그래파이트'],
    eng: [['가솔린 2.5 터보', [5473, 5753, 6378]], ['가솔린 3.5 터보', [6023, 6358, 6618]]],
    seat: [['5인승', 0]], awd: 300, awdName: 'AWD',
    colors: [['매트 컬러 (무광)', [70, 0, 0], '#8a8b88']],
    opt: [['파퓰러 패키지 I', [295, 295, 295]], ['파퓰러 패키지 II', [660, 660, 660]], ['프레스티지 패키지', [1190, 1190, 1190]],
      ['파노라마 선루프', [140, 140, 140]], ['헤드업 디스플레이', [130, 130, 130]], ['컨비니언스 패키지', [250, 250, 250]],
      ['드라이빙 어시스턴스 패키지 I', [195, 195, 195]], ['드라이빙 어시스턴스 패키지 II', [200, 200, 200]],
      ['2열 컴포트 패키지', [110, 110, 110]], ['뱅앤올룹슨 사운드 패키지', [170, 170, 170]], ['빌트인 캠 패키지', [85, 85, 85]]],
  },
  gv80: {
    name: 'GV80', kind: '대형 SUV', shape: 'suv', url: 'https://www.genesis.com/kr/ko/support/download-center/genesis-models.html', date: '2026-12-01', partial: true,
    trims: ['기본 모델', 'Black'],
    eng: [['가솔린 2.5 터보', [6985, 9590]], ['2.5 터보 하이브리드', [7680, 10325]], ['가솔린 3.5 터보 (AWD 기본)', [7905, 10010]]],
    seat: [['5인승', 0], ['7인승', 100], ['6인승', 250]], awd: 370, awdName: 'AWD', awdEng: [0, 1], noawd: [1],
    colors: [['매트 컬러 (무광)', [100, 0], '#8a8b88']],
    opt: [['파퓰러 패키지', [410, 0]], ['헤드업 디스플레이', [130, 0]], ['드라이빙 어시스턴스 패키지', [295, 0]],
      ['빌트인 캠 패키지', [85, 85]], ['파노라마 선루프', [140, 140]], ['뱅앤올룹슨 사운드 패키지', [190, 0]],
      ['하이테크 패키지', [130, 0], undefined, [0, 2]], ['하이테크 패키지', [210, 0], undefined, [1]],
      ['앞좌석 컴포트 패키지', [160, 0]], ['뒷좌석 컴포트 패키지', [290, 0], undefined, [0, 2]], ['뒷좌석 컴포트 패키지', [250, 0], undefined, [1]]],
  },
  ...IMPORTS,
};

/** 전체 차종 목록. FULL에 있으면 옵션·가격까지 고르고, 없으면 차종만 고르고 상담을 신청합니다. */
const DOMESTIC = {
  '기아': ['쏘렌토', '카니발', '스포티지', '셀토스', '레이', '모닝', 'K5', 'K8', 'K9', '니로', '타스만', 'EV3', 'EV4', 'EV5', 'EV6', 'EV9'],
  '현대': ['그랜저', '쏘나타', '아반떼', '싼타페', '투싼', '팰리세이드', '코나', '베뉴', '캐스퍼', '스타리아', '아이오닉5', '아이오닉6', '아이오닉9'],
  '제네시스': ['G70', 'G80', 'G90', 'GV60', 'GV70', 'GV80'],
  '르노·KGM': ['그랑콜레오스', '아르카나', '토레스', '액티언', '티볼리', '렉스턴'],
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
  // 첫 값은 '정하지 않음'입니다. 고객이 고르지 않은 칸을 고른 것처럼 남기지 않으려고요.
  contractType: ['아직 모름', '장기렌트', '리스'],
  who: ['상담에서 정할게요', '개인', '개인사업자', '법인'],
  term: ['상담 후 결정', '60개월', '48개월', '36개월'],
  km: ['상담에서 정할게요', '2만 km', '1만 km', '3만 km', '3만 km 넘게'],
  timing: ['상담에서 정할게요', '1개월 안', '3개월 안', '아직 알아보는 중'],
  contactChannel: ['전화', '문자', '상관없어요'],
  contactTime: ['9~12시', '12~18시', '18~24시'], // 이 밖의 시간은 고객이 직접 적습니다(30자).
  monthlyBudget: ['상담에서 정할게요', '월 30만 원 이하', '월 40만 원 이하', '월 50만 원 이하', '월 70만 원 이하', '월 100만 원 이하', '월 100만 원 넘게'],
  prepayPlan: ['상담에서 정할게요', '선납금 없이', '선납금 10% 가능', '선납금 20% 가능', '선납금 30% 가능', '보증금으로 가능'],
};
/** 신청서에서 버튼으로 하나씩 묻는 칸. 나머지는 마지막 단계의 '상담 조건'에 접어 둡니다. */
export const FORM_MAIN = ['contactChannel', 'contactTime'];
// 동의 문구나 보여주는 방식을 바꾼 날짜. 바꾸면 올립니다(유니버스의 소개한 분 제공 판단은 '-referrer' 이후 버전을 모두 포함해야 합니다).
export const CONSENT_VERSION = '2026-12-31-referrer-marketing';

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
  ['residual', '만기 인수·반납 조건', '만기에 차를 인수하면 얼마를 내야 하고, 반납할 때 따로 내는 돈이 있나요?', '인수 가격과 반납 조건을 알아야 다른 견적과 비교할 수 있어요.'],
  ['service', '정비 포함 범위', '엔진오일, 타이어 같은 소모품 정비가 월 납입금에 들어 있나요?', '빠져 있으면 소모품 비용을 따로 내요.'],
  ['ins', '보험 조건', '보험 보장 범위와 운전할 수 있는 나이는 어떻게 되나요?', '가족이 함께 운전하면 나이 조건이 중요해요.'],
  ['deduct', '사고 때 자기부담금', '사고가 나면 제가 내는 돈은 건당 얼마인가요?', '사고 때마다 내는 돈이라 꼭 확인해야 해요.'],
  ['cancel', '중도 해지 위약금', '중간에 해지하면 위약금을 어떻게 계산하나요?', '사정이 생겨 일찍 반납하면 큰 비용이 될 수 있어요.'],
  ['over', '초과 주행 요금', '약정 거리를 넘으면 1km에 얼마를 내나요?', '많이 타는 분은 만기에 추가 비용이 생겨요.'],
  ['extra', '기타 추가 비용', '탁송료, 등록 대행비, 수수료처럼 월 납입금 말고 따로 내는 돈이 있나요?', '월 납입금에 없는 돈이 계약할 때나 만기에 따로 나올 수 있어요.'],
];
/** 다른 견적과 비교할 때 꼭 같은지 봐야 하는 항목(키). 견적서 분석 결과에 따로 모아 보여 줍니다. */
export const COMPARE_KEYS = ['months', 'km', 'prepay', 'residual', 'ins'];

/* ── 월 납입금 추정 ──
   실제 렌트료는 업체 심사·잔존가치·보험 조건으로 정해지므로, 화면의 금액은 비교용 추정치입니다.
   브라우저와 서버가 이 함수 하나만 써서 같은 숫자를 보여줍니다. 가정을 바꾸면 여기만 고치세요.
   월 추정 = (차량 가격 - 선납금 - 보증금 - 만기 잔존가치) / 기간
           + 평균 잔액에 대한 자금 비용(연 6.5%)
           + 보험·정비 등 월 비용(차량 가격의 월 0.30%) */
export const ESTIMATE = {
  annualRate: 0.065,
  serviceRate: 0.003,
  // 기간별 만기 잔존가치 비율(연 2만 km 기준). 주행거리가 짧으면 오르고 길면 내립니다.
  residual: { 36: 0.55, 48: 0.48, 60: 0.42 },
  kmAdjust: { 10000: 0.03, 20000: 0, 30000: -0.04 },
  defaults: { months: 60, prepayPct: 10, depositPct: 0, km: 20000 },
};

/** 표에 없는 주행거리는 양쪽 값 사이를 이어 구하고, 3만 km를 넘으면 2만~3만 km 기울기로 늘립니다. */
function kmAdjust(km) {
  const t = ESTIMATE.kmAdjust;
  if (Object.hasOwn(t, km)) return t[km];
  if (km < 10000) return t[10000];
  return km < 20000 ? t[10000] * (20000 - km) / 10000 : t[30000] * (km - 20000) / 10000;
}

/** price: 차량 가격(만원). 반환 금액은 모두 만원 단위(소수 포함)입니다. */
export function estimate(price, { months = 60, prepayPct = 10, depositPct = 0, km = 20000 } = {}) {
  if (!price || !ESTIMATE.residual[months]) return null;
  const prepay = price * prepayPct / 100;
  const deposit = price * depositPct / 100;
  const residualRate = ESTIMATE.residual[months] + kmAdjust(km);
  const residual = price * residualRate;
  const financed = price - prepay - deposit;
  const monthly = (financed - residual) / months
    + (financed + residual) / 2 * ESTIMATE.annualRate / 12
    + price * ESTIMATE.serviceRate;
  return {
    months, prepayPct, depositPct, km,
    prepay, deposit, residual,
    monthly,
    // 보증금은 만기에 돌려받는 돈이라 총 납입액에서 뺍니다.
    total: prepay + monthly * months,
  };
}

/** 예산(만원). '4,500만', '4천5백만', '1억 2천'. 월 예산 문장은 여기서 읽지 않습니다. */
export function parseBudget(text) {
  const t = String(text ?? '').replace(/[,\s]/g, '').replace(/월\d+(?:\.\d+)?만(?:원)?/g, '');
  const e = t.match(/(\d+(?:\.\d+)?)억(?:(\d)천(?:(\d)백)?|(\d{3,4}))?/);
  if (e) return Math.round(Number(e[1]) * 10000) + Number(e[2] || 0) * 1000 + Number(e[3] || 0) * 100 + Number(e[4] || 0);
  const a = t.match(/(\d{4,5})만/); if (a) return Number(a[1]);
  const b = t.match(/(\d)천(?:(\d)백)?만?/); return b ? Number(b[1]) * 1000 + Number(b[2] || 0) * 100 : null;
}

/** 월 납입금 예산(만원). '월 50만 원 이하', '월50만원', '한 달에 45만 원' */
export function parseMonthlyBudget(text) {
  const t = String(text ?? '').replace(/,/g, '');
  const m = t.match(/(?:월|한\s*달(?:에)?)\s*(\d+(?:\.\d+)?)\s*만\s*원?/);
  return m ? Number(m[1]) : null;
}

/** 채팅으로 한 말에서 상담 신청서에 채울 값을 찾습니다. 나중에 한 말이 우선이고, 말하지 않은 것은 넣지 않습니다. */
export function prefillFromTalk(needs) {
  const find = read => { for (const t of [...needs].reverse()) { const v = read(t); if (v) return v; } return null; };
  const match = list => t => list.find(([, re]) => re.test(t))?.[0];
  const budget = find(parseMonthlyBudget); const cap = budget && [30, 40, 50, 70, 100].find(n => budget <= n);
  const out = {
    who: find(match([['개인사업자', /개인\s*사업자|자영업/], ['법인', /법인/]])),
    timing: find(match([['1개월 안', /이번\s*달|다음\s*달|급해|급하|당장|(1개월|한\s*달)\s*(안|내)/], ['3개월 안', /([23]개월|두\s*달|세\s*달)\s*(안|내|뒤|후)/], ['아직 알아보는 중', /알아보는\s*중|천천히/]])),
    monthlyBudget: budget && (cap ? `월 ${cap}만 원 이하` : '월 100만 원 넘게'),
    contractType: find(t => (/리스/.test(t) && /렌트/.test(t) ? '아직 모름' : /리스/.test(t) ? '리스' : /장기\s*렌트/.test(t) ? '장기렌트' : null)),
    prepayPlan: find(t => { if (/선납금?\s*(없|0\s*%|안\s*내)|무선납/.test(t)) return '선납금 없이'; if (/보증금/.test(t) && /(가능|넣|낼)/.test(t)) return '보증금으로 가능'; const m = t.match(/선납금?\s*(10|20|30)\s*%/); return m ? `선납금 ${m[1]}% 가능` : null; }),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

/** 예산을 넘을 때, 조건을 바꾸면 월 얼마가 되는지 보여줄 대안들입니다. */
export function budgetFitOptions(price, cond, monthlyBudget) {
  const tries = [
    ['선납금을 30%로 올리면', { ...cond, prepayPct: 30 }],
    ['보증금을 20% 넣으면 (만기에 돌려받아요)', { ...cond, depositPct: 20 }],
    ['약정 거리를 연 1만 km로 줄이면', { ...cond, km: 10000 }],
    ...(cond.months < 60 ? [['기간을 60개월로 늘리면', { ...cond, months: 60 }]] : []),
  ];
  return tries
    .map(([label, c]) => ({ label, cond: c, est: estimate(price, c) }))
    .filter(x => x.est && x.est.monthly < estimate(price, cond).monthly - 0.05)
    .map(x => ({ ...x, fits: monthlyBudget ? x.est.monthly <= monthlyBudget : null }));
}
