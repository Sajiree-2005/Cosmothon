import { useEffect, useRef, useState, type ReactNode } from 'react';
import PageHead from '@/components/PageHead';
import Reveal from '@/components/Reveal';
import Icon, { type IconName } from '@/components/Icon';
import { BarChart, LineChart } from '@/components/Charts';
import { useT } from '@/i18n';
import { drawNoiseOnly } from '@/lib/noiseSim';
import { classify, injectionCurve, loadLocal, loadStatic, meanEquiv, merge, saveLocal, type VerificationData } from '@/lib/verification';

function NullDemo() {
  const a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (a.current) drawNoiseOnly(a.current, false); if (b.current) drawNoiseOnly(b.current, true); }, []);
  const c = 'w-full rounded-xl bg-black';
  return (
    <figure className="grid grid-cols-2 gap-3">
      <div><canvas ref={a} className={c} style={{ imageRendering: 'pixelated' }} role="img" aria-label="Pure sensor noise" /><figcaption className="mt-1 text-center text-xs text-muted">Input: nothing but sensor noise</figcaption></div>
      <div><canvas ref={b} className={c} role="img" aria-label="Flat sky" /><figcaption className="mt-1 text-center text-xs text-muted">A trustworthy output: flat sky</figcaption></div>
      <p className="col-span-2 text-center text-xs text-muted">Concept illustration, not a measurement.</p>
    </figure>
  );
}
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function Stat({ label, value, hint, good }: { label: string; value?: number; hint: string; good?: 'high' | 'low' }) {
  return <div className="glass-2 p-4"><p className="text-sm text-muted">{label}</p><p className="h-display mt-1 text-3xl font-bold grad-text tabular-nums">{value === undefined ? '—' : Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(value < 10 ? 2 : 1)}</p><p className="mt-1 text-xs text-muted">{hint}{good ? ` · ${good === 'high' ? 'higher' : 'lower'} is better` : ''}</p></div>;
}
function Test({ n, icon, title, what, children, demo }: { n: number; icon: IconName; title: string; what: string; children: ReactNode; demo?: ReactNode }) {
  return (
    <Reveal><section className="glass grid gap-6 p-6 md:grid-cols-[1fr_1.2fr]" aria-labelledby={`t${n}`}>
      <div><div className="mb-3 flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-brand/25 to-brand2/25 text-brand"><Icon name={icon} size={22} /></span><span className="h-display text-3xl font-bold text-muted/40">{n}</span></div>
        <h2 id={`t${n}`} className="text-2xl font-bold">{title}</h2><p className="mt-2 text-muted">{what}</p>{demo && <div className="mt-4">{demo}</div>}</div>
      <div className="space-y-4">{children}</div>
    </section></Reveal>
  );
}
const Waiting = () => <div className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">Waiting for your measured results. Load them above.</div>;

