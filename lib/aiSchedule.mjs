// AI 예약 채팅의 성과 조건("CTR 2% 이하인 소재 off")을 계산하는 부분입니다.
// AI는 문장을 조건(지표·기준·값)으로 바꾸기만 하고, 어떤 대상이 조건에 맞는지는 여기서 숫자로 직접 고릅니다.
// 비교는 화면 표에 보이는 값(CTR 소수 둘째 자리, 금액 원 단위, ROAS 정수 %)으로 해서 화면과 결과가 어긋나지 않습니다.

/** 노출이 이보다 적으면 CTR 같은 비율이 크게 흔들려, 확인 카드에 주의 문구를 붙입니다. */
export const LOW_IMPRESSIONS = 100;

const round = (v, digits = 0) => { const p = 10 ** digits; return Math.round((v + Number.EPSILON) * p) / p; };
const won = (v) => `₩${Math.round(v).toLocaleString('ko-KR')}`;
const pct = (digits) => (v) => `${v.toFixed(digits)}%`;
const count = (unit) => (v) => `${Math.round(v).toLocaleString('ko-KR')}${unit}`;
const conv = (m) => m.dbCount + m.purchases;

/** 지표마다 이름·계산식·표시 방법. 계산할 수 없으면(노출 0회의 CTR 등) null입니다. */
export const SCHEDULE_METRICS = {
  ctr: { label: 'CTR', of: m => m.impressions ? round(m.clicks / m.impressions * 100, 2) : null, text: pct(2) },
  cpc: { label: 'CPC', of: m => m.clicks ? round(m.spend / m.clicks) : null, text: won },
  cpm: { label: 'CPM', of: m => m.impressions ? round(m.spend / m.impressions * 1000) : null, text: won },
  roas: { label: 'ROAS', of: m => m.spend ? round(m.revenue / m.spend * 100) : null, text: pct(0) },
  db_cost: { label: 'DB당 단가', of: m => m.dbCount ? round(m.spend / m.dbCount) : null, text: won },
  conversion_cost: { label: '전환당 비용', of: m => conv(m) ? round(m.spend / conv(m)) : null, text: won },
  spend: { label: '소진 금액', of: m => round(m.spend), text: won },
  impressions: { label: '노출', of: m => m.impressions, text: count('회') },
  clicks: { label: '클릭', of: m => m.clicks, text: count('회') },
  db: { label: 'DB', of: m => m.dbCount, text: count('건') },
  purchases: { label: '구매', of: m => m.purchases, text: count('건') },
  conversions: { label: '전환', of: m => conv(m), text: count('건') },
  revenue: { label: '매출', of: m => round(m.revenue), text: won },
};
export const SCHEDULE_METRIC_KEYS = Object.keys(SCHEDULE_METRICS);

const OPS = {
  lte: { label: '이하', test: (a, b) => a <= b },
  lt: { label: '미만', test: (a, b) => a < b },
  gte: { label: '이상', test: (a, b) => a >= b },
  gt: { label: '초과', test: (a, b) => a > b },
  eq: { label: '', test: (a, b) => a === b },
};
const UNIT_KO = { campaign: '캠페인', adset: '세트', creative: '소재' };
const UNIT_SUBJECT = { campaign: '캠페인이', adset: '세트가', creative: '소재가' };
export const scheduleUnitLabel = (unit) => UNIT_KO[unit] || '캠페인';

/** 소재 단위로 켜고 끌 수 있는 매체. 구글·카카오는 매체 연동이 캠페인·광고그룹까지만 됩니다. */
export const CREATIVE_TOGGLE_PLATFORMS = ['meta', 'naver'];
export const canToggleUnit = (platform, unit) => unit !== 'creative' || CREATIVE_TOGGLE_PLATFORMS.includes(platform);

