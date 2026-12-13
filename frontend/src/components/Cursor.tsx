import { useEffect, useRef } from 'react';
import { useSettings, reducedMotion } from '@/app/settings';

/** Trailing reticle for fine pointers. Never replaces the native cursor. */
export default function Cursor() {
  const on = useSettings((s) => s.cursor); const motion = useSettings((s) => s.motion);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on || reducedMotion(motion) || !matchMedia('(pointer: fine)').matches) return;
    const c = el.current!; let x = -100, y = -100, tx = x, ty = y, raf = 0;
    const move = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; c.classList.add('on'); c.classList.toggle('hot', !!(e.target as HTMLElement).closest('a,button,[role=button],input,label,summary')); };
    const leave = () => c.classList.remove('on');
    const loop = () => { x += (tx - x) * .22; y += (ty - y) * .22; c.style.transform = `translate(${x}px,${y}px)`; raf = requestAnimationFrame(loop); };
    window.addEventListener('pointermove', move, { passive: true }); document.addEventListener('pointerleave', leave); raf = requestAnimationFrame(loop);
    return () => { window.removeEventListener('pointermove', move); document.removeEventListener('pointerleave', leave); cancelAnimationFrame(raf); };
  }, [on, motion]);
  return <div ref={el} className="cursor" aria-hidden />;
}
