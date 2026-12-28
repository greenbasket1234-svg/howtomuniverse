/** Google 로그인 콜백이 주소에 붙여 주는 결과 코드(?google_login=...)를 화면 문장으로 바꿉니다. */
const MESSAGES: Record<string, string> = {
  wrong_domain: '회사 메일(@howtom.co.kr) 계정으로만 로그인할 수 있어요. Google 화면에서 회사 계정을 골라 주세요.',
  already_linked: '이 유니버스 계정에는 이미 다른 Google 계정이 연결돼 있어요. 관리자에게 문의해 주세요.',
  staff_only: '로그인은 됐지만 Google 연결은 회사 직원 계정만 할 수 있어요.',
  expired: 'Google 로그인 요청이 만료됐어요. 다시 시도해 주세요.',
  cancelled: 'Google 로그인을 취소했어요.',
  unavailable: 'Google 로그인이 아직 설정되지 않았어요.',
};

export function googleLoginMessage(code: string): string {
  return MESSAGES[code] ?? 'Google 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
}

/** 결과 코드를 읽습니다. 코드가 없으면 null. */
export function readGoogleLoginResult(search: string): string | null {
  return new URLSearchParams(search).get('google_login');
}

/** 새로고침해도 같은 안내가 반복되지 않게 주소에서 결과 코드를 지웁니다. */
export function clearGoogleLoginResult() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('google_login')) return;
  url.searchParams.delete('google_login');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}
