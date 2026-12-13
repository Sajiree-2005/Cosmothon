import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import Icon from '@/components/Icon';
import Magnetic from '@/components/Magnetic';
import { useT, type Key } from '@/i18n';
import { useSettings, resolveTheme, resolveQuality, reducedMotion } from '@/app/settings';
import { useGo } from '@/app/nav';
import { createSky, type SkyController } from '@/gl/sky';
import { supportsWebGL2 } from '@/gl/util';

const CH: { n: number; k: Key; t: Key; d: Key }[] = [
  { n: 1, k: 'ch1.k', t: 'ch1.t', d: 'ch1.d' }, { n: 2, k: 'ch2.k', t: 'ch2.t', d: 'ch2.d' }, { n: 3, k: 'ch3.k', t: 'ch3.t', d: 'ch3.d' },
  { n: 4, k: 'ch4.k', t: 'ch4.t', d: 'ch4.d' }, { n: 5, k: 'ch5.k', t: 'ch5.t', d: 'ch5.d' },
];
const words = (s: string) => s.split(' ').map((w, i) => <span key={i} className="w" style={{ '--i': i } as React.CSSProperties}><span>{w}&nbsp;</span></span>);

export default function Home() {
  const t = useT(); const go = useGo(); const s = useSettings();
  const canvas = useRef<HTMLCanvasElement>(null); const hud = useRef<HTMLDivElement>(null); const secs = useRef<(HTMLElement | null)[]>([]);
  const [fallback, setFallback] = useState(false);
  const theme = resolveTheme(s.theme);

  useEffect(() => {
    const q = resolveQuality(s.quality);
    if (q === 'off' || !supportsWebGL2()) { setFallback(true); return; }
    let sky: SkyController;
    try { sky = createSky(canvas.current!, q); } catch (e) { console.warn("[sky] disabled:", e); setFallback(true); return; }
    const calm = reducedMotion(s.motion);
    sky.setMotion(!calm); sky.setTheme(theme === 'light');
    let tx = .5, ty = .5, lx = .5, ly = .5, lastMove = -1e9, raf = 0, ch = 0, dirty = true, alive = true;
    const onMove = (e: PointerEvent) => { tx = e.clientX / innerWidth; ty = 1 - e.clientY / innerHeight; lastMove = performance.now(); dirty = true; };
    const onResize = () => { sky.resize(); dirty = true; };
    const ro = new ResizeObserver(onResize); ro.observe(canvas.current!);
    addEventListener('pointermove', onMove, { passive: true }); addEventListener('scroll', () => { dirty = true; }, { passive: true });
    const chapter = () => {
      const mid = innerHeight / 2; let c = 0;
      secs.current.forEach((el, i) => { if (!el) return; const r = el.getBoundingClientRect(); if (r.top <= mid + 1) c = i + Math.min(1, Math.max(0, (mid - r.top) / Math.max(r.height, 1))); });
      return c;
    };
    const loop = (now: number) => {
      if (!alive) return; raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (calm && !dirty) return;
      const idle = now - lastMove > 2600;
      if (idle) { tx = .5 + .26 * Math.sin(now / 2600); ty = .52 + .16 * Math.sin(now / 3700 + 1); }
      lx += (tx - lx) * .12; ly += (ty - ly) * .12; ch = chapter();
      sky.setChapter(ch); sky.setLens(lx, ly); sky.render(); dirty = calm ? false : true;
      if (hud.current) { hud.current.style.transform = `translate(${lx * innerWidth}px, ${(1 - ly) * innerHeight}px)`; hud.current.style.opacity = String(Math.max(0, 1 - Math.max(0, ch - .9) / .4)); hud.current.style.setProperty('--r', `${sky.lensR * innerHeight}px`); }
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('pointermove', onMove); sky.destroy(); };
  }, [s.quality, s.motion, theme]);

  return (
    <div className="home" data-theme-sky={theme}>
      {fallback ? <div className="home__static" aria-hidden /> : <canvas ref={canvas} className="home__sky" aria-hidden />}
      <div ref={hud} className="lenshud" aria-hidden><span className="lenshud__in mono">{t('leg.cleaned')}</span><span className="lenshud__out mono">raw sensor</span></div>

      <section ref={(el) => { secs.current[0] = el; }} className="hero wrap">
        <p className="mono hero__kick"><span className="dot dot--ok" /> {t('hero.kicker')}</p>
        <h1 className="hero__h" aria-label={`${t('hero.l1')} ${t('hero.l2')} ${t('hero.l3')} ${t('hero.l4')}`}>
          <span className="hero__line" aria-hidden>{words(`${t('hero.l1')} ${t('hero.l2')}`)}</span>
          <span className="hero__line em" aria-hidden>{words(`${t('hero.l3')} ${t('hero.l4')}`)}</span>
        </h1>
        <div className="hero__row">
          <p className="hero__sub">{t('hero.sub')}</p>
          <div className="hero__cta">
            <Magnetic><a className="btn btn--primary" href="/studio" onClick={(e) => { e.preventDefault(); go('/studio'); }}>{t('hero.cta')}<Icon name="arrow" size={18} className="arrow" /></a></Magnetic>
            <a className="btn" href="/studio?sample=single" onClick={(e) => { e.preventDefault(); go('/studio?sample=single'); }}><Icon name="star" size={16} />{t('hero.sample')}</a>
          </div>
        </div>
        <p className="hero__hint mono"><span>{t('hero.hint')}</span><span className="hero__scroll">{t('hero.scroll')} <Icon name="arrow" size={14} className="down" /></span></p>
      </section>

      {CH.map((c, i) => (
        <section key={c.n} ref={(el) => { secs.current[i + 1] = el; }} className={`chap ${c.n % 2 ? '' : 'chap--r'}`} aria-labelledby={`ch${c.n}`}>
          <div className="wrap chap__stick">
            <div className="chap__card panel marks">
              <p className="mono chap__k">{t(c.k)}</p>
              <h2 id={`ch${c.n}`}>{t(c.t)}</h2>
              <p>{t(c.d)}</p>
              {c.n === 2 && <p className="legend"><i style={{ background: 'oklch(.7 .2 27)' }} />hot pixel <i style={{ background: 'oklch(.82 .17 152)' }} />repaired</p>}
              {c.n === 5 && (<><p className="legend"><i style={{ background: 'oklch(.82 .17 152)' }} />{t('leg.measured')} <i style={{ background: 'oklch(.72 .14 255)' }} />{t('leg.cleaned')} <i style={{ background: 'oklch(.7 .19 27)' }} />{t('leg.repaired')} <i style={{ background: 'oklch(.87 .15 95)' }} />{t('leg.uncertain')}</p>
                <Link className="btn btn--sm" to="/lab" style={{ marginTop: '1rem' }}>{t('ch5.cta')}<Icon name="arrow" size={16} className="arrow" /></Link></>)}
            </div>
          </div>
        </section>
      ))}

      <section ref={(el) => { secs.current[6] = el; }} className="cta wrap">
        <h2 className="cta__h">{t('ch6.t')}</h2><p className="cta__d">{t('ch6.d')}</p>
        <Magnetic><a className="btn btn--primary" href="/studio" onClick={(e) => { e.preventDefault(); go('/studio'); }}>{t('hero.cta')}<Icon name="arrow" size={18} className="arrow" /></a></Magnetic>
      </section>
    </div>
  );
}
