// AI 답변 결과를 문장, 공유 주소, 미리보기로 바꾸는 순수 로직. 브라우저와 서버(공유 그림)가 같이 씁니다.
import { CARS, estimate, quote } from './catalog.js';
import { FUEL_NAME, compareCars, crossover } from './fuel-data.js';

/** 만원 단위 금액을 소수 한 자리까지. 65.5875 → '65.6만 원' */
export const manwon = n => `${(Math.round(n * 10) / 10).toLocaleString('ko-KR', { minimumFractionDigits: Number.isInteger(Math.round(n * 10) / 10) ? 0 : 1 })}만 원`;
/** 23000 → '2만 3천 km' */
export const kmText = n => `${[n >= 10000 && `${Math.floor(n / 10000)}만`, n % 10000 && `${(n % 10000) / 1000}천`].filter(Boolean).join(' ')} km`;
export const condLabel = c => `${c.months}개월 · 선납금 ${c.prepayPct}%${c.depositPct ? ` · 보증금 ${c.depositPct}%` : ''} · 연 ${kmText(c.km)}`;
/** 받침이 있으면 '이', 없으면 '가'. 숫자와 영문자는 읽는 소리로 봅니다. */
export const iga = word => { const c = word.at(-1); const code = c.charCodeAt(0) - 0xAC00; return word + ((code >= 0 && code < 11172 ? code % 28 : /[013678LMNR]/i.test(c)) ? '이' : '가'); };

/** 비교 결론. 문장 속 숫자는 모두 계산 결과입니다. tie: 1위와 2위의 차이가 월 5천 원보다 적음 */
export function verdict(list, cond) {
  const rows = compareCars(list, cond); const [a, b] = rows;
  const oneCar = rows.every(r => r.selection.car === a.selection.car);
  const twin = r => rows.some(x => x !== r && x.selection.car === r.selection.car && x.type === r.type);
  const label = r => (twin(r) ? `${r.q.car} ${r.q.engine} ${r.q.trim}` : oneCar ? FUEL_NAME[r.type] : `${r.q.car} ${FUEL_NAME[r.type]}`);
  const of = r => rows.find(x => x.selection === r.selection);
  const turn = a.fuel && crossover(a.selection, b.selection, cond);
  const line = !a.fuel ? '공인 연비를 확인하지 못한 차가 있어서 연료비는 빼고 월 납입금만 비교했어요.'
    : turn ? `${rows.length > 2 ? '1위와 2위만 보면 ' : ''}연 ${kmText(turn.km)}보다 적게 탈 때는 ${iga(label(of(turn.less)))}, 그 이상 타면 ${iga(label(of(turn.more)))} 유리해요.`
      : `${label(b)}보다 연 5천 km부터 6만 km까지 계속 유리해요.`;
  const gap = b.total - a.total;
  return { rows, label, of, line, gap, tie: gap < 0.5, car: oneCar ? a.q.car : '' };
}

/** 상담 신청에 함께 남길 추천 차 목록. 브라우저가 보낸 값은 믿지 않고 이름과 금액을 다시 만듭니다. 두 대가 안 되면 null.
 *  chosen: 고객이 고른 차(selection). 아직 못 정했으면 비워 둡니다. */
export function leadPicks(picks, chosen, cond) {
  const key = s => JSON.stringify([s.car, s.eng, s.trim, s.seat, s.awd, s.col, s.opt]);
  const list = (Array.isArray(picks) ? picks : []).slice(0, 4).flatMap(s => {
    const q = quote(s); if (!q) return [];
    const est = cond && estimate(q.sum, cond);
    return [{ car: q.car, engine: q.engine, trim: q.trim, priceManwon: q.sum, monthlyManwon: est ? Math.round(est.monthly * 10) / 10 : null, chosen: Boolean(chosen) && key(s) === key(chosen) }];
  });
  return list.length > 1 ? list : null;
}

/* ── 공유 주소 ──
   c60-0-0-20000_sorento.0.0.0.0_sorento.1.0.0.0.2x3
   비교 c / 추천 p, 기간-선납금-보증금-거리, 차.엔진.트림.인승.사륜.옵션번호. 고객이 적은 말은 넣지 않습니다. */
export function encodeResult({ mode, picks, cond }) {
  const cars = picks.map(({ selection: s }) => {
    const opt = s.opt.map(name => CARS[s.car].opt.findIndex(o => o[0] === name)).filter(i => i >= 0);
    return [s.car, s.eng, s.trim, s.seat, s.awd ? 1 : 0, ...(opt.length ? [opt.join('x')] : [])].join('.');
  });
  return `${mode === 'compare' ? 'c' : 'p'}${[cond.months, cond.prepayPct, cond.depositPct, cond.km].join('-')}_${cars.join('_')}`;
}

/** 주소를 읽습니다. 고쳐 쓴 주소이거나 없어진 차가 있으면 null입니다. */
export function decodeResult(code) {
  if (typeof code !== 'string' || code.length > 300) return null;
  const m = code.match(/^([cp])(36|48|60)-(0|10|20|30)-(0|10|20)-(\d{4,5})_([a-z0-9._]+)$/); if (!m) return null;
  const km = Number(m[5]); if (km < 5000 || km > 60000 || km % 1000) return null;
  const picks = m[6].split('_').map(part => {
    const [car, eng, trim, seat, awd, opt] = part.split('.');
    if (!Object.hasOwn(CARS, car) || ![eng, trim, seat, awd].every(v => /^\d{1,2}$/.test(v ?? ''))) return null;
    const selection = { car, eng: Number(eng), trim: Number(trim), seat: Number(seat), awd: Number(awd), col: 0, opt: opt ? opt.split('x').map(i => CARS[car].opt[i]?.[0]) : [] };
    return quote(selection) ? { selection, why: '' } : null;
  });
  const mode = m[1] === 'c' ? 'compare' : 'pick';
  if (picks.includes(null) || picks.length > 4 || (mode === 'compare' && picks.length < 2)) return null;
  return { mode, picks, cond: { months: Number(m[2]), prepayPct: Number(m[3]), depositPct: Number(m[4]), km } };
}

/** 공유 미리보기의 제목과 설명 */
export function resultText({ mode, picks, cond }) {
  if (mode === 'compare') {
    const v = verdict(picks.map(p => p.selection), cond); const [a, b] = v.rows; const pre = v.car ? `${v.car}, ` : '';
    return { title: v.tie ? `${pre}연 ${kmText(cond.km)}면 ${v.label(a)}, ${v.label(b)} 부담이 거의 같아요` : `${pre}연 ${kmText(cond.km)}면 ${iga(v.label(a))} 월 ${manwon(v.gap)} 덜 들어요`, desc: v.line };
  }
  const rows = picks.map(p => { const q = quote(p.selection); return `${q.car} 월 ${manwon(estimate(q.sum, cond).monthly)}`; });
  return { title: `AI가 고른 차: ${picks.map(p => quote(p.selection).car).join(', ')}`, desc: `${rows.join(', ')}. ${condLabel(cond)} 추정치예요.` };
}
