import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Icon from './Icon';
import { getStudio, type ViewMode } from '@/gl/studio';
import { useStudio } from '@/app/studio';
import { useT } from '@/i18n';
import { clamp } from '@/lib/utils';

interface Hud { x: number; y: number; before?: number[]; after?: number[]; cls?: string; unc?: number; u8: boolean }
const CLS = ['measured', 'cleaned', 'repaired', 'uncertain'] as const;
const PAL: [number, number, number][] = [[77, 230, 128], [97, 153, 255], [255, 97, 82], [255, 217, 71]];
const nearest = (r: number, g: number, b: number) => { let best = 0, bd = 1e9; PAL.forEach((p, i) => { const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2; if (d < bd) { bd = d; best = i; } }); return best; };

export default function StageViewer({ children }: { children?: ReactNode }) {
  const t = useT(); const host = useRef<HTMLDivElement>(null); const g = getStudio();
  const phase = useStudio((s) => s.phase); const mode0 = useStudio((s) => s.mode);
  const [view, setView] = useState<ViewMode>('single-A'); const [split, setSplit] = useState(0.5); const [zoom, setZoom] = useState(100); const [hud, setHud] = useState<Hud | null>(null);
  const [fail, setFail] = useState(!g.supported); const pts = useRef(new Map<number, { x: number; y: number }>()); const drag = useRef<'pan' | 'split' | null>(null); const last = useRef({ x: 0, y: 0, d: 0, moved: false });
  const done = phase === 'done'; const has = phase !== 'empty';

  useEffect(() => {
    if (!g.supported) return; const el = host.current!; g.canvas.className = 'viewer__canvas'; el.prepend(g.canvas);
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); g.resize(r.width, r.height); }); ro.observe(el);
    const r = el.getBoundingClientRect(); g.resize(r.width, r.height);
    g.onDraw = () => setZoom(Math.round(g.zoom * 100));
    const wheel = (e: WheelEvent) => { e.preventDefault(); const b = el.getBoundingClientRect(); g.zoomAt(Math.exp(-e.deltaY * 0.0017), e.clientX - b.left, e.clientY - b.top); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel); g.onDraw = undefined; g.canvas.remove(); };
  }, [g]);
  useEffect(() => { if (!fail) setFail(!g.supported); }, [fail, g]);
  useEffect(() => { const m: ViewMode = done ? view === 'single-A' ? 'compare' : view : 'single-A'; g.mode = m; g.split = split; g.draw(); }, [view, split, done, g]);
  useEffect(() => { if (done) setView('compare'); }, [done]);
  useEffect(() => { if (!done) { g.cross = null; setHud(null); } }, [done, g]);

  const probeAt = useCallback((cx: number, cy: number) => {
    if (!g.hasImage()) return; const [ix, iy] = g.toImage(cx, cy); const p = g.probe(ix, iy); if (!p) { setHud(null); return; }
    const u8 = p.scaleHint.a === 'u8'; const c = p.C; const cls = c ? (g.slots.C?.indexed ? Math.round((c[0] / 255) * 3) : nearest(c[0], c[1], c[2])) : undefined;
    setHud({ x: Math.floor(ix), y: Math.floor(iy), before: p.A, after: p.B, cls: cls !== undefined ? CLS[cls] : undefined, unc: p.D && g.slots.D?.indexed ? p.D[0] / 255 : undefined, u8 });
  }, [g]);
  const raf = useRef(0);
  const sched = (x: number, y: number) => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(() => probeAt(x, y)); };
  const rel = (e: React.PointerEvent) => { const b = host.current!.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top, w: b.width }; };

  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.vtool,.vsplit__grip,.vempty,.vhud')) return;
    host.current!.setPointerCapture(e.pointerId); const p = rel(e); pts.current.set(e.pointerId, { x: p.x, y: p.y }); last.current = { x: p.x, y: p.y, d: 0, moved: false };
    if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; last.current.d = Math.hypot(a.x - b.x, a.y - b.y); drag.current = null; return; }
    drag.current = 'pan';
  };
  const move = (e: React.PointerEvent) => {
    const p = rel(e);
    if (!pts.current.has(e.pointerId)) { if (e.pointerType === 'mouse' && done) sched(p.x, p.y); return; }
    pts.current.set(e.pointerId, { x: p.x, y: p.y });
    if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (last.current.d) g.zoomAt(d / last.current.d, (a.x + b.x) / 2, (a.y + b.y) / 2); last.current.d = d; return; }
    if (drag.current === 'pan') { const dx = p.x - last.current.x, dy = p.y - last.current.y; if (Math.abs(dx) + Math.abs(dy) > 2) last.current.moved = true; last.current.x = p.x; last.current.y = p.y; g.panBy(dx, dy); }
    if (e.pointerType === 'mouse' && done) sched(p.x, p.y);
  };
  const up = (e: React.PointerEvent) => {
    const p = rel(e); const wasTap = pts.current.size === 1 && !last.current.moved; pts.current.delete(e.pointerId); if (pts.current.size < 2) last.current.d = 0; if (!pts.current.size) drag.current = null;
    if (wasTap && done && e.pointerType !== 'mouse') { g.cross = [p.x, p.y]; g.draw(); probeAt(p.x, p.y); }
  };
  const splitDrag = (e: React.PointerEvent) => {
    e.stopPropagation(); const el = host.current!; (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { const b = el.getBoundingClientRect(); setSplit(clamp((ev.clientX - b.left) / b.width, 0.02, 0.98)); };
    const stop = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', stop);
  };
  const center = () => { const b = host.current!.getBoundingClientRect(); return [b.width / 2, b.height / 2] as const; };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') g.zoomAt(1.3, ...center()); else if (e.key === '-') g.zoomAt(1 / 1.3, ...center()); else if (e.key === '0' || e.key === 'f') { g.fit(); g.draw(); }
    else if (e.key === '1') { const c = center(); g.zoomAt(1 / g.zoom, c[0], c[1]); } else if (e.key.startsWith('Arrow') && !(e.target as HTMLElement).closest('.vsplit__grip')) { const s = 40; g.panBy(e.key === 'ArrowLeft' ? s : e.key === 'ArrowRight' ? -s : 0, e.key === 'ArrowUp' ? s : e.key === 'ArrowDown' ? -s : 0); }
  };
  const fmt = (v?: number[]) => (v ? v.slice(0, 3).map((x) => (hud?.u8 ? String(Math.round(x)) : x.toFixed(4))).join(' ') : '—');

  if (fail) return <div className="viewer viewer--fail"><p className="serif">WebGL2 is not available</p><p>{g.reason || 'The Studio needs a WebGL2-capable browser.'}</p></div>;
  return (
    <div ref={host} className={`viewer ${phase === 'running' ? 'viewer--busy' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} tabIndex={0} role="application" aria-label="Image viewer. Plus and minus zoom, arrows pan, 0 fits.">
      {has && (
        <div className="vchips"><span className="chip">{view === 'compare' ? t('view.compare') : view === 'trust' ? t('view.trust') : view === 'unc' ? t('view.unc') : done ? t('view.after') : 'RAW'}</span><span className="chip">{zoom}%</span></div>
      )}
      {done && view === 'compare' && (<>
        <span className="vlabel vlabel--l mono">{t('view.before')}</span><span className="vlabel vlabel--r mono">{t('view.after')}</span>
        <div className="vsplit" style={{ left: `${split * 100}%` }}><div className="vsplit__grip" role="slider" tabIndex={0} aria-label="Before and after" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split * 100)} onPointerDown={splitDrag}
          onKeyDown={(e) => { const st = e.shiftKey ? .1 : .02; if (e.key === 'ArrowLeft') { setSplit((v) => clamp(v - st, .02, .98)); e.preventDefault(); e.stopPropagation(); } else if (e.key === 'ArrowRight') { setSplit((v) => clamp(v + st, .02, .98)); e.preventDefault(); e.stopPropagation(); } }}><Icon name="split" size={18} /></div></div>
      </>)}
      {done && (
        <div className="vtool" role="toolbar" aria-label="View">
          <div className="seg" role="radiogroup" aria-label="View mode">{([['compare', t('view.compare')], ['trust', t('view.trust')], ['unc', t('view.unc')]] as [ViewMode, string][]).map(([m, l]) => (<button key={m} role="radio" aria-checked={view === m} onClick={() => setView(m)}>{l}</button>))}</div>
          <span className="vtool__sep" />
          <button className="btn btn--icon btn--sm" aria-label="Zoom out" onClick={() => g.zoomAt(1 / 1.4, ...center())}><Icon name="zoomout" size={16} /></button>
          <button className="btn btn--icon btn--sm" aria-label="Fit" onClick={() => { g.fit(); g.draw(); }}><Icon name="maximize" size={16} /></button>
          <button className="btn btn--icon btn--sm" aria-label="Zoom in" onClick={() => g.zoomAt(1.4, ...center())}><Icon name="zoomin" size={16} /></button>
        </div>
      )}
      {done && hud && (
        <div className="vhud mono" aria-live="off"><span>x {hud.x} y {hud.y}</span><span>{t('view.before')} {fmt(hud.before)}</span><span>{t('view.after')} {fmt(hud.after)}</span>{hud.cls && <span className={`cls cls--${hud.cls}`}>{hud.cls}</span>}{hud.unc !== undefined && <span>σ {hud.unc.toFixed(2)}</span>}</div>
      )}
      {phase === 'running' && <div className="vscan" aria-hidden />}
      {children}
    </div>
  );
}
