import { useEffect } from 'react';

const PREFIX = /^\(\d+\+?\)\s/;

/** 브라우저 탭 제목 앞에 확인할 일 수를 붙여요: "(3) HOWTOM HQ". 다른 화면이 제목을 바꿔도 다시 붙여요. */
export function titleWithBadge(title: string, count: number): string {
  const base = String(title || '').replace(PREFIX, '');
  if (!(count > 0)) return base;
  return `(${count > 99 ? '99+' : count}) ${base}`;
}

export function useTitleBadge(count: number) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const apply = () => {
      const next = titleWithBadge(document.title, count);
      if (next !== document.title) document.title = next;
    };
    apply();
    const el = document.querySelector('title');
    if (!el || typeof MutationObserver === 'undefined') return () => { document.title = titleWithBadge(document.title, 0); };
    const obs = new MutationObserver(() => apply());
    obs.observe(el, { childList: true, characterData: true, subtree: true });
    return () => { obs.disconnect(); document.title = titleWithBadge(document.title, 0); };
  }, [count]);
}
