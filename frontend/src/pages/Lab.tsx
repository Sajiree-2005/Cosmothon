import { Suspense, use, useRef, useState, type ReactNode } from 'react';
import Icon, { type IconName } from '@/components/Icon';
import { Bars, LineChart } from '@/components/Charts';
import { useT } from '@/i18n';
import { classify, injectionCurve, loadLocal, loadStatic, meanEquiv, merge, saveLocal, type VerificationData } from '@/lib/verification';

let statics: Promise<VerificationData> | undefined;
const getStatic = () => (statics ??= loadStatic());
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const Stat = ({ label, value, hint, better }: { label: string; value?: number; hint: string; better?: 'high' | 'low' }) => (
  <div className="stat"><p className="mono">{label}</p><p className="num">{value === undefined ? '—' : Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(value < 10 ? 2 : 1)}</p><p className="mono" style={{ textTransform: 'none' }}>{hint}{better ? ` · ${better === 'high' ? 'higher' : 'lower'} is better` : ''}</p></div>
);
const Test = ({ n, icon, title, what, demo, children }: { n: number; icon: IconName; title: string; what: string; demo?: ReactNode; children: ReactNode }) => (
  <section className="test panel marks reveal" aria-labelledby={`t${n}`}>
    <div><p className="mono" style={{ display: 'flex', gap: '.6rem', alignItems: 'center' }}><Icon name={icon} size={16} />Test 0{n}</p><h2 id={`t${n}`}>{title}</h2><p>{what}</p>{demo}</div>
    <div style={{ display: 'grid', gap: '1rem', alignContent: 'start' }}>{children}</div>
  </section>
);
const Waiting = () => <div className="wait">Waiting for your measured results.</div>;

function NullDemo() {
  const r = useRef<HTMLDivElement>(null);
  return (<div ref={r} className="row" style={{ marginTop: '1rem', alignItems: 'stretch' }}>
    <div className="nulldemo" aria-label="Pure sensor noise" role="img" /><div className="nulldemo nulldemo--flat" aria-label="A trustworthy output: flat sky" role="img" />
    <p className="mono" style={{ width: '100%' }}>Concept illustration — not a measurement.</p></div>);
}

