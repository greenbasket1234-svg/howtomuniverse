/**
 * lib/hub/dashboard/cards.mjs – 통합 대시보드의 칸(카드) 모양·권한·기간(순수 함수)
 *
 * - 모든 칸은 같은 모양({ key, unit, label, value, unitLabel, period, compare, state, source, note, link })입니다.
 * - 원본이 없거나 아직 연결하지 않은 칸은 숫자 없이 state 'not_connected'로 둡니다(0을 지어내지 않음).
 * - 권한: 화면은 대표·정산 담당·'통합 대시보드' 권한 직원. 돈·영업 실적·다른 사람 실적은 대표·정산 담당만.
 *   사업 칸은 그 사업 권한(hub.unit_memberships)이 있을 때만. 서버가 막은 칸은 아예 보내지 않습니다.
 */

export const DASHBOARD_PERMISSION = 'hub.dashboard.view';
export const SETTLEMENT_PERMISSION = 'settlement.manage';
export const CARD_STATES = ['ok', 'partial', 'not_connected', 'stale', 'error'];
export const UNITS = ['ad', 'car', 'gb', 'studio'];
export const ENTITIES = [{ code: 'howtom', name: '하우투엠', units: ['ad', 'car', 'studio'] }, { code: 'anna', name: '안나앤컴퍼니', units: ['gb'] }];

const isFullScopeStaff = u => Boolean(u && !u.isAdvertiserAccount && !u.rentcarPartnerId && (u.advertiserIds === null || u.advertiserIds === undefined));

/** 이 사람이 대시보드에서 무엇을 볼 수 있는지. unitCodes: 허브 사업 권한(대표는 전부) */
export function dashboardAccess(user, hasPermission, unitCodes = []) {
  if (!user || user.isAdvertiserAccount || user.rentcarPartnerId) return { canOpen: false };
  const owner = Boolean(user.isOwner);
  const staff = isFullScopeStaff(user);
  const settle = owner || (staff && Boolean(hasPermission(user, SETTLEMENT_PERMISSION)));
  const viewer = owner || settle || (staff && Boolean(hasPermission(user, DASHBOARD_PERMISSION)));
  if (!viewer) return { canOpen: false };
  const units = new Set(owner ? UNITS : unitCodes.filter(c => UNITS.includes(c)));
  return { canOpen: true, isOwner: owner, canSeeMoney: settle, canSeeAllPeople: settle, units, selfKey: owner ? 'owner' : String(user.id || ''), selfName: String(user.name || '') };
}

