import { useRef, type ReactNode } from 'react';

/** Pulls its child slightly toward the pointer. */
export default function Magnetic({ children, strength = 0.28 }: { children: ReactNode; strength?: number }) {
  const r = useRef<HTMLSpanElement>(null);
  const move = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || document.documentElement.dataset.motion === 'reduced') return;
    const b = r.current!.getBoundingClientRect();
    r.current!.style.transform = `translate(${(e.clientX - b.left - b.width / 2) * strength}px, ${(e.clientY - b.top - b.height / 2) * strength}px)`;
  };
  return <span ref={r} onPointerMove={move} onPointerLeave={() => { if (r.current) r.current.style.transform = ''; }} style={{ display: 'inline-block', transition: 'transform .35s var(--ease)' }}>{children}</span>;
}