const METRIC_FIELDS = ['spend', 'clicks', 'impressions', 'dbCount', 'purchases', 'revenue'];
/** 화면이 보낸 성과 값을 정리합니다. 성과를 못 받은 대상은 0이 아니라 null로 둡니다. */
export function cleanScheduleMetrics(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return Object.fromEntries(METRIC_FIELDS.map(k => { const n = Number(raw[k]); return [k, Number.isFinite(n) && n >= 0 ? n : 0]; }));
}

/** AI에게 보내는 목록 한 줄의 성과 부분 */
export function scheduleMetricLine(m) {
  if (!m) return '성과 없음';
  const keys = ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'db', 'purchases', 'revenue', 'roas'];
  return keys.map(k => { const d = SCHEDULE_METRICS[k]; const v = d.of(m); return `${d.label} ${v === null ? '-' : d.text(v)}`; }).join(', ');
}

/** 켜는 규칙은 꺼진 대상, 끄는 규칙은 꺼지지 않은 대상만 봅니다. */
const statusFits = (status, action) => action === 'on' ? status === 'off' : status !== 'off';

/**
 * 조건 하나에 맞는 대상을 고릅니다.
 * rule: { unit, platform, nameContains, action, conditions:[{metric, op, basis, value}], rank:{metric, order, count} }
 * 반환: { matched, pool, noData, text, used } 또는 조건을 쓸 수 없을 때 { error }
 */
export function selectByMetricRule(targets, rule) {
  const unit = UNIT_KO[rule?.unit] ? rule.unit : 'campaign';
  const name = String(rule?.nameContains || '').trim().toLowerCase();
  const platform = rule?.platform && rule.platform !== 'all' ? rule.platform : '';
  const conditions = Array.isArray(rule?.conditions) ? rule.conditions : [];
  const rank = rule?.rank && SCHEDULE_METRICS[rule.rank.metric] && Number(rule.rank.count) > 0 ? rule.rank : null;
  if (!conditions.length && !rank) return { error: '성과 조건을 알아듣지 못했습니다.' };
  // 하나라도 못 알아들은 조건이 있으면 나머지만으로 고르지 않습니다(더 많이 꺼지는 일을 막습니다).
  if (conditions.some(c => !SCHEDULE_METRICS[c?.metric] || !OPS[c?.op] || !Number.isFinite(Number(c?.value)) || Number(c.value) < 0)) return { error: '성과 조건을 알아듣지 못했습니다.' };

  const ofUnit = targets.filter(t => t.targetType === unit);
  const pool = ofUnit.filter(t => statusFits(t.status, rule.action) && (!platform || t.platform === platform) && (!name || t.name.toLowerCase().includes(name)));
  const withData = pool.filter(t => t.metrics);

  const total = Object.fromEntries(METRIC_FIELDS.map(k => [k, withData.reduce((a, t) => a + t.metrics[k], 0)]));
  // 합계형 지표(소진·클릭 등)의 평균은 대상 하나당 평균, 비율형(CTR·CPC 등)은 전체 합계로 계산한 평균입니다.
  const perTarget = new Set(['spend', 'impressions', 'clicks', 'db', 'purchases', 'conversions', 'revenue']);
  const averageOf = (key) => { const v = SCHEDULE_METRICS[key].of(total); return v === null || !withData.length ? null : perTarget.has(key) ? v / withData.length : v; };
  const checks = [];
  for (const c of conditions) {
    const def = SCHEDULE_METRICS[c.metric];
    if (c.basis === 'average') {
      const avg = averageOf(c.metric);
      if (avg === null) return { error: `${def.label} 평균을 계산할 성과가 선택 기간에 없습니다.` };
      const value = round(avg * Number(c.value) / 100, c.metric === 'ctr' ? 2 : 0);
      checks.push({ ...c, value, text: `${def.label} 평균${Number(c.value) === 100 ? '' : `의 ${Number(c.value)}%`}(${def.text(value)}) ${OPS[c.op].label}`.trim() });
    } else {
      const value = Number(c.value);
      const shown = c.metric === 'ctr' || c.metric === 'roas' ? `${value}%` : def.text(value);
      checks.push({ ...c, value, text: `${def.label} ${shown} ${OPS[c.op].label}`.trim() });
    }
  }

  const used = [...new Set([...checks.map(c => c.metric), ...(rank ? [rank.metric] : [])])];
  const usable = withData.filter(t => used.every(k => SCHEDULE_METRICS[k].of(t.metrics) !== null));
  let matched = usable.filter(t => checks.every(c => OPS[c.op].test(SCHEDULE_METRICS[c.metric].of(t.metrics), c.value)));
  const parts = checks.map(c => c.text);
  if (rank) {
    const def = SCHEDULE_METRICS[rank.metric]; const dir = rank.order === 'highest' ? -1 : 1; const n = Math.floor(Number(rank.count));
    matched = [...matched].sort((a, b) => dir * (def.of(a.metrics) - def.of(b.metrics)) || b.metrics.spend - a.metrics.spend).slice(0, n);
    parts.push(`${def.label} ${dir < 0 ? '높은' : '낮은'} 순 ${n}개`);
  }
  const text = [name ? `이름에 "${String(rule.nameContains).trim()}" 포함` : '', ...parts].filter(Boolean).join(', ');
  return { matched, pool, noData: pool.length - usable.length, text, used, unit };
}

