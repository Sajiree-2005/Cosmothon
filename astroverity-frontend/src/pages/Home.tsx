import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { motion, useInView, useMotionValueEvent, useScroll } from 'motion/react';
import Icon, { type IconName } from '@/components/Icon';
import Reveal from '@/components/Reveal';
import TiltCard from '@/components/TiltCard';
import BeforeAfter from '@/components/BeforeAfter';
import { useT, type Key } from '@/i18n';
import { sceneState } from '@/three/sceneState';
import { useSettings } from '@/app/settings';
import { MockApi } from '@/api/mock';
import { DEFAULT_OPTIONS } from '@/api/types';
import { makeSampleFile } from '@/engine/sample';
import { sleep } from '@/lib/utils';

interface Show { before: string; after: string; w: number; h: number; real: boolean }
function useShowcase(active: boolean) {
  const [s, setS] = useState<Show | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    let urls: string[] = [];
    (async () => {
      try {
        const head = await fetch('/showcase/after.png', { method: 'HEAD' });
        if (head.ok && (head.headers.get('content-type') ?? '').startsWith('image')) {
          const im = new Image(); im.src = '/showcase/after.png'; await im.decode();
          return setS({ before: '/showcase/before.png', after: '/showcase/after.png', w: im.naturalWidth, h: im.naturalHeight, real: true });
        }
      } catch { /* fall through to demo */ }
      try {
        const api = new MockApi();
        const { id } = await api.createJob([makeSampleFile(7)], 'single', { ...DEFAULT_OPTIONS, removeTrails: false });
        for (let i = 0; i < 400; i++) {
          await sleep(200);
          const st = await api.getJob(id);
          if (st.status === 'done' && st.result) { urls = [st.result.beforeUrl, st.result.afterUrl]; return setS({ before: st.result.beforeUrl, after: st.result.afterUrl, w: st.result.width, h: st.result.height, real: false }); }
          if (st.status === 'failed') return;
        }
      } catch { /* showcase is optional */ }
    })();
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [active]);
  return s;
}

const STEPS: { icon: IconName; t: Key; d: Key }[] = [
  { icon: 'upload', t: 'step1.t', d: 'step1.d' }, { icon: 'wand', t: 'step2.t', d: 'step2.d' }, { icon: 'shield', t: 'step3.t', d: 'step3.d' },
];
const TRUST: { icon: IconName; t: Key; d: Key }[] = [
  { icon: 'sliders', t: 'trust.f1.t', d: 'trust.f1.d' }, { icon: 'activity', t: 'trust.f2.t', d: 'trust.f2.d' }, { icon: 'shield', t: 'trust.f3.t', d: 'trust.f3.d' }, { icon: 'eye', t: 'trust.f4.t', d: 'trust.f4.d' },
];

