import type { AccountLink, StoreLink } from '../data/advertisers';

type LinkLike = Pick<AccountLink | StoreLink, 'status' | 'lastError'>;
export type LinkView = { label: string; tone: 'success' | 'warning' | 'danger'; error?: string };

const AUTH_ERROR = /auth|token|permission|credential|unauthori[sz]ed|인증|토큰|권한|로그인|status 40[13]\b/i;

/**
 * 화면에 보일 연동 상태입니다. 계정이 저장돼 있어도 마지막 수집이 실패했으면 '연결됨'으로 보이지 않게 합니다.
 */
export function linkView(link?: LinkLike): LinkView {
  if (!link || link.status === '미연동') return { label: '미연동', tone: 'warning' };
  if (link.status !== '연결됨') return { label: link.status, tone: 'danger', error: link.lastError };
  if (!link.lastError) return { label: '연결됨', tone: 'success' };
  return { label: AUTH_ERROR.test(link.lastError) ? '인증 오류' : '수집 오류', tone: 'danger', error: link.lastError };
}
