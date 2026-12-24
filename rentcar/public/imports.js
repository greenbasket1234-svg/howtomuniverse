// 수입차 가격 데이터. catalog.js가 CARS에 합쳐서 씁니다. 가격 단위는 만원이고 선택 옵션은 뺀 값입니다.
// 가격을 고칠 때는 아래 브랜드별 주소에서 새 가격을 확인하고 date도 같이 바꿔 주세요.
//  - car(브랜드, 이름, 종류, 그림 모양, { 연료: [[세부 모델, 가격], ...] })
const BMW = ['BMW', { url: 'https://www.bmw.co.kr/content/dam/bmw/marketKR/bmw_co_kr/Pricelist/pricelist_dec2026.pdf.asset.1796788790193.pdf', date: '2026-12', src: 'BMW 코리아 공식 가격표' }];
const BENZ = ['벤츠', { url: 'https://insightbenz.co.kr/offers.html', date: '2026-11-17', src: '벤츠 판매사 직원이 공개한 가격표' }];
const PORSCHE = ['포르쉐', { url: 'https://www.porsche.com/korea/ko/models', date: '2026-12-24', src: '포르쉐코리아 홈페이지' }];
const TESLA = ['테슬라', { url: 'https://web.getcha.kr/articles/trend-tesla-model3-modely-2027-v2l', date: '2026-10-22', src: '자동차 매체 겟차가 정리한 가격' }];
const POLESTAR3 = ['폴스타', { url: 'https://www.polestar.com/kr/news/polestar-3-my27-launch', date: '2026-07-02', src: '폴스타코리아 공식 발표' }];
const POLESTAR4 = ['폴스타', { url: 'https://www.polestar.com/kr/news/my27-polestar-4', date: '2026-06-10', src: '폴스타코리아 공식 발표' }];

function car([brand, source], name, kind, shape, fuels, extra = {}) {
  const all = Object.values(fuels).flat();
  let at = 0;
  const eng = Object.entries(fuels).map(([fuel, list]) => {
    const prices = all.map((v, i) => (i >= at && i < at + list.length ? v[1] : 0));
    at += list.length;
    return [fuel, prices];
  });
  return { name, brand, kind, shape, ...source, trims: all.map(v => v[0]), eng, seat: [['기본 좌석', 0]], awd: 0, colors: [], opt: [], partial: true, ev: Object.keys(fuels).join() === '전기', ...extra };
}

