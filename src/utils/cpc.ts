/** CPC(클릭당 비용) = 소진 금액 ÷ 클릭. 클릭이 없으면 null */
export function cpcOf(spend: number, clicks: number): number | null {
  return clicks > 0 ? spend / clicks : null;
}

/** 표 칸에 쓰는 CPC 글자: ₩123 / 클릭 없이 돈만 썼으면 "클릭 없음" / 둘 다 없으면 "-" */
export function cpcText(spend: number, clicks: number): string {
  const v = cpcOf(spend, clicks);
  if (v === null) return spend > 0 ? '클릭 없음' : '-';
  return `₩${Math.round(v).toLocaleString()}`;
}
