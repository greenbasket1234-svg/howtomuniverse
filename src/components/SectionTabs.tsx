import { NavLink } from 'react-router-dom';
import { Lock } from 'lucide-react';

/** locked: 유료 플랜이 없어 잠긴 탭. 이름 옆에 자물쇠를 붙입니다(누르면 화면에 플랜 안내가 뜹니다). */
export type SectionTab = { label: string; to: string; end?: boolean; locked?: boolean };

export function SectionTabs({ tabs }: { tabs: SectionTab[] }) {
  return (
    <div className="section-tabs" role="tablist" aria-label="하위 메뉴">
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
