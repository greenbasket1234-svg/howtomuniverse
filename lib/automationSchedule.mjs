/**
 * 캠페인 ON/OFF 예약(automation_rules, type='campaign')의 "지금 실행해야 하나"를 판단합니다.
 *
 * (2026-12-11) 예전에는 스케줄러가 1분마다 깨어나 "지금 시각 == 예약 시각"인 규칙만 실행했습니다.
 * 그 1분을 놓치면(서버 재시작, 18시 자동 동기화와 겹쳐 DB 연결 대기 시간 초과 등) 1회 예약은
 * 영영 실행되지 않고 실패 기록도 남지 않았습니다(실제 발생: 금요일 18:00 OFF 미실행).
 * 이제는 "가장 최근 예약 시각"을 구해, 그 뒤로 아직 실행된 적이 없으면 늦게라도 실행합니다.
 * 너무 오래 늦었으면(기본 3시간) 실행하지 않고 "놓침"으로 기록합니다.
 */

export const CAMPAIGN_CATCH_UP_MS = 3 * 60 * 60 * 1000;

const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** 주어진 순간의 한국 시간 날짜('YYYY-MM-DD'), 요일(0~6), 일(1~31). */
export function kstDateParts(at) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(at);
  const get = (t) => parts.find(p => p.type === t)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, weekday: WEEKDAY[get('weekday')], day: Number(get('day')) };
}

/** '9:00'처럼 저장된 시각도 '09:00'으로 맞춥니다. 형식이 틀리면 ''. */
export function normalizeTime(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!m) return '';
  const h = Number(m[1]); const min = Number(m[2]);
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** 한국 시간 날짜·시각을 실제 순간(Date)으로 바꿉니다. */
export function kstToDate(dateStr, time) {
  return new Date(`${dateStr}T${time}:00+09:00`);
}

/** 지금(now)을 넘지 않는 가장 최근 예약 시각. 아직 한 번도 돌아오지 않았거나 설정이 틀리면 null. */
export function latestCampaignOccurrence(cfg = {}, now = new Date()) {
  const time = normalizeTime(cfg.time);
  if (!time) return null;
  if (cfg.cadence === 'once') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(cfg.date || ''))) return null;
    const at = kstToDate(cfg.date, time);
    return at <= now ? at : null;
  }
  const weekdays = Array.isArray(cfg.weekdays) ? cfg.weekdays.map(Number) : (cfg.weekday !== undefined ? [Number(cfg.weekday)] : []);
  // 오늘과 어제(한국 시간)만 보면 충분합니다 - 늦게 실행해 주는 한도가 하루보다 짧기 때문입니다.
  for (let back = 0; back <= 1; back++) {
    const p = kstDateParts(new Date(now.getTime() - back * 86_400_000));
    const at = kstToDate(p.date, time);
    if (at > now) continue;
    if (cfg.cadence === 'daily') return at;
    if (cfg.cadence === 'weekly' && weekdays.includes(p.weekday)) return at;
    if (cfg.cadence === 'monthly' && Number(cfg.dayOfMonth) === p.day) return at;
  }
  return null;
}

/**
 * 캠페인 예약 규칙을 지금 어떻게 처리할지 정합니다.
 *  - { action: 'run', at, lateMinutes }  : 실행(정시 또는 늦게)
 *  - { action: 'missed', at }            : 1회 예약인데 너무 늦었거나 예약 시각 뒤에 만들어/수정됨 → 실행하지 않고 놓침으로 기록
 *  - { action: 'skip' }                  : 할 일 없음
 */
export function campaignRuleDecision(rule, now = new Date(), catchUpMs = CAMPAIGN_CATCH_UP_MS) {
  const cfg = rule?.config || {};
  const at = latestCampaignOccurrence(cfg, now);
  if (!at) return { action: 'skip' };
  if (rule.last_run_at && new Date(rule.last_run_at) >= at) return { action: 'skip' }; // 이 예약 시각에 이미 실행함
  const since = rule.updated_at || rule.created_at;
  const tooOld = (since && at < new Date(since)) || now.getTime() - at.getTime() > catchUpMs;
  if (tooOld) return cfg.cadence === 'once' ? { action: 'missed', at } : { action: 'skip' };
  return { action: 'run', at, lateMinutes: Math.floor((now.getTime() - at.getTime()) / 60_000) };
}
