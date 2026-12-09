/// <reference lib="webworker" />
import { bilateral, classify, estimateBackground, estimateNoise, flatten, luminance, stackFrames, median, sampleStride } from './demoCore';
import { computeStretch, planesToImageData, provenanceToImageData, uncertaintyToImageData, imageDataToBlob } from './png';
import { writeFits } from './fitsWriter';
import type { DemoRunMsg, DemoOutMsg } from './demoTypes';

const post = (m: DemoOutMsg) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (ev: MessageEvent<DemoRunMsg>) => {
  const m = ev.data;
  if (m.type !== 'run') return;
  try {
    const t0 = performance.now();
    const { w, h } = m.frames[0];
    if (m.frames.some((f) => f.w !== w || f.h !== h)) throw new Error('All photos in a stack must have the same size.');
    post({ type: 'stage', stage: 'calibrate', progress: 0.1 });
    let planes = m.frames[0].planes;
    const sigma0 = estimateNoise(luminance(m.frames[0].planes), w, h);
    let rejected = 0;
    if (m.frames.length > 1) {
      post({ type: 'stage', stage: 'align', progress: 0.3 });
      const st = stackFrames(m.frames.map((f) => f.planes), w, h, sigma0);
      planes = st.planes; rejected = st.rejectedPct;
    }
    const before = planes;
    const stretch = computeStretch(before, m.linear);
    post({ type: 'stage', stage: 'noise', progress: 0.45 });
    const sigma = estimateNoise(luminance(before), w, h);
    post({ type: 'stage', stage: 'denoise', progress: 0.5 });
    const res = bilateral(before, w, h, sigma, { radius: 2, k: 2.2, passes: 2 }, (f) => post({ type: 'stage', stage: 'denoise', progress: 0.5 + 0.3 * f }));
    let after = res.planes;
    let bgPlanes: Float32Array[] = after.map((p) => new Float32Array(p.length));
    post({ type: 'stage', stage: 'trails', progress: 0.82 });
    post({ type: 'stage', stage: 'background', progress: 0.85 });
    if (m.options.flattenBackground) {
      bgPlanes = after.map((p) => estimateBackground(p, w, h, 8));
      after = after.map((p, i) => flatten(p, bgPlanes[i]));
    }
    post({ type: 'stage', stage: 'verify', progress: 0.92 });
    const bgLevel = median(sampleStride(luminance(after), 40000));
    const tm = classify(before, after, res.neff, sigma, bgLevel);
    const bgViz = bgPlanes.map((p) => { const mean = p.reduce((a, b) => a + b, 0) / p.length; return p.map((v) => v - mean + 0.5 * (stretch.hi - stretch.lo) * 0.25 + stretch.lo); });
    const blobs = {
      before: await imageDataToBlob(planesToImageData(before, w, h, stretch)),
      after: await imageDataToBlob(planesToImageData(after, w, h, stretch)),
      provenance: await imageDataToBlob(provenanceToImageData(tm.prov, w, h)),
      uncertainty: await imageDataToBlob(uncertaintyToImageData(tm.unc, w, h)),
      background: await imageDataToBlob(planesToImageData(bgViz as unknown as Float32Array[], w, h, stretch)),
      fits: writeFits(after, w, h, { ORIGIN: m.name.slice(0, 40), ENGINE: 'demo' }),
    };
    post({
      type: 'done', blobs, width: w, height: h,
      report: {
        mode: m.frames.length > 1 ? 'stack' : 'single_frame', frames: m.frames.length, seconds: (performance.now() - t0) / 1000,
        pixels_measured_pct: tm.pct.measured, pixels_denoised_pct: tm.pct.denoised, pixels_inpainted_pct: tm.pct.inpainted, pixels_uncertain_pct: tm.pct.uncertain,
        median_uncertainty_sigma: tm.medianUnc, noise_sigma_before: sigma, reject_fraction_pct: rejected, trail_pixels: 0,
      },
    });
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
