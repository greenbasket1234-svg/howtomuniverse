// 저장 버튼 공통 피드백: 화면 하단에 "저장되었습니다" 토스트를 잠깐 띄웁니다.
// React 상태나 CSS 파일에 의존하지 않도록 DOM에 직접 그립니다(어느 페이지에서든 한 줄로 호출 가능).
export type ToastTone = 'success' | 'error';

const CONTAINER_ID = 'howtom-save-toast-root';

function container(): HTMLElement {
  let root = document.getElementById(CONTAINER_ID);
  if (!root) {
    root = document.createElement('div');
    root.id = CONTAINER_ID;
    root.setAttribute('aria-live', 'polite');
    Object.assign(root.style, {
      position: 'fixed', left: '50%', bottom: '32px', transform: 'translateX(-50%)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px',
      zIndex: '10000', pointerEvents: 'none',
    } as Partial<CSSStyleDeclaration>);
    document.body.appendChild(root);
  }
  return root;
}

export function showToast(message: string, tone: ToastTone = 'success', durationMs = 2400) {
  if (typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  el.textContent = `${tone === 'error' ? '⚠ ' : '✓ '}${message}`;
  Object.assign(el.style, {
    padding: '10px 18px', borderRadius: '10px', fontSize: '14px', fontWeight: '600',
    color: '#fff', background: tone === 'error' ? '#dc2626' : '#16a34a',
    boxShadow: '0 8px 24px rgba(15,23,42,0.18)', opacity: '0', transform: 'translateY(8px)',
    transition: 'opacity .18s ease, transform .18s ease', maxWidth: '90vw',
  } as Partial<CSSStyleDeclaration>);
  container().appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translateY(0)'; });
  window.setTimeout(() => {
    el.style.opacity = '0'; el.style.transform = 'translateY(8px)';
    window.setTimeout(() => el.remove(), 220);
  }, tone === 'error' ? Math.max(durationMs, 3600) : durationMs);
}

export const toastSaved = (message = '저장되었습니다.') => showToast(message, 'success');
export const toastSaveError = (error?: unknown, fallback = '저장하지 못했습니다.') => {
  const detail = error instanceof Error && error.message ? ` (${error.message})` : '';
  showToast(`${fallback}${detail}`, 'error');
};

/** 동기·비동기 저장 함수를 실행하고 성공/실패 토스트를 띄웁니다. 성공 여부를 돌려줍니다. */
export async function runSave(fn: () => unknown | Promise<unknown>, successMessage = '저장되었습니다.'): Promise<boolean> {
  try {
    const result = await fn();
    if (result === false) { toastSaveError(); return false; }
    toastSaved(successMessage);
    return true;
  } catch (error) {
    toastSaveError(error);
    return false;
  }
}
