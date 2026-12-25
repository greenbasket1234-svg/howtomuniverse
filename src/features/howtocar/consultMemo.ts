import { CARS, CHECK_ITEMS, FULL, awdName, budgetFitOptions, estimate, modelLabel, parseMonthlyBudget, quote, trimsOf, won } from '../../../rentcar/public/catalog.js';
import { FUEL, FUEL_NAME, GROUPS, breakEven, compareFuel, fuelCost, typeOf } from '../../../rentcar/public/fuel-data.js';
import { iga, kmText, manwon } from '../../../rentcar/public/result.js';
import { checkText, phoneText, picksText, referrerText, undecided, type LeadBase } from './shared';

/**
 * 첫 통화 전에 보는 상담 준비 메모. 신청 내용과 하우투카 계산기(가격표, 월 추정, 연비)만으로 만듭니다.
 * 외부 AI로 고객 정보를 보내지 않고, 금액은 하우투카 화면과 같은 계산식을 씁니다.
 */
export type MemoRow = { label: string; text: string };
export type Memo = { headline: string; sections: Array<{ title: string; rows: MemoRow[] }>; questions: string[]; basis: string };
type Selection = { car: string; eng: number; trim: number; seat: number; awd: number; col: number; opt: string[] };
type Cond = { months: number; prepayPct: number; depositPct: number; km: number };
type FuelRow = { selection: Selection; q: { car: string; engine: string; sum: number }; fuel: { type: string; monthly: number }; rent: number; total: number };

const UNDECIDED = /정할게요|후 결정|상관없/;
const KM: Record<string, number> = { '1만 km': 10000, '2만 km': 20000, '3만 km': 30000, '3만 km 넘게': 30000 };
const fuelLabel = (r: FuelRow) => `${r.q.car} ${FUEL_NAME[r.fuel.type]}`;
const fuelWord = (type: string) => (type === 'ev' ? '충전비' : '연료비');

/** 신청서에 적은 조건. 정하지 않은 값은 하우투카 기본값(60개월, 선납금 없음)으로 봅니다. */
export function condOf(lead: LeadBase): Cond {
  const plan = lead.prepayPlan || '';
  return {
    months: Number(lead.term.match(/36|48|60/)?.[0] ?? 60), km: KM[lead.km] ?? 20000,
    prepayPct: Number(plan.match(/선납금 (\d+)%/)?.[1] ?? 0), depositPct: plan.includes('보증금') ? 20 : 0,
  };
}

const cheapest = (car: string): Selection => {
  const list = CARS[car].eng.flatMap((e: [string, number[]], eng: number) => e[1].map((price, trim) => ({ price, eng, trim }))).filter((x: { price: number }) => x.price);
  const low = list.reduce((a: { price: number }, b: { price: number }) => (b.price < a.price ? b : a));
  return { car, eng: low.eng, trim: low.trim, seat: 0, awd: 0, col: 0, opt: [] };
};

/** 저장된 차 이름으로 가격표의 차를 찾습니다. exact: 엔진과 트림까지 고른 신청 */
export function findCar(lead: LeadBase): { selection: Selection; exact: boolean } | null {
  if (lead.engine) {
    for (const car of Object.keys(CARS)) {
      const eng = CARS[car].eng.findIndex((e: [string]) => e[0] === lead.engine); const trim = trimsOf(CARS[car]).indexOf(lead.trim);
      if (eng < 0 || trim < 0) continue;
      const base = { car, eng, trim, seat: 0, awd: 0, col: 0, opt: [] };
      if (quote(base)?.car === lead.car) return { selection: { ...base, awd: CARS[car].awd && lead.options.includes(awdName(CARS[car])) ? 1 : 0 }, exact: true };
    }
    return null;
  }
  const names: string[] = Object.keys(FULL);
  // 차종을 고르지 않았어도 점검한 견적서에 차 이름이 있으면 그 차로 봅니다.
  const name = names.find(n => modelLabel(n) === lead.car) ?? names.sort((a, b) => b.length - a.length).find(n => !CARS[FULL[n]].brand && lead.check?.car?.includes(n));
  return name ? { selection: cheapest(FULL[name]), exact: false } : null;
}

