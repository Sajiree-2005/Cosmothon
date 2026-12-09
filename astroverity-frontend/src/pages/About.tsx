import PageHead from '@/components/PageHead';
import Reveal from '@/components/Reveal';
import { motion } from 'motion/react';
import { useT } from '@/i18n';

const FLOW = ['Light frames', 'Calibration audit', 'Registration', 'Noise model', 'AI denoise', 'Trails + glow', 'Trust report'];
const CREDITS = ['React, TypeScript, Vite', 'Tailwind CSS', 'three.js and React Three Fiber', 'Motion', 'Zustand, idb-keyval', 'PyTorch, NumPy, SciPy, scikit-image, OpenCV, Astropy (training + backend)', 'Ideas: Noise2Noise, NAFNet, Generalised Anscombe Transform'];
export default function About() {
  const t = useT();
  return (
    <>
      <PageHead title={t('about.title')} sub="Verifiable AI calibration and denoising for night-sky photos from phones, DSLRs, astro cameras and FITS files." />
      <div className="mx-auto w-[min(100%-1.5rem,72rem)] space-y-8 pb-8">
        <Reveal><section className="glass p-6"><h2 className="text-2xl font-bold">How the pipeline flows</h2>
          <div className="mt-6 overflow-x-auto pb-2"><svg viewBox="0 0 1100 120" className="min-w-[860px] w-full" role="img" aria-label={FLOW.join(' to ')}>
            <defs><linearGradient id="fl" x1="0" x2="1"><stop offset="0" stopColor="#6ee7f9" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs>
            {FLOW.map((f, i) => (<g key={f}><motion.rect x={i * 157 + 4} y={30} width={140} height={60} rx={16} fill="var(--surface2)" stroke="url(#fl)" strokeWidth={1.6} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.1 }} />
              <text x={i * 157 + 74} y={65} textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--ink)">{f}</text>
              {i < FLOW.length - 1 && <motion.path d={`M${i * 157 + 146} 60 H${i * 157 + 160}`} stroke="url(#fl)" strokeWidth={3} strokeLinecap="round" strokeDasharray="4 5" animate={{ strokeDashoffset: [0, -18] }} transition={{ repeat: Infinity, duration: 1.2, ease: 'linear' }} />}</g>))}
          </svg></div></section></Reveal>
        <div className="grid gap-6 md:grid-cols-2">
          <Reveal><section className="glass h-full p-6"><h2 className="text-2xl font-bold">Privacy</h2><p className="mt-2 text-muted">In demo mode your photos are processed inside your browser and never uploaded. In live mode they go only to the backend address you configure in Settings. Saved results live in this browser (IndexedDB) and can be erased at any time.</p></section></Reveal>
          <Reveal delay={0.1}><section className="glass h-full p-6"><h2 className="text-2xl font-bold">Honest limits</h2><p className="mt-2 text-muted">Background removal cannot separate ultra-large-scale real emission from a gradient. Repaired trail pixels are inferred, not measured, and are labelled. The in-browser demo engine is a lightweight preview, not the AI model.</p></section></Reveal>
        </div>
        <Reveal><section className="glass p-6"><h2 className="text-2xl font-bold">Credits</h2><ul className="mt-3 grid gap-2 text-muted sm:grid-cols-2">{CREDITS.map((c) => <li key={c}>• {c}</li>)}</ul><p className="mt-4 text-xs text-muted">Version 1.0.0</p></section></Reveal>
      </div>
    </>
  );
}
