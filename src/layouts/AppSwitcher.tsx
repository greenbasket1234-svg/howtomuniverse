import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { CONTENT_STUDIO_URL } from '../data/universeMenu';

/**
 * 상단 바 왼쪽의 "HOWTOM ▾" 앱 전환 메뉴입니다.
 * 콘텐츠 제작소(Studio)에 있는 것과 같은 모양으로, 유니버스 ↔ 콘텐츠 제작소를 오갑니다.
 * 콘텐츠 제작소 주소는 사이드바 링크와 같은 CONTENT_STUDIO_URL(VITE_CONTENT_STUDIO_URL)을 씁니다.
 */
export function AppSwitcher() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  return (
    <div className="hx-app-switcher" ref={rootRef}>
      <button
        type="button"
        className="hx-app-switcher-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        HOWTOM <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="hx-app-switcher-menu" role="menu">
          <span className="hx-app-switcher-item is-active" role="menuitemradio" aria-checked="true">
            <span className="hx-app-switcher-dot" aria-hidden="true" /> 유니버스
          </span>
          <a className="hx-app-switcher-item" role="menuitemradio" aria-checked="false" href={CONTENT_STUDIO_URL}>
            <span className="hx-app-switcher-dot" aria-hidden="true" /> 콘텐츠 제작소
          </a>
        </div>
      )}
    </div>
  );
}