/** 기간(한국 시간). kind: today | week | month | last_month | custom(from·to 'YYYY-MM-DD') */
export function dashboardRange({ kind = 'month', from = '', to = '' } = {}, now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const day = d => d.toISOString().slice(0, 10);
  const today = day(kst);
  const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return day(d); };
  const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
  let r;
  if (kind === 'today') r = { from: today, to: today, label: '오늘' };
  else if (kind === 'week') { const wd = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; r = { from: addDays(today, -wd), to: today, label: '이번 주' }; }
  else if (kind === 'last_month') {
    const first = `${today.slice(0, 7)}-01`;
    const lastEnd = addDays(first, -1);
    r = { from: `${lastEnd.slice(0, 7)}-01`, to: lastEnd, label: '지난달' };
  } else if (kind === 'custom' && valid(from) && valid(to)) {
    const [a, b] = from <= to ? [from, to] : [to, from];
    const maxFrom = addDays(b, -366);
    r = { from: a < maxFrom ? maxFrom : a, to: b, label: '직접 고른 기간' };
  } else r = { from: `${today.slice(0, 7)}-01`, to: today, label: '이번 달' };
  const days = Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86400000) + 1;
  // 비교 기간: 바로 앞 같은 길이
  const prevTo = addDays(r.from, -1);
  return { kind: r.label === '직접 고른 기간' ? 'custom' : kind, ...r, days, months: monthsIn(r.from, r.to), prev: { from: addDays(prevTo, -(days - 1)), to: prevTo }, today };
}
function monthsIn(from, to) {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  while (out.length < 24) {
    const p = `${y}-${String(m).padStart(2, '0')}`;
    out.push(p);
    if (p >= end) break;
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** 칸 하나 */
export function card(key, label, fields = {}) {
  const c = { key, label, unit: fields.unit || null, value: null, unitLabel: fields.unitLabel || '', compare: null, state: 'not_connected', source: null, note: '', link: fields.link || null, ...fields };
  if (!CARD_STATES.includes(c.state)) c.state = 'error';
  if (c.state === 'not_connected' || c.state === 'error') { c.value = null; c.compare = null; }
  return c;
}
const notYet = note => ({ state: 'not_connected', note });

/**
 * 칸 목록(무엇을 어디에 보여 줄지). 2-1 단계에서는 모든 칸이 '연동 전'이고, 2-2 이후 단계의 어댑터가 값을 채웁니다.
 * 영구히 원본이 없는 칸은 그 이유를 note에 적습니다.
 */
export const CATALOG = {
  money: ENTITIES.map(en => ({ entity: en.code, name: en.name, cards: [
    card(`money.${en.code}.revenue`, '매출', { unitLabel: '원' }),
    card(`money.${en.code}.cost`, '비용', { unitLabel: '원' }),
    card(`money.${en.code}.contribution`, '사업 공헌이익 합', { unitLabel: '원' }),
    card(`money.${en.code}.net`, '공통비 뺀 이익', { unitLabel: '원' }),
  ] })),
  customers: [
    card('customers.ad', '광고주', { unit: 'ad', unitLabel: '곳', link: '/advertisers' }),
    card('customers.car', '하우투카 상담 신청', { unit: 'car', unitLabel: '건', link: '/howtocar/leads' }),
    card('customers.homepage', '홈페이지 문의', { unit: 'ad', unitLabel: '건' }),
    card('customers.gb', '그린바스켓 주문자', { unit: 'gb', unitLabel: '명' }),
  ],
  units: {
    ad: { name: 'HOWTOM AD', link: '/home', cards: [
      card('ad.spend', '광고비', { unit: 'ad', unitLabel: '원', link: '/campaigns' }),
      card('ad.results', '전환·DB', { unit: 'ad', unitLabel: '건', link: '/insights/performance' }),
      card('ad.activeAdvertisers', '광고비가 나간 광고주', { unit: 'ad', unitLabel: '곳', link: '/advertisers' }),
      card('ad.reportChecks', '오늘 보고 체크 남음', { unit: 'ad', unitLabel: '곳', link: '/work/report-checks' }),
    ] },
    car: { name: 'HOWTOM CAR', link: '/howtocar/leads', cards: [
      card('car.leads', '새 상담', { unit: 'car', unitLabel: '건', link: '/howtocar/leads' }),
      card('car.valid', '유효 상담', { unit: 'car', unitLabel: '건', link: '/howtocar/leads' }),
      card('car.unassigned', '업체 배정 대기', { unit: 'car', unitLabel: '건', link: '/howtocar/leads' }),
      card('car.contracts', '계약 성사', { unit: 'car', unitLabel: '건', ...notYet("상담 상태에 '계약 성사'가 아직 없어서 연동 전이에요.") }),
    ] },
    gb: { name: 'GREENBASKET', link: '/go/gb', cards: [
      card('gb.orders', '주문', { unit: 'gb', unitLabel: '건', link: '/go/gb' }),
      card('gb.paid', '결제 금액', { unit: 'gb', unitLabel: '원', link: '/go/gb' }),
      card('gb.poPending', '발주 대기', { unit: 'gb', unitLabel: '줄', link: '/go/gb' }),
      card('gb.products', '게시 상품', { unit: 'gb', unitLabel: '개', link: '/go/gb' }),
    ] },
    studio: { name: 'CONTENTS STUDIO', link: '/go/studio', cards: [
      card('studio.created', '만든 콘텐츠', { unit: 'studio', unitLabel: '개', link: '/go/studio' }),
      card('studio.dailyPosts', '매일 자동 글', { unit: 'studio', unitLabel: '개', link: '/go/studio' }),
      card('studio.quota', '오토포스트 좌석', { unit: 'studio', unitLabel: '개', link: '/go/studio' }),
      card('studio.aiCost', 'AI 비용', { unit: 'studio', unitLabel: '원', ...notYet('AI 호출 기록에 금액이 없어서 연동 전이에요(추정 금액은 만들지 않아요).') }),
    ] },
  },
};

const DEFAULT_NOTE = '아직 연결하지 않았어요.';

/**
 * 어댑터 결과(values: { [cardKey]: 부분 칸 }, people, sources)를 칸 목록에 붙이고 권한대로 거릅니다.
 * values 에 없는 칸은 '연동 전'으로 남아요.
 */
export function assembleDashboard({ access, range, values = {}, people = null, sources = [], generatedAt = new Date().toISOString() }) {
  if (!access?.canOpen) return null;
  const fill = c => {
    const v = values[c.key];
    if (!v) return card(c.key, c.label, { ...c, note: c.note || DEFAULT_NOTE });
    return card(c.key, c.label, { ...c, ...v });
  };
  const visibleUnit = u => access.units.has(u);
  // 금액(원) 칸은 대표·정산 담당에게만 보냅니다. 그 밖의 직원에게는 칸 자체를 빼요(기록 그래프도 보이는 칸만 읽음).
  const visibleCard = c => access.canSeeMoney || c.unitLabel !== '원';
  const out = { range, generatedAt, canSeeMoney: Boolean(access.canSeeMoney), sections: {} };
  if (access.canSeeMoney) {
    out.sections.money = CATALOG.money.map(en => ({ entity: en.entity, name: en.name, cards: en.cards.map(fill) }));
  }
  out.sections.customers = CATALOG.customers.filter(c => visibleUnit(c.unit) && visibleCard(c)).map(fill);
  out.sections.units = UNITS.filter(visibleUnit).map(u => ({ unit: u, name: CATALOG.units[u].name, link: CATALOG.units[u].link, cards: CATALOG.units[u].cards.filter(visibleCard).map(fill) }));
  out.sections.people = filterPeople(people, access);
  out.sources = sources.filter(s => !s.unit || visibleUnit(s.unit) || (s.money && access.canSeeMoney)).filter(s => !s.money || access.canSeeMoney);
  return out;
}

/** 직원별 업무·실적: 대표·정산 담당은 모두, 그 밖에는 자기 줄만. 영업 실적(돈)은 대표·정산 담당만. */
export function filterPeople(people, access) {
  if (!people) return { state: 'not_connected', note: DEFAULT_NOTE, rows: [] };
  const rows = (people.rows || [])
    .filter(r => access.canSeeAllPeople || r.key === access.selfKey || (access.selfName && r.name === access.selfName && !r.ambiguous))
    .filter(r => access.canSeeMoney || !r.salesOnly)
    .map(r => (access.canSeeMoney ? r : { ...r, sales: undefined }));
  return { ...people, rows, salesVisible: Boolean(access.canSeeMoney) };
}