export const IMPORTS = {
  // ── BMW ──
  bmw1: car(BMW, '1시리즈', '준중형 해치백', 'mini', { 가솔린: [['120', 4950], ['120 M 스포츠', 5390], ['M135 xDrive', 6320]] }),
  bmw2gc: car(BMW, '2시리즈 그란 쿠페', '준중형 세단', 'sedan', { 가솔린: [['220 M 스포츠 디자인', 5110], ['220 M 스포츠', 5480], ['228 xDrive M 스포츠', 5830], ['M235 xDrive 프로', 6550]] }),
  bmw2at: car(BMW, '2시리즈 액티브 투어러', '소형 가족용차', 'suvS', { 가솔린: [['220i 럭셔리', 5190], ['220i M 스포츠 디자인', 5360]] }),
  bmw2c: car(BMW, '2시리즈 쿠페', '소형 쿠페', 'sedan', { 가솔린: [['M240i xDrive 프로', 7690], ['M2', 9440]] }),
  bmw3: car(BMW, '3시리즈', '중형 세단', 'sedan', {
    가솔린: [['320i', 6080], ['320i M 스포츠', 6400], ['M340i 프로', 8630], ['M3 컴페티션 M xDrive', 13800]],
    디젤: [['320d', 6350], ['320d xDrive', 6630], ['320d M 스포츠', 6650], ['320d xDrive M 스포츠', 6930]],
  }),
  bmw3t: car(BMW, '3시리즈 투어링', '중형 왜건, 짐칸이 넓음', 'suvS', {
    가솔린: [['320i', 6320], ['320i M 스포츠', 6600], ['M340i xDrive 프로', 9340], ['M3 컴페티션 M xDrive', 13860]],
    디젤: [['320d', 6600], ['320d M 스포츠', 6980]],
  }),
  bmw4: car(BMW, '4시리즈', '중형 쿠페·그란 쿠페·컨버터블', 'sedan', { 가솔린: [['420i 그란 쿠페 M 스포츠 프로', 6990], ['420i 쿠페 M 스포츠 프로', 7500], ['420i 컨버터블 M 스포츠', 7790], ['420i 컨버터블 M 스포츠 프로', 8140], ['M440i xDrive 쿠페 프로', 9560], ['M4 컴페티션 M xDrive 쿠페', 14050], ['M4 컴페티션 M xDrive 컨버터블', 14570]] }),
  bmwi4: car(BMW, 'i4', '중형 전기 세단', 'sedan', { 전기: [['eDrive40 M 스포츠', 7910], ['eDrive40 M 스포츠 프로', 8540], ['M60 xDrive 프로', 9190]] }),
  bmw5: car(BMW, '5시리즈', '준대형 세단', 'sedan', {
    가솔린: [['520i', 7200], ['520i M 스포츠', 7610], ['530i xDrive', 8650], ['530i xDrive M 스포츠', 9120]],
    디젤: [['523d', 7910], ['523d xDrive', 8220], ['523d M 스포츠', 8330], ['523d xDrive M 스포츠', 8630]],
    '플러그인 하이브리드': [['530e', 9150], ['530e M 스포츠', 9480], ['530e xDrive M 스포츠', 9800], ['530e xDrive M 스포츠 프로', 10120], ['550e xDrive M 스포츠 프로', 11670], ['M5', 17120], ['M5 투어링', 17410]],
  }),
  bmwi5: car(BMW, 'i5', '준대형 전기 세단', 'sedan', { 전기: [['eDrive40', 8490], ['eDrive40 M 스포츠', 9700], ['xDrive40 M 스포츠', 10600], ['xDrive40 M 스포츠 프로', 10810], ['M60 xDrive 프로', 14090]] }),
  bmw7: car(BMW, '7시리즈', '대형 세단', 'sedan', { 가솔린: [['740 xDrive 퓨어 엑설런스', 16190], ['740 xDrive M 스포츠', 16490], ['740 xDrive M 스포츠 이그제큐티브', 17920]] }),
  bmwi7: car(BMW, 'i7', '대형 전기 세단', 'sedan', { 전기: [['50 xDrive 퓨어 엑설런스', 16990], ['50 xDrive M 스포츠', 17290], ['60 xDrive 퓨어 엑설런스', 21490], ['60 xDrive M 스포츠', 21790], ['M70 xDrive', 23500]] }),
  bmw8: car(BMW, '8시리즈 그란 쿠페', '대형 스포츠 세단', 'sedan', { 가솔린: [['M850i xDrive', 15110]] }),
  bmwz4: car(BMW, 'Z4', '2인승 컨버터블', 'sedan', { 가솔린: [['sDrive20i M 스포츠', 7810], ['M40i', 10090]] }),
  bmwx1: car(BMW, 'X1', '소형 SUV', 'suvS', {
    가솔린: [['xDrive20i xLine', 6440], ['xDrive20i M 스포츠', 6930], ['M35i xDrive 프로', 7610]],
    디젤: [['sDrive18d xLine', 6040], ['sDrive18d M 스포츠', 6520]],
  }),
  bmwix1: car(BMW, 'iX1', '소형 전기 SUV', 'suvS', { 전기: [['eDrive20 xLine', 6480], ['eDrive20 M 스포츠', 6690]] }),
  bmwx2: car(BMW, 'X2', '소형 쿠페형 SUV', 'suvS', { 가솔린: [['xDrive20i M 스포츠', 7070], ['M35i xDrive 프로', 7850]] }),
  bmwix2: car(BMW, 'iX2', '소형 전기 쿠페형 SUV', 'suvS', { 전기: [['eDrive20 M 스포츠 프로', 6770]] }),
  bmwx3: car(BMW, 'X3', '중형 SUV', 'suv', {
    가솔린: [['20 xDrive', 7040], ['20 xDrive M 스포츠', 7670], ['30 xDrive M 스포츠 프로', 8630], ['M50 xDrive 프로', 10150]],
    디젤: [['20d xDrive', 7420], ['20d xDrive M 스포츠', 8050]],
  }),
  bmwix3: car(BMW, 'iX3', '중형 전기 SUV', 'suv', { 전기: [['50 xDrive M 스포츠', 8760], ['50 xDrive M 스포츠 W', 8780], ['50 xDrive M 스포츠 프로', 9280]] }),
  bmwx4: car(BMW, 'X4', '중형 쿠페형 SUV', 'suvS', { 가솔린: [['xDrive20i M 스포츠 프로', 8040]], 디젤: [['xDrive20d M 스포츠', 8340]] }),
  bmwx5: car(BMW, 'X5', '준대형 SUV', 'suv', {
    가솔린: [['xDrive40i xLine 7인승', 12520], ['xDrive40i M 스포츠 5인승', 13190], ['xDrive40i M 스포츠 7인승', 13490], ['M60i xDrive 프로', 16040], ['X5 M 컴페티션', 19310]],
    디젤: [['xDrive30d xLine 7인승', 11920], ['xDrive30d M 스포츠 5인승', 12430], ['xDrive30d M 스포츠 7인승', 12680], ['xDrive40d M 스포츠 프로', 13440]],
    '플러그인 하이브리드': [['xDrive50e xLine', 13250], ['xDrive50e M 스포츠 프로', 13920]],
  }),
  bmwx6: car(BMW, 'X6', '준대형 쿠페형 SUV', 'suv', {
    가솔린: [['xDrive40i M 스포츠', 13530], ['xDrive40i M 스포츠 프로', 13790], ['M60i xDrive 프로', 16620], ['X6 M 컴페티션', 20140]],
    디젤: [['xDrive30d M 스포츠', 12930], ['xDrive40d M 스포츠 프로', 14140]],
  }),
  bmwx7: car(BMW, 'X7', '대형 SUV, 6·7인승', 'suv', {
    가솔린: [['xDrive40i 퓨어 엑설런스 7인승', 15470], ['xDrive40i 퓨어 엑설런스 6인승', 15670], ['xDrive40i M 스포츠 7인승', 15780], ['xDrive40i M 스포츠 6인승', 15980], ['M60i xDrive M 스포츠 프로', 18800]],
    디젤: [['xDrive40d 퓨어 엑설런스 7인승', 15570], ['xDrive40d 퓨어 엑설런스 6인승', 15770], ['xDrive40d M 스포츠 7인승', 15880], ['xDrive40d M 스포츠 6인승', 16080]],
  }),
  bmwix: car(BMW, 'iX', '준대형 전기 SUV', 'suv', { 전기: [['xDrive45 M 스포츠', 12680], ['xDrive60 M 스포츠 프로', 15670], ['M70 xDrive', 18090]] }),
  bmwxm: car(BMW, 'XM', '대형 고성능 SUV', 'suv', { '플러그인 하이브리드': [['레이블', 23140]] }),

  // ── 벤츠 ──
  mba: car(BENZ, 'A클래스', '준중형 해치백·세단', 'mini', { 가솔린: [['A 220 해치백', 4870], ['A 220 세단', 5050], ['AMG A 35 4MATIC', 6860], ['AMG A 45 S 4MATIC+', 8230]] }),
  mbcla: car(BENZ, 'CLA', '준중형 쿠페형 세단', 'sedan', { 가솔린: [['CLA 250 4MATIC AMG 라인', 6450], ['AMG CLA 45 S 4MATIC+', 9180]] }),
  mbclae: car([BENZ[0], { ...BENZ[1], url: 'https://insightbenz.co.kr/cars/cla-electric.html' }], 'CLA 일렉트릭', '준중형 전기 세단', 'sedan', { 전기: [['CLA 200 에센셜', 5290], ['CLA 200 어드밴스드', 5580], ['CLA 200 AMG 라인', 5890], ['CLA 250+', 6370], ['CLA 250+ AMG 라인', 6770]] }),
  mbc: car(BENZ, 'C클래스', '중형 세단', 'sedan', { 가솔린: [['C 200 아방가르드', 6510], ['C 200 AMG 라인', 6830]] }),
  mbe: car(BENZ, 'E클래스', '준대형 세단', 'sedan', {
    가솔린: [['E 200 익스클루시브', 7750], ['E 200 AMG 라인', 8100], ['E 300 4MATIC 익스클루시브', 9480], ['E 300 4MATIC AMG 라인', 10010], ['E 450 4MATIC AMG 라인', 11720], ['E 450 4MATIC 익스클루시브', 12950]],
    디젤: [['E 220 d 4MATIC 익스클루시브', 8720]],
    '플러그인 하이브리드': [['E 350 e 4MATIC 익스클루시브', 10000], ['AMG E 53 하이브리드 4MATIC+', 14300]],
  }),
  mbs: car(BENZ, 'S클래스', '대형 세단', 'sedan', {
    가솔린: [['S 450 4MATIC', 16240], ['S 450 4MATIC 롱 익스클루시브', 17540], ['S 450 4MATIC 롱 AMG 라인', 19540], ['S 500 4MATIC 롱', 22000], ['S 580 4MATIC 롱', 27000], ['마이바흐 S 580 4MATIC', 31700], ['마이바흐 S 680 4MATIC', 40700]],
    디젤: [['S 350 d 4MATIC', 15400]],
    '플러그인 하이브리드': [['AMG S 63 E 퍼포먼스', 29900]],
  }),
  mbcle: car(BENZ, 'CLE', '중형 쿠페·컨버터블', 'sedan', { 가솔린: [['CLE 200 쿠페', 7760], ['CLE 200 카브리올레', 8410], ['CLE 450 4MATIC 쿠페', 10080], ['CLE 450 4MATIC 카브리올레', 10520], ['AMG CLE 53 4MATIC+ 쿠페', 11060], ['AMG CLE 53 4MATIC+ 카브리올레', 11660]] }),
  mbgt: car(BENZ, 'AMG GT', '고성능 스포츠카', 'sedan', { 가솔린: [['AMG GT 43 쿠페', 14950], ['AMG GT 43 4MATIC+ 4도어', 16400], ['AMG GT 55 4MATIC+ 쿠페', 21260]], '플러그인 하이브리드': [['AMG GT 63 S E 퍼포먼스', 28000]] }),
  mbsl: car(BENZ, 'SL', '고성능 컨버터블', 'sedan', { 가솔린: [['AMG SL 43', 16180], ['마이바흐 SL 680', 34400]] }),
  mbgla: car(BENZ, 'GLA', '소형 SUV', 'suvS', { 가솔린: [['GLA 250 4MATIC AMG 라인', 7080]] }),
  mbglb: car(BENZ, 'GLB', '소형 SUV', 'suvS', { 가솔린: [['GLB 250 4MATIC', 7200], ['AMG GLB 35 4MATIC', 7950]], 디젤: [['GLB 200 d', 6430]] }),
  mbglbe: car([BENZ[0], { url: 'https://www.segye.com/newsView/20261119512965', date: '2026-11-19', src: '벤츠코리아 출시 가격(세계일보 보도)' }], 'GLB 일렉트릭', '소형 전기 SUV', 'suvS', { 전기: [['GLB 250+', 6990]] }),
  mbglc: car(BENZ, 'GLC', '중형 SUV', 'suv', { 가솔린: [['GLC 300 4MATIC 아방가르드', 8250], ['GLC 300 4MATIC AMG 라인', 9550], ['AMG GLC 43 4MATIC', 10360]], 디젤: [['GLC 220 d 4MATIC', 8220]] }),
  mbglcc: car(BENZ, 'GLC 쿠페', '중형 쿠페형 SUV', 'suvS', { 가솔린: [['GLC 300 4MATIC 아방가르드', 8660], ['GLC 300 4MATIC AMG 라인', 9690], ['AMG GLC 43 4MATIC', 10830]] }),
  mbglce: car(BENZ, 'GLC 일렉트릭', '중형 전기 SUV', 'suv', { 전기: [['GLC 4MATIC AMG 라인', 9000], ['GLC 4MATIC AMG 라인 플러스', 9480]] }),
  mbgle: car([BENZ[0], { url: 'https://economist.co.kr/article/view/ecn202611160007', date: '2026-11-16', src: '벤츠코리아 출시 가격(이코노미스트 보도)' }], 'GLE', '준대형 SUV', 'suv', { 가솔린: [['GLE 450 4MATIC AMG 라인', 13670], ['GLE 450 4MATIC 쿠페', 14080]] }),
  mbgls: car(BENZ, 'GLS', '대형 SUV', 'suv', { 가솔린: [['GLS 450 4MATIC AMG 라인', 15400], ['GLS 580 4MATIC AMG 라인', 19340], ['AMG GLS 63 4MATIC+', 21000], ['마이바흐 GLS 600', 29500]], 디젤: [['GLS 450 d 4MATIC AMG 라인', 15400]] }),
  mbg: car(BENZ, 'G클래스', '대형 오프로드 SUV', 'box', { 가솔린: [['AMG G 63', 27500], ['AMG G 63 마누팍투어', 30100]], 디젤: [['G 450 d', 19970], ['G 450 d 마누팍투어', 22820]], 전기: [['G 580 EQ 테크놀로지', 21610]] }),
  mbeqa: car(BENZ, 'EQA', '소형 전기 SUV', 'suvS', { 전기: [['EQA 250 프로그레시브', 7080], ['EQA 250 AMG 라인', 7670]] }),
  mbeqb: car(BENZ, 'EQB', '소형 전기 SUV', 'suvS', { 전기: [['EQB 300 4MATIC 프로그레시브', 7880], ['EQB 300 4MATIC AMG 라인', 8430]] }),
  mbeqe: car(BENZ, 'EQE', '준대형 전기 세단·SUV', 'sedan', { 전기: [['EQE 350+ SUV', 10600], ['EQE 350+ 세단', 11000], ['EQE 500 4MATIC SUV', 14100]] }),
  mbeqs: car(BENZ, 'EQS SUV', '대형 전기 SUV', 'suv', { 전기: [['EQS 450 4MATIC', 16600], ['EQS 580 4MATIC', 19200], ['마이바흐 EQS 680', 23500]] }),

  // ── 포르쉐 ──
  p911: car(PORSCHE, '911', '스포츠카', 'sedan', { 가솔린: [['카레라 GTS', 24730], ['카레라 4 GTS', 25690], ['카레라 GTS 카브리올레', 26360], ['카레라 4 GTS 카브리올레', 27320], ['타르가 4 GTS', 27340], ['GT3', 28300], ['GT3 투어링 패키지', 28300], ['스피릿 70', 32600], ['터보 S', 35000], ['터보 S 카브리올레', 36800]] }),
  ptaycan: car(PORSCHE, '타이칸', '고성능 전기 세단', 'sedan', { 전기: [['타이칸', 13460], ['타이칸 4', 14050], ['타이칸 4 블랙 에디션', 15630], ['타이칸 4S', 15800], ['타이칸 4S 블랙 에디션', 16770], ['타이칸 GTS', 18220], ['타이칸 터보', 21840], ['타이칸 터보 S', 25710], ['타이칸 터보 GT', 29780], ['4 크로스 투리스모', 14640], ['4S 크로스 투리스모', 16400], ['터보 크로스 투리스모', 22080]] }),
  ppanamera: car(PORSCHE, '파나메라', '대형 스포츠 세단', 'sedan', { 가솔린: [['파나메라 4', 18470], ['파나메라 GTS', 25420]], '플러그인 하이브리드': [['4 E-하이브리드', 19540], ['터보 E-하이브리드', 31780], ['터보 S E-하이브리드', 35060]] }),
  pmacan: car(PORSCHE, '마칸', '중형 전기 SUV', 'suvS', { 전기: [['마칸 4', 11240], ['마칸 4S', 12190], ['마칸 GTS', 13800], ['마칸 터보', 14640]] }),
  pcayenne: car(PORSCHE, '카이엔', '준대형 SUV', 'suv', { 가솔린: [['카이엔', 14990], ['블랙 에디션', 16290], ['GTS', 20760]], '플러그인 하이브리드': [['E-하이브리드', 15460], ['S E-하이브리드', 16360], ['터보 E-하이브리드', 23040]] }),
  pcayennec: car(PORSCHE, '카이엔 쿠페', '준대형 쿠페형 SUV', 'suv', { 가솔린: [['카이엔 쿠페', 15430], ['블랙 에디션', 16540], ['GTS', 21280], ['터보 GT', 27950]], '플러그인 하이브리드': [['E-하이브리드', 15780], ['S E-하이브리드', 16950], ['터보 E-하이브리드', 23630]] }),
  pcayennee: car(PORSCHE, '카이엔 일렉트릭', '준대형 전기 SUV', 'suv', { 전기: [['카이엔', 14370], ['카이엔 S', 16520], ['카이엔 터보', 19100], ['쿠페', 14830], ['S 쿠페', 16860], ['터보 쿠페', 19240]] }),

  // ── 테슬라 ──
  tesla3: car(TESLA, '모델3', '중형 전기 세단', 'sedan', { 전기: [['RWD', 4699], ['프리미엄 롱레인지 RWD', 5999], ['퍼포먼스 AWD', 6999]] }),
  teslay: car(TESLA, '모델Y', '중형 전기 SUV', 'suvS', { 전기: [['프리미엄 RWD', 4999], ['프리미엄 롱레인지 AWD', 6699]] }),
  teslayl: car(TESLA, '모델Y L', '전기 SUV, 6인승', 'suv', { 전기: [['프리미엄 AWD', 7299]] }, { seat: [['6인승', 0]] }),

  // ── 폴스타 ──
  polestar3: car(POLESTAR3, '폴스타3', '준대형 전기 SUV', 'suv', { 전기: [['리어 모터', 7790], ['듀얼 모터', 8590], ['퍼포먼스', 9990]] }, { opt: [['플러스 팩', [700, 700, 700]]] }),
  polestar4: car(POLESTAR4, '폴스타4', '중형 전기 쿠페형 SUV', 'suvS', { 전기: [['리어 모터', 6690], ['듀얼 모터', 6990]] }, { opt: [['플러스 팩', [600, 600]], ['나파 업그레이드', [400, 400], '플러스 팩'], ['21인치 스포츠 휠', [200, 200]], ['전자변색 글라스 루프', [100, 100]]] }),
};

