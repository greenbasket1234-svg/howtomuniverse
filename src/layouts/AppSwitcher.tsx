import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { activeUniverseGroup, CONTENT_STUDIO_URL, HQ_GROUP_KEY, HQ_NAME } from '../data/universeMenu';
import { useVisibleMenuGroups } from './useVisibleMenuGroups';
import { loadHubMe, type HubUnit } from '../control/hubApi';
import { useAuth } from '../context/AuthContext';

/**
 * 상단 바 왼쪽의 "HOWTOM ▾" 앱(사업) 전환 메뉴입니다.
 * - 허브(통합 로그인)가 준비되면: 내가 쓸 수 있는 사업 중 유니버스 로그인으로 넘어갈 수 있는 서비스(콘텐츠제작소,
 *   그린바스켓 관리자)만 보여 주고, 누르면 다시 로그인하지 않고 들어갑니다(설정 > 회사·팀원·권한 > 조직·사업 권한).
 * - HOWTOM HQ(회사 업무)는 같은 앱 안의 화면이라 새로 로그인하지 않고 바로 옮겨 갑니다. 회사 업무 메뉴를 볼 수 있는 직원에게만 보여요.
 * - 허브가 아직 준비되지 않았으면 예전처럼 콘텐츠 제작소 주소(CONTENT_STUDIO_URL)로 바로 갑니다.
 */
export function AppSwitcher() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const hqItems = useVisibleMenuGroups().find(g => g.key === HQ_GROUP_KEY)?.items ?? [];
  const inHq = hqItems.length > 0 && activeUniverseGroup(pathname) === HQ_GROUP_KEY;
  // HQ에서 처리를 기다리는 일(요청·안 읽은 채팅)이 있으면 유니버스에 있을 때도 알 수 있게 표시해요.
  const waiting = hqItems.reduce((sum, item) => sum + (parseInt(item.badge || '', 10) || 0), 0);
  const [open, setOpen] = useState(false);
  const [hub, setHub] = useState<{ ready: boolean; units: HubUnit[] } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user || user.isAdvertiserAccount) { setHub(null); return; }
    let alive = true;
    loadHubMe().then(r => { if (alive) setHub(r); }).catch(() => { if (alive) setHub(null); });
    return () => { alive = false; };
  }, [user]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // 직원: 허브가 준비됐으면 권한 있는 서비스만. 광고주 계정과 허브 준비 전에는 예전 링크 하나(콘텐츠 제작소는 자기 로그인 화면).
  const services = hub?.ready && !user?.isAdvertiserAccount
    ? hub.units
      // 콘텐츠제작소 유니버스 로그인이 아직 준비되지 않았으면(서버 비밀값 전) 예전처럼 그 주소로 바로 갑니다.
      .map(u => (u.code === 'studio' && !u.launchUrl && u.status === 'active' ? { ...u, launchUrl: CONTENT_STUDIO_URL } : u))
      .filter(u => u.code !== 'ad' && u.launchUrl).map(u => ({ key: u.code, label: u.name, href: u.launchUrl as string }))
    : [{ key: 'studio', label: '콘텐츠 제작소', href: CONTENT_STUDIO_URL }];

  return (
    <div className="hx-app-switcher" ref={rootRef}>
      <button
        type="button"
        className="hx-app-switcher-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        {inHq ? HQ_NAME : 'HOWTOM'}{!inHq && waiting > 0 && <span className="hx-app-switcher-alert" role="img" aria-label={`${HQ_NAME}에 확인할 일 ${waiting}건`} />} <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="hx-app-switcher-menu" role="menu">
          <Link className={`hx-app-switcher-item${inHq ? '' : ' is-active'}`} role="menuitemradio" aria-checked={!inHq} to="/home" onClick={() => setOpen(false)}>
            <span className="hx-app-switcher-dot" aria-hidden="true" /> 유니버스
          </Link>
          {hqItems.length > 0 && <Link className={`hx-app-switcher-item${inHq ? ' is-active' : ''}`} role="menuitemradio" aria-checked={inHq} to={hqItems[0].path} onClick={() => setOpen(false)}>
            <span className="hx-app-switcher-dot" aria-hidden="true" /> {HQ_NAME}
            {waiting > 0 && <em className="hx-sub-badge">{waiting}</em>}
          </Link>}
          {services.map(s => (
            <a key={s.key} className="hx-app-switcher-item" role="menuitemradio" aria-checked="false" href={s.href}>
              <span className="hx-app-switcher-dot" aria-hidden="true" /> {s.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
