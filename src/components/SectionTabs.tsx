import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Lock } from 'lucide-react';

/** locked: 유료 플랜이 없어 잠긴 탭. 이름 옆에 자물쇠를 붙입니다(누르면 화면에 플랜 안내가 뜹니다). */
export type SectionTab = { label: string; to: string; end?: boolean; locked?: boolean };

export function SectionTabs({ tabs }: { tabs: SectionTab[] }) {
  const listRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  // 스마트폰처럼 탭이 한 줄에 다 안 들어갈 때: 지금 탭이 보이게 옆으로 맞추고,
  // 옆에 탭이 더 있으면 끝을 흐리게 표시합니다(has-more-left / has-more-right).
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const updateEdges = () => {
      const max = list.scrollWidth - list.clientWidth;
      list.classList.toggle('has-more-left', max > 1 && list.scrollLeft > 1);
      list.classList.toggle('has-more-right', max > 1 && list.scrollLeft < max - 1);
    };
    const active = list.querySelector<HTMLElement>('.section-tab.active');
    if (active && list.scrollWidth > list.clientWidth) {
      const a = active.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      const target = list.scrollLeft + (a.left - l.left) - (list.clientWidth - a.width) / 2;
      list.scrollLeft = Math.max(0, target);
    }
    updateEdges();
    list.addEventListener('scroll', updateEdges, { passive: true });
    window.addEventListener('resize', updateEdges);
    return () => {
      list.removeEventListener('scroll', updateEdges);
      window.removeEventListener('resize', updateEdges);
    };
  }, [pathname, tabs.length]);

  return (
    <div className="section-tabs" role="tablist" aria-label="하위 메뉴" ref={listRef}>
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) => `section-tab${isActive ? ' active' : ''}`}
        >
          {tab.label}
          {tab.locked && <Lock size={12} strokeWidth={2.2} aria-label="유료" style={{ marginLeft: 4, verticalAlign: '-1px', opacity: 0.7 }} />}
        </NavLink>
      ))}
    </div>
  );
}
