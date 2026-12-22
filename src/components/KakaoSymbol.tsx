/** 카카오 로그인 버튼의 말풍선 심볼 */
export function KakaoSymbol({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 3.5C6.75 3.5 2.5 6.83 2.5 10.94c0 2.65 1.77 4.98 4.44 6.3l-.9 3.33c-.08.3.26.54.52.37l3.98-2.64c.48.05.96.08 1.46.08 5.25 0 9.5-3.33 9.5-7.44S17.25 3.5 12 3.5Z" />
    </svg>
  );
}