export function buildMemo(lead: LeadBase): Memo {
  const cond = condOf(lead);
  const budgetText = lead.monthlyBudget && !UNDECIDED.test(lead.monthlyBudget) ? lead.monthlyBudget : '';
  const cap: number | null = budgetText && !budgetText.includes('넘게') ? parseMonthlyBudget(budgetText) : null;
  const found = findCar(lead);
  const type = found ? typeOf(CARS[found.selection.car], CARS[found.selection.car].eng[found.selection.eng][0]) : null;
  const price: number | null = found ? (found.exact && lead.priceManwon) || quote(found.selection).sum : null;
  const est = price ? estimate(price, cond) : null;
  const condText = `${cond.months}개월, ${cond.depositPct ? `보증금 ${cond.depositPct}%` : cond.prepayPct ? `선납금 ${cond.prepayPct}%` : '선납금 없이'}, 연 ${kmText(cond.km)}`;
  const group = found && Object.keys(GROUPS).find(g => found.selection.car in GROUPS[g][1]);
  const peers: FuelRow[] = group ? compareFuel(group, cond) : [];
  const row = (label: string, text: string | false | null | undefined): MemoRow[] => (text ? [{ label, text }] : []);

  /* 고객 상황 */
  const contact = [lead.contactChannel, lead.contactTime].filter(v => v && !UNDECIDED.test(v)).join(', ');
  const from = lead.referrer;
  const situation = [
    ...row('소개한 분', from && referrerText(from)),
    ...row('첫인사', from && (from.agreed
      ? `"안녕하세요, 하우투카에서 상담을 맡은 카매니저예요. ${from.name}님 소개로 연락드렸어요. 소개받고 오신 만큼 더 꼼꼼히 봐 드릴게요."\n고객에게는 이름만 말하고, 직접 아는 사이가 아니면 친구나 지인이라고 하지 말아 주세요.`
      : '소개한 분이 이름 안내에 동의하기 전이에요. 고객에게 이름을 말하지 말아 주세요.')),
    ...row('신청자', [!UNDECIDED.test(lead.customerType) && lead.customerType, !UNDECIDED.test(lead.timing) && `필요한 시기 ${lead.timing}`, lead.contractType && lead.contractType !== '아직 모름' && `${lead.contractType} 희망`].filter(Boolean).join(', ') || '명의·시기 미정'),
    ...row('연락 방법', contact || (lead.contactChannel ? '상관없음' : '')),
    ...row('원하는 조건', [!UNDECIDED.test(lead.term) && lead.term, !UNDECIDED.test(lead.km) && `연 ${lead.km}`].filter(Boolean).join(', ') || '기간·거리 미정'),
    ...row('예산', [budgetText || '월 예산 미정', lead.prepayPlan && !UNDECIDED.test(lead.prepayPlan) ? lead.prepayPlan : '초기 비용 미정'].join(', ')),
    ...row('고객이 한 말', lead.need),
    ...row('받은 견적', lead.check && (checkText(lead.check) || '금액을 찾지 못함')),
  ];

  /* 맞는 차 */
  const carRows: MemoRow[] = []; let headline = '';
  if (found && est && price) {
    const q = quote(found.selection);
    carRows.push(...row(undecided(lead) ? '첫 번째 추천 차' : found.exact ? '고른 차' : '관심 차', `${q.car} ${q.engine} ${q.trim}, 차량 가격 ${won(price)}${found.exact ? '' : ' (가장 낮은 트림 기준)'}`));
    carRows.push(...row('추천받은 차', lead.aiPicks && picksText(lead.aiPicks)));
    const seen = lead.estimateSeen;
    carRows.push(...row('고객이 본 금액', seen && `월 ${manwon(seen.monthlyManwon)} (${seen.months}개월, 선납금 ${seen.prepayPct}%${seen.depositPct ? `, 보증금 ${seen.depositPct}%` : ''}, 연 ${kmText(seen.km)})`));
    carRows.push(...row('신청 조건 추정', `월 ${manwon(est.monthly)} (${condText})`));
    headline = `${iga(q.car)} 신청 조건에서 월 ${manwon(est.monthly)} 정도예요.`;
    if (cap) {
      const over = est.monthly - cap;
      if (over <= 0) headline = `${iga(q.car)} 예산 월 ${cap}만 원 안에 들어와요. 추정 월 ${manwon(est.monthly)}이에요.`;
      else {
        const fit = (budgetFitOptions(price, cond, cap) as Array<{ label: string; est: { monthly: number }; fits: boolean }>).filter(o => o.fits);
        headline = `${iga(q.car)} 예산 월 ${cap}만 원보다 ${manwon(over)} 높아요. ${fit.length ? '조건을 바꾸면 맞출 수 있어요.' : '조건만 바꿔서는 맞추기 어려워요.'}`;
        carRows.push(...row('예산 맞추기', fit.length ? fit.map(o => `${o.label} 월 ${manwon(o.est.monthly)}`).join('\n') : '선납금, 보증금, 거리 가운데 하나만 바꿔서는 예산에 들지 않아요. 트림을 낮추거나 아래 차를 같이 권해 보세요.'));
      }
    }
    const others = peers.filter(r => r.selection.car !== found.selection.car && (!cap || estimate(r.q.sum, cond).monthly <= cap)).slice(0, 2);
    carRows.push(...row('비슷한 크기 대안', others.map(r => `${fuelLabel(r)} 월 ${manwon(estimate(r.q.sum, cond).monthly)} + ${fuelWord(r.fuel.type)} ${manwon(r.fuel.monthly)}`).join('\n')));
  } else {
    const named = lead.car !== '차종 상담';
    headline = named ? `${lead.car}는 가격표에 없는 차라 견적을 따로 받아야 해요.` : '아직 차종을 정하지 않았어요. 인원과 용도부터 물어보세요.';
    carRows.push(...row('관심 차', named ? `${lead.car} (하우투카 가격표에 없음)` : '차종 미정'));
    if (!named) for (const g of Object.keys(GROUPS)) {
      const best = (compareFuel(g, cond) as FuelRow[]).find(r => !cap || estimate(r.q.sum, cond).monthly <= cap);
      if (best) carRows.push(...row(GROUPS[g][0], `${fuelLabel(best)} 월 ${manwon(estimate(best.q.sum, cond).monthly)} + ${fuelWord(best.fuel.type)} ${manwon(best.fuel.monthly)}`));
    }
  }

  /* 연료비 */
  const fuelRows: MemoRow[] = [];
  if (found && type) {
    const fuel = fuelCost(found.selection, cond.km);
    if (fuel) {
      const fast = type === 'ev' ? fuelCost(found.selection, cond.km, 'fast') : null;
      fuelRows.push(...row(`이 차 ${fuelWord(type)}`, `월 ${manwon(fuel.monthly)}, 1년 ${manwon(fuel.monthly * 12)} (연 ${kmText(cond.km)}, 공인 연비 ${fuel.eff}${fuel.unit}${fast ? `, 완속 기준. 급속은 월 ${manwon(fast.monthly)}` : ''})`));
    } else fuelRows.push(...row('이 차 연료비', '공인 연비를 확인하지 못해 계산하지 않았어요.'));
    const same = peers.filter(r => r.selection.car === found.selection.car);
    if (same.length > 1) fuelRows.push(...row('같은 차 연료별', `${same.map(r => `${FUEL_NAME[r.fuel.type]} 월 ${manwon(r.total)}`).join(' / ')} (렌트료 + 연료비, 선납금 없는 낮은 트림)`));
    const turn = group && (breakEven(group, cond.months) as Array<{ car: string; from: number | null }>).find(b => b.car === quote(found.selection).car);
    if (turn) fuelRows.push(...row('하이브리드 손익', turn.from === null ? '연 6만 km까지는 가솔린이 유리해요.' : turn.from <= 5000 ? '연 5천 km만 타도 하이브리드가 유리해요.' : `연 ${kmText(turn.from)}부터 하이브리드가 유리해요.`));
  }

  /* 첫 통화 질문: 신청서에서 비어 있거나 견적이 크게 달라지는 것부터 */
  const ask = Object.fromEntries((CHECK_ITEMS as Array<[string, string, string]>).map(([key, name]) => [key, name]));
  const missing = (lead.check?.missing || []).map(key => ask[key]).filter(Boolean);
  const questions = [
    undecided(lead) && `추천받으신 ${lead.aiPicks!.map(p => p.car).filter((c, i, all) => all.indexOf(c) === i).join(', ')} 가운데 어느 차가 가장 마음에 드세요?`,
    !found && lead.car === '차종 상담' && '몇 분이 타시고, 주로 출퇴근, 가족, 업무 가운데 어디에 쓰세요?',
    missing.length > 0 && `받으신 견적서에 ${missing.slice(0, 3).join(', ')} 내용이 없는데, 따로 들으신 게 있으세요?`,
    lead.timing === '1개월 안' && '한 달 안에 필요하시면, 바로 나오는 차가 있을 때 색상이나 옵션을 바꾸셔도 괜찮으세요?',
    lead.timing === '아직 알아보는 중' && '지금 타시는 차가 있으세요? 언제쯤 바꾸실 생각이세요?',
    !budgetText && '한 달에 얼마까지 생각하고 계세요?',
    (!lead.prepayPlan || UNDECIDED.test(lead.prepayPlan)) && '처음에 선납금이나 보증금을 넣으실 수 있으세요? 선납금은 돌려받지 않고, 보증금은 만기에 돌려받는 돈이에요.',
    UNDECIDED.test(lead.term) && '만기에 차를 인수하실 생각이세요, 반납하고 새 차로 바꾸실 생각이세요?',
    lead.km === '3만 km 넘게' && '1년에 정확히 몇 km쯤 타세요? 약정 거리를 넘으면 초과 요금이 생길 수 있어요.',
    type === 'ev' && '집이나 회사에 충전기가 있으세요?',
    type === 'gasoline' && cond.km >= 20000 && fuelRows.some(r => r.label === '하이브리드 손익') && '하이브리드 견적도 같이 보시겠어요?',
    lead.customerType === '개인' ? '운전하실 분은 누구누구이고, 가장 어린 분은 만 몇 세세요?' : '운전하실 분은 몇 분이고, 회사 직원만 타시나요?',
    lead.customerType !== '개인' && '사업을 시작하신 지 얼마나 되셨어요? 심사에 필요한 서류가 달라질 수 있어요.',
    !missing.length && '다른 곳에서 받아 보신 견적이 있으세요?',
  ].filter((q): q is string => Boolean(q)).slice(0, 6);

  return {
    headline, questions,
    sections: [{ title: '고객 상황', rows: situation }, { title: '맞는 차', rows: carRows }, { title: '연료비', rows: fuelRows }].filter(s => s.rows.length),
    basis: `월 금액은 하우투카 화면과 같은 비교용 추정치예요. 확정 견적처럼 말하지 말아 주세요. 유가는 ${FUEL.date} 전국 평균, 대안은 낮은 트림 기준이고 전기차 보조금은 빼지 않았어요.`,
  };
}

/** 카톡이나 문자로 옮길 때 쓰는 글 */
export const memoText = (lead: LeadBase, memo: Memo) => [
  `[상담 준비 메모] ${lead.name} ${phoneText(lead.phone)}`, memo.headline,
  ...memo.sections.flatMap(s => ['', `■ ${s.title}`, ...s.rows.map(r => `- ${r.label}: ${r.text.replace(/\n/g, ' / ')}`)]),
  '', '■ 첫 통화 질문', ...memo.questions.map((q, i) => `${i + 1}. ${q}`), '', memo.basis,
].join('\n');
