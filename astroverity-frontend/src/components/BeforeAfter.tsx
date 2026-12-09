import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPE } from 'react';
import Icon from './Icon';
import { clamp } from '@/lib/utils';

interface Props { before: string; after: string; width: number; height: number; labels: { before: string; after: string; zoomIn: string; zoomOut: string; reset: string; fullscreen: string; hold: string }; overlay?: { url: string; opacity: number } }

export default function BeforeAfter({ before, after, width, height, labels, overlay }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(50);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [blink, setBlink] = useState(false);
  const mode = useRef<'slide' | 'pan' | null>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const last = useRef({ x: 0, y: 0, d: 0 });

  const bound = useCallback((s: number, x: number, y: number) => {
    const r = box.current!.getBoundingClientRect();
    return { s, x: clamp(x, r.width - r.width * s, 0), y: clamp(y, r.height - r.height * s, 0) };
  }, []);
  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    setView((v) => { const s = clamp(v.s * factor, 1, 14); const k = s / v.s; return bound(s, cx - (cx - v.x) * k, cy - (cy - v.y) * k); });
  }, [bound]);

  useEffect(() => {
    const el = box.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const down = (e: RPE<HTMLDivElement>) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const onHandle = (e.target as HTMLElement).closest('[data-handle]');
    if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; last.current.d = Math.hypot(a.x - b.x, a.y - b.y); mode.current = null; return; }
    mode.current = onHandle || view.s === 1 ? 'slide' : 'pan';
    last.current.x = e.clientX; last.current.y = e.clientY;
    if (mode.current === 'slide') slideTo(e.clientX);
  };
  const slideTo = (cx: number) => { const r = box.current!.getBoundingClientRect(); setPos(clamp(((cx - r.left) / r.width) * 100, 0, 100)); };
  const move = (e: RPE<HTMLDivElement>) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = box.current!.getBoundingClientRect();
      if (last.current.d) zoomAt(d / last.current.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      last.current.d = d; return;
    }
    if (mode.current === 'slide') slideTo(e.clientX);
    else if (mode.current === 'pan') {
      const dx = e.clientX - last.current.x, dy = e.clientY - last.current.y;
      last.current.x = e.clientX; last.current.y = e.clientY;
      setView((v) => bound(v.s, v.x + dx, v.y + dy));
    }
  };
  const up = (e: RPE<HTMLDivElement>) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) last.current.d = 0; if (!pts.current.size) mode.current = null; };
  const center = () => { const r = box.current!.getBoundingClientRect(); return [r.width / 2, r.height / 2] as const; };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === 'ArrowLeft') { setPos((p) => clamp(p - step, 0, 100)); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { setPos((p) => clamp(p + step, 0, 100)); e.preventDefault(); }
    else if (e.key === 'Home') setPos(0); else if (e.key === 'End') setPos(100);
    else if (e.key === '+' || e.key === '=') zoomAt(1.4, ...center()); else if (e.key === '-') zoomAt(1 / 1.4, ...center());
    else if (e.key === '0') setView({ s: 1, x: 0, y: 0 });
  };
  const eff = blink ? 100 : pos;
  const tf = { transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, transformOrigin: '0 0' } as const;
  const img = 'absolute inset-0 h-full w-full select-none object-fill';
  const fullscreen = () => { const el = box.current?.parentElement; if (document.fullscreenElement) void document.exitFullscreen(); else void el?.requestFullscreen?.(); };

  return (
    <div className="glass overflow-hidden p-2 sm:p-3">
      <div ref={box} className="relative mx-auto max-h-[78dvh] touch-none select-none overflow-hidden rounded-xl bg-black" style={{ aspectRatio: `${width} / ${height}`, cursor: view.s > 1 ? 'grab' : 'ew-resize' }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} tabIndex={0} role="group" aria-label={`${labels.before} / ${labels.after}`}>
        <div className="absolute inset-0" style={tf}>
          <img src={after} alt={labels.after} className={img} draggable={false} />
          {overlay && <img src={overlay.url} alt="" className={img} style={{ opacity: overlay.opacity, mixBlendMode: 'normal' }} draggable={false} />}
        </div>
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - eff}% 0 0)` }}>
          <div className="absolute inset-0" style={tf}><img src={before} alt={labels.before} className={img} draggable={false} /></div>
        </div>
        <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white backdrop-blur">{labels.before}</span>
        <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white backdrop-blur">{labels.after}</span>
        <div data-handle className="absolute inset-y-0 z-10 w-10 -translate-x-1/2 cursor-ew-resize" style={{ left: `${eff}%` }} role="slider" tabIndex={0} aria-label="Before and after position" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(eff)}>
          <div className="mx-auto h-full w-0.5 bg-white/90 shadow-[0_0_14px_rgba(110,231,249,.9)]" />
          <div className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/70 bg-black/55 text-white backdrop-blur"><Icon name="split" size={22} /></div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button className="btn btn-ghost !min-h-10 !px-3" onClick={() => zoomAt(1.5, ...center())} aria-label={labels.zoomIn} title={labels.zoomIn}><Icon name="zoomin" /></button>
          <button className="btn btn-ghost !min-h-10 !px-3" onClick={() => zoomAt(1 / 1.5, ...center())} aria-label={labels.zoomOut} title={labels.zoomOut}><Icon name="zoomout" /></button>
          <button className="btn btn-ghost !min-h-10 !px-3" onClick={() => setView({ s: 1, x: 0, y: 0 })} aria-label={labels.reset} title={labels.reset}><Icon name="refresh" /></button>
          <button className="btn btn-ghost !min-h-10 !px-3" onClick={fullscreen} aria-label={labels.fullscreen} title={labels.fullscreen}><Icon name="maximize" /></button>
        </div>
        <button className="btn btn-ghost !min-h-10 text-sm" onPointerDown={() => setBlink(true)} onPointerUp={() => setBlink(false)} onPointerLeave={() => setBlink(false)} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') setBlink(true); }} onKeyUp={() => setBlink(false)}><Icon name="eye" size={18} />{labels.hold}</button>
      </div>
    </div>
  );
}
