/** 한국시간 기준 오늘에서 daysAgo일 전 날짜(YYYY-MM-DD). KPI 일별 행과 달력 달(이번달·지난달)은 모두 이 날짜로 맞춥니다. */
export function kstIsoDaysAgo(daysAgo = 0, now = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  if (!daysAgo) return today;
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

/** 한국시간 기준 이번 달(0) 또는 지난달(1)의 'YYYY-MM' */
export function kstMonthPrefix(monthsAgo: 0 | 1, now = new Date()): string {
  const [y, m] = kstIsoDaysAgo(0, now).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - monthsAgo, 1));
  return d.toISOString().slice(0, 7);
}
