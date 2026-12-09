import { useEffect, useRef, useState } from 'react';
import PageHead from '@/components/PageHead';
import Accordion from '@/components/Accordion';
import Seg from '@/components/Seg';
import Reveal from '@/components/Reveal';
import TiltCard from '@/components/TiltCard';
import Icon, { type IconName } from '@/components/Icon';
import { CONCEPTS, GLOSSARY, FAQ } from '@/content/stages';
import { useSettings, type Guide } from '@/app/settings';
import { useT } from '@/i18n';
import { drawStack } from '@/lib/noiseSim';

function StackDemo() {
  const ref = useRef<HTMLCanvasElement>(null); const [k, setK] = useState(1);
  useEffect(() => { if (ref.current) drawStack(ref.current, k); }, [k]);
  return (
    <div className="glass p-5 sm:p-7">
      <h2 className="text-2xl font-bold">Try it: stack frames, watch the noise melt</h2>
      <p className="mt-1 text-muted">Move the slider. Each extra photo of the same sky makes the grain smaller by the square root of the number of photos.</p>
      <canvas ref={ref} role="img" aria-label={`Simulated night sky averaged over ${k} frames`} className="mt-4 w-full rounded-xl bg-black" style={{ imageRendering: 'pixelated', aspectRatio: '320 / 200' }} />
      <div className="mt-4 flex items-center gap-4">
        <label htmlFor="k" className="shrink-0 font-semibold">Photos: <span className="tabular-nums">{k}</span></label>
        <input id="k" type="range" min={1} max={64} value={k} onChange={(e) => setK(Number(e.target.value))} className="h-3 w-full accent-[var(--brand)]" aria-valuetext={`${k} photos, noise ${(100 / Math.sqrt(k)).toFixed(0)} percent`} />
      </div>
      <p className="mt-2 text-sm text-muted">Noise level: <b className="text-ink">{(100 / Math.sqrt(k)).toFixed(0)}%</b> of a single photo. AstroVerity’s AI aims to give a single frame the cleanliness of many.</p>
    </div>
  );
}
const TIPS = ['Use a tripod and a self-timer so stars stay sharp.', 'Turn off beauty filters and “night mode” sharpening if you can; they invent detail.', 'Take 10–40 photos of the same sky and add them together with Stack mode.', 'Shoot RAW/DNG or FITS when possible. JPG already has noise reduction baked in.', 'Take a few photos with the lens covered (darks) at the same settings for better calibration.'];

export default function Learn() {
  const t = useT(); const guide = useSettings((s) => s.guide); const set = useSettings((s) => s.set);
  useEffect(() => { document.title = 'Learn · AstroVerity'; }, []);
  return (
    <>
      <PageHead title={t('learn.title')} sub={t('learn.sub')}>
        <div className="mt-5"><Seg<Guide> label={t('set.guide')} value={guide} onChange={(v) => set('guide', v)} options={[{ id: 'kid', label: t('set.guide.kid') }, { id: 'explorer', label: t('set.guide.explorer') }, { id: 'expert', label: t('set.guide.expert') }]} /></div>
      </PageHead>
      <div className="mx-auto w-[min(100%-1.5rem,72rem)] space-y-14 pb-8">
        <Reveal><StackDemo /></Reveal>
        <section aria-label="Concepts" className="grid gap-5 md:grid-cols-2" style={{ perspective: 1200 }}>
          {CONCEPTS.map((c, i) => (
            <Reveal key={c.id} delay={(i % 2) * 0.08}><TiltCard className="h-full p-6" max={5}><span className="mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-brand/25 to-brand2/25 text-brand"><Icon name={c.icon as IconName} size={22} /></span>
              <h3 className="text-xl font-bold">{c.title}</h3><p className="mt-2 leading-relaxed text-muted">{c[guide]}</p></TiltCard></Reveal>
          ))}
        </section>
        <section><h2 className="mb-4 text-2xl font-bold">Words you will meet</h2><Accordion items={GLOSSARY} /></section>
        <section className="glass p-6"><h2 className="text-2xl font-bold">Tips for phone and DSLR photos</h2><ul className="mt-3 space-y-2 text-muted">{TIPS.map((x) => <li key={x} className="flex gap-3"><Icon name="check" size={20} className="mt-0.5 shrink-0 text-good" />{x}</li>)}</ul></section>
        <section><h2 className="mb-4 text-2xl font-bold">Questions</h2><Accordion items={FAQ} /></section>
      </div>
    </>
  );
}