function Body() {
  const t = useT(); const base = use(getStatic()); const input = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<VerificationData>(() => (Object.keys(base).length ? base : loadLocal())); const [err, setErr] = useState<string>();
  const load = async (files: FileList | null) => {
    if (!files) return; let d = data; const bad: string[] = [];
    for (const f of files) { try { const j = JSON.parse(await f.text()); if (!classify(j)) bad.push(f.name); d = merge(d, j); } catch { bad.push(f.name); } }
    setErr(bad.length ? `Not recognised: ${bad.join(', ')}` : undefined); setData(d); saveLocal(d);
  };
  const s = data.summary, curve = injectionCurve(data.metrics), eq = meanEquiv(data.equiv), audit = data.calibration?.audit;
  return (<>
    <div className="panel" style={{ padding: '1.2rem 1.4rem', display: 'flex', gap: '1rem', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
      <div><b className="serif" style={{ fontSize: '1.6rem' }}>{s ? 'Measured results loaded' : 'No measured results yet'}</b>
        <p style={{ color: 'var(--ink-2)', maxWidth: '46rem' }}>{s ? 'Everything below comes from your own verification run on held-out targets.' : <>Run the training notebook, then place <code>summary.json</code>, <code>metrics.json</code>, <code>equivalent_frames.json</code> and <code>calibration_report.json</code> in <code>public/data/</code>, or load them here. Nothing is shown unless it was measured.</>}</p>{err && <p role="alert" style={{ color: 'var(--warn)' }}>{err}</p>}</div>
      <button className="btn btn--primary" onClick={() => input.current?.click()}><Icon name="upload" size={16} />Load result files</button>
      <input ref={input} type="file" accept="application/json,.json" multiple hidden aria-label="Load result files" onChange={(e) => { void load(e.target.files); e.target.value = ''; }} />
    </div>
    <div style={{ display: 'grid', gap: '1.4rem', marginTop: '1.4rem' }}>
      <Test n={1} icon="layers" title="Independent reference check" what="Each cleaned frame is compared with a reference built from other frames of the same sky, on targets the AI never saw. Structure the AI added that the reference does not support is counted.">
        {s ? <><Bars ariaLabel="PSNR against reference" unit=" dB" items={[{ label: 'Raw frame', value: s.psnr_raw_db ?? 0, color: 'var(--muted)' }, { label: 'Gaussian blur', value: s.psnr_gauss_db ?? 0, color: 'var(--muted)' }, { label: 'Non-local means', value: s.psnr_nlm_db ?? 0, color: 'var(--signal)' }, { label: 'AstroVerity', value: s.psnr_ours_db ?? 0 }].filter((i) => i.value > 0)} />
          <div className="grid grid--3"><Stat label="Noise reduction" value={num(s.noise_reduction_factor)} hint="× vs raw" better="high" /><Stat label="Unsupported (raw)" value={num(s.excess_structure_pct_sky_raw)} hint="% of sky" /><Stat label="Unsupported (AI)" value={num(s.excess_structure_pct_sky_ours)} hint="% of sky" better="low" /></div></> : <Waiting />}
      </Test>
      <Test n={2} icon="eye" title="Pure-noise null test" what="Give the AI only real sensor noise on an empty sky. A model that invents detail returns stars or texture. A trustworthy one returns a smooth, featureless sky." demo={<NullDemo />}>
        {s ? <div className="grid grid--2"><Stat label="Remaining texture" value={num(s.null_test_texture_ratio)} hint="output ÷ input noise" better="low" /><Stat label="Invented sources" value={num(s.null_test_false_sources)} hint="count in test windows" better="low" /></div> : <Waiting />}
      </Test>
      <Test n={3} icon="star" title="Injected-star test" what="We paint fake stars of known brightness into real frames and measure how many come back and how bright. Nothing may appear where nothing was injected.">
        {curve ? <><LineChart ariaLabel="Completeness" xLog yMin={0} yMax={1} xLabel="injected signal-to-noise" yLabel="stars recovered" series={[{ name: 'Raw', color: 'var(--muted)', dashed: true, points: curve.map((c) => ({ x: c.snr, y: c.completeness_raw })) }, { name: 'AstroVerity', color: 'var(--accent)', points: curve.map((c) => ({ x: c.snr, y: c.completeness_ours })) }]} />
          <LineChart ariaLabel="Recovered flux" xLog yMin={0} yMax={1.5} refLine={1} xLabel="injected signal-to-noise" yLabel="recovered ÷ injected" series={[{ name: 'Raw', color: 'var(--muted)', dashed: true, points: curve.map((c) => ({ x: c.snr, y: c.flux_ratio_raw })) }, { name: 'AstroVerity', color: 'var(--signal)', points: curve.map((c) => ({ x: c.snr, y: c.flux_ratio_ours })) }]} />
          <Stat label="False detections" value={num(s?.false_detection_rate_ours)} hint="fraction of empty positions" better="low" /></> : <Waiting />}
      </Test>
      <Test n={4} icon="activity" title="Photometry and star shape" what="Scientists measure star brightness. If the AI shifted brightness or fattened stars the measurements would be wrong.">
        {s ? <div className="grid grid--3"><Stat label="Flux ratio" value={num(s.photometry_flux_ratio_ours)} hint="AI ÷ reference, ideal 1.00" /><Stat label="Flux scatter" value={num(s.photometry_scatter_pct_ours)} hint="% (AI)" better="low" /><Stat label="Star size ratio" value={num(s.hfr_ratio_ours_vs_raw)} hint="AI ÷ raw, ideal 1.00" /></div> : <Waiting />}
      </Test>
      <Test n={5} icon="shield" title="Honest error bars" what="Every pixel carries a predicted error. If the bars are honest, about 68% of pixels fall within one error bar of the truth.">
        {s ? <Stat label="Pixels within 1σ" value={num(s.uncertainty_coverage_1sigma)} hint="ideal ≈ 0.68" /> : <Waiting />}
      </Test>
      <Test n={6} icon="sun" title="Trails and background glow" what="Synthetic satellite trails and gradients are injected and removed, and we measure what was fixed and whether faint extended objects survived.">
        {s ? <div className="grid grid--2"><Stat label="Trail detector overlap" value={num(s.trail_detector_iou)} hint="IoU" better="high" /><Stat label="Trail flux removed" value={num(s.trail_flux_removed_masked)} hint="fraction" better="high" /><Stat label="Gradient error" value={num(s.background_gradient_recovery_error)} hint="relative" better="low" /><Stat label="Faint object kept" value={num(s.faint_extended_object_retained)} hint="fraction, ideal 1.00" /></div> : <Waiting />}
      </Test>
      <Test n={7} icon="clock" title="Equivalent exposure" what="How many ordinary stacked photos would you need to match one AI-cleaned photo, measured against independent frames?">
        {eq ? <Stat label="One AI frame equals" value={eq.value} hint={`classical frames${eq.capped ? ' (lower bound)' : ''}`} /> : <Waiting />}
      </Test>
      {audit && <section className="panel card reveal"><h3>Calibration audit</h3><p>{String(audit.note ?? '')}</p><div className="grid grid--2" style={{ marginTop: '1rem' }}><div className="stat"><p className="mono">Master dark</p><p className="serif" style={{ fontSize: '1.6rem' }}>{audit.use_dark ? 'Verified and used' : 'Rejected, replaced'}</p></div><div className="stat"><p className="mono">Master flat</p><p className="serif" style={{ fontSize: '1.6rem' }}>{audit.use_flat ? 'Verified and used' : 'Rejected'}</p></div></div></section>}
    </div></>);
}
export default function Lab() {
  const t = useT();
  return (<div className="page wrap"><title>Trust Lab · AstroVerity</title><div className="page-bg" />
    <header className="page__head"><p className="mono">Verification</p><h1 className="serif">{t('lab.title')}</h1><p>{t('lab.sub')}</p></header>
    <Suspense fallback={<div className="skeleton" style={{ height: '22rem' }} aria-busy />}><Body /></Suspense></div>);
}
