import { useCallback } from 'react';
import { useNavigate } from 'react-router';

/** Navigate with the native View Transitions API when available (and motion is allowed). */
export function useGo() {
  const nav = useNavigate();
  return useCallback((to: string) => {
    const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    const calm = document.documentElement.dataset.motion === 'reduced';
    if (d.startViewTransition && !calm) {
      let done = false; const go = () => { if (!done) { done = true; nav(to); } };
      d.startViewTransition(go); setTimeout(go, 700);   // never let a slow frame block navigation
    } else nav(to);
  }, [nav]);
}
