import { CONTENT_STUDIO_URL } from '../data/universeMenu';
import type { HubMe } from './hubApi';

/** 콘텐츠제작소 안의 경로만 받습니다(다른 사이트 주소, //, \ 로 시작하는 값은 '/'로 바꿈). */
export function safeStudioNext(raw: string | null | undefined): string {
  const v = String(raw || '').trim();
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\') || /[\r\n]/.test(v)) return '/';
  return v.slice(0, 1000);
}

export type StudioLaunch = { kind: 'go'; url: string } | { kind: 'denied' };

/**
 * 유니버스에서 콘텐츠제작소로 갈 때 어디로 보낼지 정합니다.
 * - 허브가 준비됐고 제작소 권한이 있는 팀원: 제작소 /sso/start 로 보내 유니버스 로그인을 넘겨받게 합니다.
 * - 허브가 준비됐는데 제작소 권한이 없는 팀원: 막습니다.
 * - 광고주이거나 허브가 아직 준비 전: 예전처럼 제작소 주소로 바로 갑니다(제작소에서 따로 로그인).
 */
export function studioLaunchTarget(me: HubMe | null, isStaff: boolean, next: string): StudioLaunch {
  const path = safeStudioNext(next);
  const direct = { kind: 'go' as const, url: path === '/' ? `${CONTENT_STUDIO_URL}/` : `${CONTENT_STUDIO_URL}${path}` };
  if (!isStaff || !me || !me.ready) return direct;
  const studio = me.units.find(u => u.code === 'studio');
  if (!studio) return { kind: 'denied' };
  if (!studio.launchUrl) return direct;
  return { kind: 'go', url: `${studio.launchUrl}?next=${encodeURIComponent(path)}` };
}