export default function Verify() {
  const t = useT();
  const [data, setData] = useState<VerificationData>({}); const [err, setErr] = useState<string>(); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { let on = true; (async () => { const s = await loadStatic(); if (!on) return; setData(Object.keys(s).length ? s : loadLocal()); })(); return () => { on = false; }; }, []);
  const load = async (files: FileList | null) => {
    if (!files) return; let d = data; const bad: string[] = [];
    for (const f of files) { try { const j = JSON.parse(await f.text()); if (!classify(j)) bad.push(f.name); d = merge(d, j); } catch { bad.push(f.name); } }
    setErr(bad.length ? `Not recognised: ${bad.join(', ')}` : undefined); setData(d); saveLocal(d);
  };
  const s = data.summary, curve = injectionCurve(data.metrics), eq = meanEquiv(data.equiv), audit = data.calibration?.audit;
  const have = !!s;
  return (
    <>
      <PageHead title={t('verify.title')} sub={t('verify.sub')} />
      <div className="mx-auto w-[min(100%-1.5rem,72rem)] space-y-6 pb-8">
        <div className="glass flex flex-wrap items-center justify-between gap-4 p-5">
          <div><p className="font-bold">{have ? 'Measured results loaded' : 'No measured results yet'}</p><p className="text-sm text-muted">{have ? 'All numbers below come from your own verification run on held-out targets.' : <>Run the training notebook, then drop <code>summary.json</code>, <code>metrics.json</code>, <code>equivalent_frames.json</code> and <code>calibration_report.json</code> in <code>public/data/</code> or load them here. Nothing is shown unless it was measured.</>}</p>{err && <p role="alert" className="mt-1 text-sm text-warn">{err}</p>}</div>
          <button className="btn btn-primary" onClick={() => input.current?.click()}><Icon name="upload" size={18} />Load result files</button>
          <input ref={input} type="file" accept="application/json,.json" multiple className="sr-only" aria-label="Load result files" onChange={(e) => { void load(e.target.files); e.target.value = ''; }} />
        </div>

        <Test n={1} icon="layers" title="Independent reference check" what="Every cleaned frame is compared with a reference built from other frames of the same sky, on targets the AI never saw during training. Anything the AI added that the reference does not support is counted as unsupported structure.">
          {s ? <>
            <BarChart ariaLabel="PSNR against reference" unit=" dB" items={[{ label: 'Raw frame', value: s.psnr_raw_db ?? 0, color: '#8892b0' }, { label: 'Gaussian blur', value: s.psnr_gauss_db ?? 0, color: '#a0aec0' }, { label: 'Non-local means', value: s.psnr_nlm_db ?? 0, color: '#7aa2c8' }, { label: 'AstroVerity', value: s.psnr_ours_db ?? 0 }].filter((i) => Number.isFinite(i.value) && i.value > 0)} />
            <div className="grid gap-3 sm:grid-cols-3"><Stat label="Noise reduction" value={num(s.noise_reduction_factor)} hint="× vs raw" good="high" /><Stat label="Unsupported structure (raw)" value={num(s.excess_structure_pct_sky_raw)} hint="% of sky pixels" /><Stat label="Unsupported structure (AI)" value={num(s.excess_structure_pct_sky_ours)} hint="% of sky pixels" good="low" /></div></> : <Waiting />}
        </Test>
        <Test n={2} icon="eye" title="Pure-noise null test" what="Give the AI only real sensor noise on an empty sky. A model that invents detail would return stars or texture. A trustworthy one returns a smooth, featureless sky." demo={<NullDemo />}>
          {s ? <div className="grid gap-3 sm:grid-cols-2"><Stat label="Remaining texture" value={num(s.null_test_texture_ratio)} hint="output ÷ input noise" good="low" /><Stat label="Invented sources" value={num(s.null_test_false_sources)} hint="count in test windows" good="low" /></div> : <Waiting />}
        </Test>
        <Test n={3} icon="star" title="Injected-star test" what="We paint fake stars of known brightness into real frames and measure how many come back, and how bright. Nothing may appear where nothing was injected.">
          {curve ? <>
            <LineChart ariaLabel="Completeness of injected stars" xLog yMin={0} yMax={1} xLabel="injected signal-to-noise" yLabel="stars recovered" series={[{ name: 'Raw', color: '#8892b0', dashed: true, points: curve.map((c) => ({ x: c.snr, y: c.completeness_raw })) }, { name: 'AstroVerity', color: '#6ee7f9', points: curve.map((c) => ({ x: c.snr, y: c.completeness_ours })) }]} />
            <LineChart ariaLabel="Recovered flux ratio" xLog yMin={0} yMax={1.5} refLine={1} xLabel="injected signal-to-noise" yLabel="recovered ÷ injected flux" series={[{ name: 'Raw', color: '#8892b0', dashed: true, points: curve.map((c) => ({ x: c.snr, y: c.flux_ratio_raw })) }, { name: 'AstroVerity', color: '#a78bfa', points: curve.map((c) => ({ x: c.snr, y: c.flux_ratio_ours })) }]} />
            <Stat label="False detections" value={num(s?.false_detection_rate_ours)} hint="fraction of empty positions" good="low" /></> : <Waiting />}
        </Test>
        <Test n={4} icon="activity" title="Photometry and star shape" what="Scientists measure star brightness. If the AI shifted brightness or fattened stars, measurements would be wrong. We compare against the reference.">
          {s ? <div className="grid gap-3 sm:grid-cols-3"><Stat label="Flux ratio (AI ÷ ref)" value={num(s.photometry_flux_ratio_ours)} hint="ideal 1.00" /><Stat label="Flux scatter (AI)" value={num(s.photometry_scatter_pct_ours)} hint="% (raw: " good="low" /><Stat label="Star size ratio" value={num(s.hfr_ratio_ours_vs_raw)} hint="AI ÷ raw, ideal 1.00" /></div> : <Waiting />}
        </Test>
        <Test n={5} icon="shield" title="Honest error bars" what="Every pixel has a predicted error. If the error bars are honest, about 68% of pixels fall within one error bar of the truth.">
          {s ? <><Stat label="Pixels within 1σ" value={num(s.uncertainty_coverage_1sigma)} hint="ideal ≈ 0.68" /></> : <Waiting />}
        </Test>
        <Test n={6} icon="sun" title="Trails and background glow" what="We inject synthetic satellite trails and gradients, remove them, and measure what was fixed and whether faint extended objects survived.">
          {s ? <div className="grid gap-3 sm:grid-cols-2"><Stat label="Trail detector overlap" value={num(s.trail_detector_iou)} hint="IoU" good="high" /><Stat label="Trail flux removed" value={num(s.trail_flux_removed_masked)} hint="fraction" good="high" /><Stat label="Gradient error" value={num(s.background_gradient_recovery_error)} hint="relative" good="low" /><Stat label="Faint object kept" value={num(s.faint_extended_object_retained)} hint="fraction, ideal 1.00" /></div> : <Waiting />}
        </Test>
        <Test n={7} icon="clock" title="Equivalent exposure" what="How many ordinary stacked photos would you need to match one AI-cleaned photo, measured against independent frames?">
          {eq ? <Stat label="One AI-cleaned frame equals" value={eq.value} hint={`classical frames${eq.capped ? ' (lower bound)' : ''}`} /> : <Waiting />}
        </Test>
        {audit && (
          <Reveal><section className="glass p-6"><h2 className="text-2xl font-bold">Calibration audit</h2><p className="mt-1 text-muted">{String(audit.note ?? '')}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="glass-2 p-4"><p className="text-sm text-muted">Master dark</p><p className="text-xl font-bold">{audit.use_dark ? 'Verified and used' : 'Rejected, replaced'}</p></div><div className="glass-2 p-4"><p className="text-sm text-muted">Master flat</p><p className="text-xl font-bold">{audit.use_flat ? 'Verified and used' : 'Rejected'}</p></div></div></section></Reveal>
        )}
      </div>
    </>
  );
}
