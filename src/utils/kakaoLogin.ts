/** 카카오 로그인 콜백이 주소에 붙여 주는 결과 코드(?kakao_login=...)를 화면 문장으로 바꿉니다. */
const MESSAGES: Record<string, string> = {
  not_linked: '이 카카오계정과 연결된 유니버스 계정이 없어요. 아이디와 비밀번호로 로그인한 뒤 왼쪽 아래 내 이름 > 카카오 로그인 연결에서 먼저 연결해 주세요.',
  in_use: '이 카카오계정은 이미 다른 유니버스 계정에 연결돼 있어요. 그 계정에서 연결을 해제한 뒤 다시 시도해 주세요.',
  expired: '카카오 로그인 요청이 만료됐어요. 다시 시도해 주세요.',
  cancelled: '카카오 로그인을 취소했어요.',
  unavailable: '카카오 로그인이 아직 설정되지 않았어요.',
};

export function kakaoLoginMessage(code: string): string {
  return MESSAGES[code] ?? '카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
}

/** 결과 코드를 읽습니다. 코드가 없으면 null. */
export function readKakaoLoginResult(search: string): string | null {
  return new URLSearchParams(search).get('kakao_login');
}

/** 새로고침해도 같은 안내가 반복되지 않게 주소에서 결과 코드를 지웁니다. */
export function clearKakaoLoginResult() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('kakao_login')) return;
  url.searchParams.delete('kakao_login');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}
