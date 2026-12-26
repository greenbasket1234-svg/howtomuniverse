import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { useAuth } from '../context/AuthContext';
import { loadHubMe, type HubMe } from '../control/hubApi';
import { gbLaunchTarget, studioLaunchTarget, type StudioLaunch } from '../control/studioLaunch';
import { GB_ADMIN_URL } from '../data/universeMenu';

type Service = 'studio' | 'gb';
const SERVICE_TEXT: Record<Service, { name: string; unit: string }> = {
  studio: { name: '콘텐츠 제작소', unit: '콘텐츠 제작소' },
  gb: { name: '그린바스켓 관리자', unit: '그린바스켓' },
};

/**
 * 유니버스 안의 다른 서비스 링크가 거쳐 가는 화면입니다.
 * - /go/studio?next=/경로: 콘텐츠 제작소
 * - /go/gb: 그린바스켓 관리자
 * 권한 있는 팀원은 각 서비스의 '유니버스 계정으로 로그인' 흐름으로 보내 다시 로그인하지 않게 합니다.
 */
export function ServiceLaunchPage({ service }: { service: Service }) {
  const { user } = useAuth();
  const [denied, setDenied] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !user) return;
    started.current = true;
    const isAdvertiser = Boolean(user.isAdvertiserAccount);
    const pick = (me: HubMe | null): StudioLaunch => service === 'gb'
      ? gbLaunchTarget(me, { isOwner: Boolean(user.isOwner), isAdvertiser }, GB_ADMIN_URL)
      : studioLaunchTarget(me, !isAdvertiser, new URLSearchParams(window.location.search).get('next') || '/');
    const go = (me: HubMe | null) => {
      const target = pick(me);
      if (target.kind === 'denied') setDenied(true);
      else window.location.replace(target.url);
    };
    if (isAdvertiser) { go(null); return; }
    loadHubMe().then(go).catch(() => go(null));
  }, [user, service]);
  const text = SERVICE_TEXT[service];
  return (
    <AuthLayout>
      <div style={{ display: 'grid', gap: 12, textAlign: 'center' }}>
        {denied
          ? <>
            <h2 style={{ margin: 0, fontSize: 18 }}>{text.name} 사용 권한이 없어요</h2>
            <p style={{ margin: 0, color: '#6b7280', fontSize: 13 }}>관리자에게 설정 &gt; 조직·사업 권한에서 '{text.unit}'을(를) 켜 달라고 요청해 주세요.</p>
            <Link to="/home" className="btn secondary">유니버스 홈으로</Link>
          </>
          : <>
            <h2 style={{ margin: 0, fontSize: 18 }}>{text.name}(으)로 이동하고 있어요</h2>
            <p style={{ margin: 0, color: '#6b7280', fontSize: 13 }}>잠시만 기다려 주세요.</p>
          </>}
      </div>
    </AuthLayout>
  );
}

export function StudioLaunchPage() { return <ServiceLaunchPage service="studio"/>; }
export function GbLaunchPage() { return <ServiceLaunchPage service="gb"/>; }