/** 차종만 고르고 상담하는 수입 브랜드·차종. 가격이 확인되면 위 IMPORTS로 옮깁니다. */
export const IMPORT_NAMES = {
  '폴스타': ['폴스타2'],
  '테슬라': ['사이버트럭'],
  '벤츠': ['V클래스'],
  '아우디': ['A5', 'A6', 'A6 e-트론', 'A8', 'Q3', 'Q5', 'Q7', 'Q8', 'e-트론 GT', 'RS Q8'],
  '볼보': ['EX30', 'EX90', 'ES90', 'XC40', 'XC60', 'XC90', 'S90'],
  '렉서스': ['ES', 'NX', 'RX', 'LX', 'LM'],
  '토요타': ['캠리', '프리우스', '라브4', '알파드', '시에나'],
  '미니': ['쿠퍼', '쿠퍼 컨버터블', '에이스맨', '컨트리맨'],
  '폭스바겐': ['골프', 'ID.4', 'ID.5', '투아렉', '아틀라스'],
  'BYD': ['돌핀', '아토3', '씰', '씨라이언7'],
  '랜드로버': ['레인지로버', '레인지로버 스포츠', '레인지로버 벨라', '이보크', '디스커버리', '디펜더'],
  '지프': ['랭글러', '그랜드 체로키', '글래디에이터'],
  '포드': ['익스플로러', '익스페디션', '머스탱'],
  '링컨': ['노틸러스', '에비에이터', '네비게이터'],
  '캐딜락': ['에스컬레이드', '리릭'],
  'GMC': ['시에라', '아카디아', '캐니언', '허머 EV'],
  '푸조': ['308', '408', '3008', '5008'],
  '벤틀리': ['컨티넨탈 GT', '플라잉스퍼', '벤테이가'],
  '롤스로이스': ['고스트', '컬리넌', '팬텀', '스펙터'],
  '람보르기니': ['우루스', '레부엘토', '테메라리오'],
  '페라리': ['296 GTB', '아말피', '푸로산게'],
};