export default function Home() {
  const t = useT(); const set = useSettings((s) => s.set);
  const showRef = useRef<HTMLDivElement>(null); const inView = useInView(showRef, { margin: '300px', once: true });
  const show = useShowcase(inView);
  const { scrollYProgress } = useScroll();
  useEffect(() => { sceneState.mode = 'hero'; sceneState.cleanTarget = 0; sceneState.clean = 0; sceneState.progress = 0; document.title = 'AstroVerity · clean the night sky, keep it true'; return () => { sceneState.scroll = 0; }; }, []);
  useMotionValueEvent(scrollYProgress, 'change', (v) => { sceneState.scroll = v; sceneState.mode = v < 0.1 ? 'hero' : 'calm'; });
  const labels = { before: t('res.before'), after: t('res.after'), zoomIn: t('res.zoomIn'), zoomOut: t('res.zoomOut'), reset: t('res.reset'), fullscreen: t('res.fullscreen'), hold: t('res.hold') };
  return (
    <div className="mx-auto w-[min(100%-1.5rem,72rem)]">
      <section className="flex min-h-[calc(100dvh-6rem)] flex-col justify-center py-10">
        <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="chip mb-5 w-fit"><Icon name="star" size={14} className="text-accent" />{t('hero.kicker')}</motion.p>
        <motion.h1 initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.8, ease: [0.22, 1, 0.36, 1] }} className="h-display text-[clamp(2.6rem,8vw,6rem)] font-bold">
          {t('hero.title1')}<br /><span className="grad-text">{t('hero.title2')}</span>
        </motion.h1>
        <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, duration: 0.8 }} className="mt-6 max-w-2xl text-lg text-muted sm:text-xl">{t('hero.sub')}</motion.p>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55, duration: 0.8 }} className="mt-9 flex flex-wrap gap-3">
          <Link to="/studio" className="btn btn-primary text-lg"><Icon name="wand" />{t('hero.cta')}</Link>
          <Link to="/verify" className="btn btn-ghost text-lg"><Icon name="shield" />{t('hero.cta2')}</Link>
          <Link to="/studio?sample=1" className="btn btn-ghost text-lg"><Icon name="star" />{t('hero.sample')}</Link>
        </motion.div>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2 }} className="mt-10 flex items-center gap-2 text-sm text-muted"><Icon name="split" size={18} className="text-brand" />{t('hero.drag')}</motion.p>
      </section>

      <section className="py-16" aria-labelledby="steps">
        <Reveal><h2 id="steps" className="h-display text-3xl font-bold sm:text-4xl">{t('steps.title')}</h2><p className="mt-2 text-muted">{t('steps.sub')}</p></Reveal>
        <div className="mt-8 grid gap-5 md:grid-cols-3" style={{ perspective: 1200 }}>
          {STEPS.map((s, i) => (
            <Reveal key={s.t} delay={i * 0.12}>
              <TiltCard className="h-full p-6"><div className="mb-4 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand/25 to-brand2/25 text-brand"><Icon name={s.icon} size={26} /></span><span className="h-display text-4xl font-bold text-muted/40">{i + 1}</span></div><h3 className="text-xl font-bold">{t(s.t)}</h3><p className="mt-2 text-muted">{t(s.d)}</p></TiltCard>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="py-16" aria-labelledby="show" ref={showRef}>
        <Reveal><h2 id="show" className="h-display text-3xl font-bold sm:text-4xl">{t('show.title')}</h2>
          <p className="mt-2 text-muted">{show ? (show.real ? t('show.real') : t('show.demo')) : '…'}</p></Reveal>
        <div className="mt-6">
          {show ? <Reveal><BeforeAfter before={show.before} after={show.after} width={show.w} height={show.h} labels={labels} /></Reveal> : <div className="skeleton aspect-[16/10] w-full" aria-busy />}
        </div>
      </section>

      <section className="py-16" aria-labelledby="trust">
        <Reveal><h2 id="trust" className="h-display text-3xl font-bold sm:text-4xl">{t('trust.title')}</h2><p className="mt-2 text-muted">{t('trust.sub')}</p></Reveal>
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {TRUST.map((f, i) => (
            <Reveal key={f.t} delay={(i % 2) * 0.1}><div className="glass flex h-full gap-4 p-6"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/5 text-brand2"><Icon name={f.icon} size={24} /></span><div><h3 className="text-lg font-bold">{t(f.t)}</h3><p className="mt-1 text-muted">{t(f.d)}</p></div></div></Reveal>
          ))}
        </div>
        <Reveal className="mt-6"><Link to="/verify" className="btn btn-ghost">{t('hero.cta2')} <Icon name="arrow" size={18} /></Link></Reveal>
      </section>

      <section className="py-16" aria-labelledby="aud">
        <Reveal><h2 id="aud" className="h-display text-3xl font-bold sm:text-4xl">{t('aud.title')}</h2></Reveal>
        <div className="mt-8 grid gap-5 md:grid-cols-3" style={{ perspective: 1200 }}>
          {([['kid', 'aud.kid', 'aud.kid.d', 'star'], ['explorer', 'aud.hobby', 'aud.hobby.d', 'camera'], ['expert', 'aud.pro', 'aud.pro.d', 'flask']] as const).map(([g, a, b, ic], i) => (
            <Reveal key={g} delay={i * 0.1}>
              <Link to="/studio" onClick={() => set('guide', g)} className="block h-full"><TiltCard className="h-full p-6"><Icon name={ic as IconName} size={30} className="text-accent" /><h3 className="mt-4 text-xl font-bold">{t(a)}</h3><p className="mt-2 text-muted">{t(b)}</p></TiltCard></Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="py-16">
        <Reveal><div className="glass relative overflow-hidden p-8 text-center sm:p-14">
          <h2 className="h-display text-3xl font-bold sm:text-5xl">{t('cta.title')}</h2><p className="mx-auto mt-3 max-w-xl text-lg text-muted">{t('cta.sub')}</p>
          <Link to="/studio" className="btn btn-primary mt-8 text-lg"><Icon name="wand" />{t('hero.cta')}</Link>
        </div></Reveal>
      </section>
    </div>
  );
}