/** 확인 카드에 보여줄 근거 숫자. 조건에 쓴 지표를 앞에 두고 노출·소진을 덧붙입니다. */
export function scheduleEvidence(metrics, used = []) {
  return [...new Set([...used, 'impressions', 'spend'])].map(k => {
    const d = SCHEDULE_METRICS[k]; const v = d.of(metrics);
    return `${d.label} ${v === null ? '-' : d.text(v)}`;
  }).join(' · ');
}

/** 실행 시점 확인. 'now'는 확인 버튼을 누르는 즉시 실행합니다. */
export function normalizeScheduleWhen(a, nowKey) {
  if (a?.cadence === 'now') return { cadence: 'now', date: '', weekdays: [], time: '' };
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(a?.time || '')) ? a.time : '';
  if (!time) return { error: '시각을 알아듣지 못했습니다.' };
  if (a.cadence === 'weekly') {
    const weekdays = [...new Set((a.weekdays || []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    return weekdays.length ? { cadence: 'weekly', date: '', weekdays, time } : { error: '요일을 알아듣지 못했습니다.' };
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || '')) ? a.date : '';
  if (!date) return { error: '날짜를 알아듣지 못했습니다.' };
  if (`${date} ${time}` <= nowKey) return { error: `${date} ${time}은 이미 지난 시각이라 뺐습니다.` };
  return { cadence: 'once', date, weekdays: [], time };
}

/**
 * AI가 돌려준 값(actions: 이름으로 고른 대상, rules: 성과 조건)을 실제 대상으로 바꿉니다.
 * AI 답을 그대로 믿지 않고 목록·형식·시각·매체 지원 여부를 모두 다시 확인합니다.
 */
const unsupportedText = (t) => `${t.platformLabel || t.platform} 소재는 하나씩 켜고 끌 수 없어 뺐습니다. 세트나 캠페인 단위로 말씀해 주세요.`;

export function resolveScheduleResult(parsed, targets, { nowKey, periodText = '' } = {}) {
  const byKey = new Map(targets.map(t => [t.key, t]));
  const actions = []; const problems = []; const notes = [];
  const seen = new Set();
  const add = (t, action, when, reason = '') => {
    if (!canToggleUnit(t.platform, t.targetType)) { problems.push(unsupportedText(t)); return false; }
    const id = [t.key, action, when.cadence, when.date, when.weekdays.join(','), when.time].join('|');
    if (seen.has(id)) return true;
    seen.add(id); actions.push({ ...t, action, ...when, reason });
    return true;
  };

  for (const a of Array.isArray(parsed?.actions) ? parsed.actions : []) {
    const t = byKey.get(String(a?.campaignKey || ''));
    if (!t) { problems.push('목록에 없는 대상이 있어 뺐습니다.'); continue; }
    const action = a.action === 'on' || a.action === 'off' ? a.action : '';
    const when = normalizeScheduleWhen(a, nowKey);
    if (!action || when.error) { problems.push(`${t.name}: ${when.error || '켤지 끌지 알아듣지 못했습니다.'}`); continue; }
    add(t, action, when);
  }

  for (const r of Array.isArray(parsed?.rules) ? parsed.rules : []) {
    const action = r?.action === 'on' || r?.action === 'off' ? r.action : '';
    const when = normalizeScheduleWhen(r, nowKey);
    if (!action || when.error) { problems.push(when.error || '켤지 끌지 알아듣지 못했습니다.'); continue; }
    // 소재 단위 ON/OFF가 안 되는 매체의 소재는 고르기 전에 뺍니다(개수·순위에 섞이지 않게).
    const usableTargets = targets.filter(t => canToggleUnit(t.platform, t.targetType));
    const blocked = r.unit === 'creative' ? targets.find(t => t.targetType === 'creative' && !canToggleUnit(t.platform, 'creative')) : null;
    if (blocked) { problems.push(unsupportedText(blocked)); if (!usableTargets.some(t => t.targetType === 'creative')) continue; }
    const s = selectByMetricRule(usableTargets, r);
    if (s.error) { problems.push(s.error); continue; }
    const unit = scheduleUnitLabel(s.unit);
    const state = action === 'on' ? '꺼져 있는' : '켜져 있는';
    const base = periodText ? `${periodText} 성과 기준으로 ` : '';
    if (!s.pool.length) { notes.push(`이 화면에 ${state} ${UNIT_SUBJECT[s.unit]} 없어 고를 대상이 없습니다.`); continue; }
    const kept = s.matched.filter(t => add(t, action, when, scheduleEvidence(t.metrics, s.used)));
    notes.push(kept.length
      ? `${base}${state} ${unit} ${s.pool.length}개 중 ${s.text} 조건에 맞는 ${kept.length}개를 찾았습니다.`
      : `${base}${state} ${unit} ${s.pool.length}개 중 ${s.text} 조건에 맞는 것이 없습니다.`);
    if (s.noData) problems.push(`${unit} ${s.noData}개는 선택 기간에 계산할 성과가 없어 뺐습니다.`);
    const low = kept.filter(t => t.metrics.impressions < LOW_IMPRESSIONS).length;
    if (low) problems.push(`${low}개는 노출이 ${LOW_IMPRESSIONS}회 미만이라 아직 판단하기 이를 수 있습니다. 기간을 넓혀 보는 것도 좋습니다.`);
    if (kept.length && action === 'off' && s.unit === 'creative') {
      const left = targets.filter(t => t.targetType === 'creative' && t.status !== 'off' && !kept.includes(t)).length;
      if (!left) problems.push('이 화면의 켜진 소재가 모두 꺼지게 됩니다. 세트 광고가 멈출 수 있습니다.');
    }
    if (kept.length && when.cadence !== 'now') problems.push('지금 성과로 고른 대상을 예약합니다. 예약 시각에 성과를 다시 계산하지는 않습니다.');
  }

  const hasRules = Array.isArray(parsed?.rules) && parsed.rules.length > 0;
  // 성과 조건은 여기서 고른 결과로 답합니다. AI가 쓴 문장은 고른 개수를 모르고 쓴 것이라 그대로 쓰지 않습니다.
  const reply = hasRules
    ? [...notes, actions.length ? '아래 목록을 확인한 뒤 버튼을 눌러 주세요.' : ''].filter(Boolean).join('\n') || [...new Set(problems)].join(' ')
    : String(parsed?.reply || '');
  return { reply, actions, problems: [...new Set(problems)] };
}
