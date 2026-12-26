import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { useAuth } from '../context/AuthContext';
import { loadHubMe } from '../control/hubApi';
import { studioLaunchTarget } from '../control/studioLaunch';

/**
 * 유니버스 안의 '콘텐츠 제작소' 링크가 모두 거쳐 가는 화면입니다(/go/studio?next=/경로).
 * 팀원은 제작소의 '유니버스 계정으로 로그인' 흐름(/sso/start)으로 보내 다시 로그인하지 않게 합니다.
 */
export function StudioLaunchPage() {
  const { user } = useAuth();
  const [denied, setDenied] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !user) return;
    started.current = true;
    const next = new URLSearchParams(window.location.search).get('next');
    const isStaff = !user.isAdvertiserAccount;
    const go = (me: Parameters<typeof studioLaunchTarget>[0]) => {
      const target = studioLaunchTarget(me, isStaff, next || '/');
      if (target.kind === 'denied') setDenied(true);
      else window.location.replace(target.url);
    };
    if (!isStaff) { go(null); return; }
    loadHubMe().then(go).catch(() => go(null));
  }, [user]);
  return (
    <AuthLayout>
      <div style={{ display: 'grid', gap: 12, textAlign: 'center' }}>
        {denied
          ? <>
            <h2 style={{ margin: 0, fontSize: 18 }}>콘텐츠 제작소 사용 권한이 없어요</h2>
            <p style={{ margin: 0, color: '#6b7280', fontSize: 13 }}>관리자에게 설정 &gt; 조직·사업 권한에서 '콘텐츠 제작소'를 켜 달라고 요청해 주세요.</p>
            <Link to="/home" className="btn secondary">유니버스 홈으로</Link>
          </>
          : <>
            <h2 style={{ margin: 0, fontSize: 18 }}>콘텐츠 제작소로 이동하고 있어요</h2>
            <p style={{ margin: 0, color: '#6b7280', fontSize: 13 }}>잠시만 기다려 주세요.</p>
          </>}
      </div>
    </AuthLayout>
  );
}
