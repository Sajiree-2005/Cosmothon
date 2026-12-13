import { create } from 'zustand';
import { getStudio } from '@/gl/studio';
import { loadImage, type Loaded } from '@/engine/imageIO';
import { alignAndStack, fitNoise, glowGrid, lum, percentile, autoStretch, cropPlanes, type NoiseModel } from '@/engine/cpu';
import { sampleSingle, sampleStack } from '@/engine/sample';
import { writeFits } from '@/engine/fitsWriter';
import { useEngine } from '@/api/engine';
import { saveRecord, makeThumb, loadRecord, type LibraryRecord } from '@/api/library';
import { DEFAULT_OPTIONS, freshStages, STAGE_ORDER, type JobMode, type JobOptions, type JobStatus, type StageId, type TrustReport } from '@/api/types';
import { sleep, uid } from '@/lib/utils';

export interface Source { id: string; file: File }
export interface ResultInfo { id?: string; width: number; height: number; engine: 'demo' | 'astroverity'; report: TrustReport; live: boolean; name: string; mode: JobMode; fileCount: number; saved: boolean; urls?: { fits?: string; report?: string }; blobs?: Record<string, Blob> }
export type Phase = 'empty' | 'ready' | 'running' | 'done' | 'failed';
interface Session { noise: NoiseModel; glow: ReturnType<typeof glowGrid> | null; base: Omit<TrustReport, 'pixelsMeasuredPct' | 'pixelsDenoisedPct' | 'pixelsInpaintedPct' | 'pixelsUncertainPct' | 'medianUncertaintySigma'> }

interface S {
  sources: Source[]; mode: JobMode; modeTouched: boolean; options: JobOptions; strength: number;
  phase: Phase; stage: StageId; stages: JobStatus['stages']; progress: number; error?: string; result?: ResultInfo; session?: Session; busy: boolean;
  addFiles: (f: File[]) => Promise<void>; removeAt: (i: number) => Promise<void>; clear: () => void; loadSample: (k: 'single' | 'stack') => Promise<void>;
  setMode: (m: JobMode) => void; setOption: <K extends keyof JobOptions>(k: K, v: JobOptions[K]) => void; setStrength: (v: number) => void;
  run: () => Promise<void>; cancel: () => void; reset: () => void; save: () => Promise<string | undefined>; open: (id: string) => Promise<boolean>;
}
let token = 0;
const studio = () => getStudio();

function stretchFor(planes: Float32Array[]) {
  const L = lum(planes), m = planes.map((p) => percentile(p, 0.5)), mm = (m[0] + m[1] + m[2]) / 3;
  return { ...autoStretch(L), off: m.map((v) => v - mm) as [number, number, number] };
}
async function showFirst(file: File) {
  const g = studio(); if (!g.supported) return;
  const im = await loadImage(file); g.loadLinear(im.planes, im.w, im.h, im.linear);
  if (im.linear) g.setStretch(stretchFor(im.planes)); g.mode = 'single-A'; g.draw();
}

export const useStudio = create<S>((set, get) => ({
  sources: [], mode: 'single', modeTouched: false, options: { ...DEFAULT_OPTIONS }, strength: 1.2, phase: 'empty', stage: 'upload', stages: freshStages(), progress: 0, busy: false,
  async addFiles(files) {
    const next = [...get().sources, ...files.map((file) => ({ id: uid(), file }))].slice(0, 60);
    set({ sources: next, phase: next.length ? 'ready' : 'empty', result: undefined, error: undefined, mode: get().modeTouched ? get().mode : next.length > 1 ? 'stack' : 'single' });
    if (next.length) await showFirst(next[0].file).catch((e) => set({ error: String(e.message ?? e), phase: 'failed' }));
  },
  async removeAt(i) {
    const next = get().sources.filter((_, j) => j !== i);
    set({ sources: next, phase: next.length ? 'ready' : 'empty', result: undefined, mode: get().modeTouched ? get().mode : next.length > 1 ? 'stack' : 'single' });
    if (next.length) await showFirst(next[0].file); else { studio().clearSlots?.(); studio().draw(); }
  },
  clear() { token++; studio().clearSlots?.(); studio().draw(); set({ sources: [], phase: 'empty', result: undefined, error: undefined, session: undefined, progress: 0 }); },
  async loadSample(k) { get().clear(); await get().addFiles(k === 'stack' ? sampleStack(8, 11) : sampleSingle(11)); if (k === 'stack') set({ mode: 'stack' }); },
  setMode: (m) => set({ mode: m, modeTouched: true }),
  setOption: (k, v) => set({ options: { ...get().options, [k]: v } }),
  setStrength(v) {
    set({ strength: v }); const s = get(); if (s.phase !== 'done' || !s.session || !s.result?.live) return;
    const g = studio(); g.process({ noise: s.session.noise, strength: v, glow: s.options.flattenBackground ? s.session.glow : null });
    const st = g.stats(); if (st) set({ result: { ...s.result, report: { ...s.result.report, pixelsMeasuredPct: st.measured, pixelsDenoisedPct: st.cleaned, pixelsInpaintedPct: st.repaired, pixelsUncertainPct: st.uncertain, medianUncertaintySigma: st.medianUnc }, saved: false } });
  },
  cancel() { token++; set({ phase: get().sources.length ? 'ready' : 'empty', progress: 0 }); },
  reset() { token++; set({ phase: get().sources.length ? 'ready' : 'empty', result: undefined, error: undefined, progress: 0, stages: freshStages() }); if (get().sources[0]) void showFirst(get().sources[0].file); },

  async run() {
    const s = get(), my = ++token, t0 = performance.now(); const engine = useEngine.getState();
    const skipped: StageId[] = []; if (s.mode !== 'stack') skipped.push('align'); if (!s.options.removeTrails || s.mode !== 'stack') skipped.push('trails'); if (!s.options.flattenBackground) skipped.push('background');
    const live = engine.kind === 'live' && engine.api; if (live) skipped.splice(0, skipped.length, ...(s.mode !== 'stack' ? ['align' as StageId] : []), ...(!s.options.removeTrails ? ['trails' as StageId] : []), ...(!s.options.flattenBackground ? ['background' as StageId] : []));
    const mark = async (stage: StageId, p: number, pause = 340) => {
      if (my !== token) throw new Error('cancelled'); const i = STAGE_ORDER.indexOf(stage);
      set({ phase: 'running', stage, progress: p, stages: STAGE_ORDER.map((id, k) => ({ id, status: skipped.includes(id) ? 'skipped' : k < i ? 'done' : k === i ? 'running' : 'pending' })) }); if (pause) await sleep(pause);
    };
    set({ phase: 'running', error: undefined, result: undefined, busy: true });
    try {
      if (live) return await runLive(live, s, my, mark, skipped, set, t0);
      const g = studio(); if (!g.supported) throw new Error(g.reason || 'WebGL2 is required for the preview engine.');
      await mark('upload', .05, 200); const loaded: Loaded[] = [];
      for (const src of s.sources) { loaded.push(await loadImage(src.file)); if (my !== token) throw new Error('cancelled'); }
      const { w, h } = loaded[0]; if (loaded.some((l) => l.w !== w || l.h !== h)) throw new Error('All photos in a stack must have the same size.');
      const linear = loaded[0].linear; await mark('calibrate', .15, 260);
      let planes = loaded[0].planes, rawPl = loaded[0].planes, rej = 0, outl = 0, W = w, H = h;
      if (s.mode === 'stack' && loaded.length > 1) {
        await mark('align', .3, 80); const sg = fitNoise(loaded[0].planes, w, h);
        await sleep(30); const st = alignAndStack(loaded.map((l) => l.planes), w, h, sg, true); planes = st.planes; rej = st.rejectedPct; outl = st.outlierFrames;
        const x0 = Math.max(0, ...st.shifts.map((v) => -v[0])), x1 = Math.min(w, ...st.shifts.map((v) => w - v[0])), y0 = Math.max(0, ...st.shifts.map((v) => -v[1])), y1 = Math.min(h, ...st.shifts.map((v) => h - v[1]));
        if (x1 - x0 > 64 && y1 - y0 > 64 && (x0 || y0 || x1 < w || y1 < h)) { W = x1 - x0; H = y1 - y0; planes = cropPlanes(planes, w, h, x0, y0, W, H); rawPl = cropPlanes(rawPl, w, h, x0, y0, W, H); }
      }
      await mark('noise', .5, 260); const noise = fitNoise(planes, W, H); const glow = glowGrid(planes, W, H);
      await mark('denoise', .62, 120); g.loadLinear(planes, W, H, linear, planes !== rawPl ? rawPl : undefined); if (linear) g.setStretch(stretchFor(rawPl));
      g.process({ noise, strength: s.strength, glow: s.options.flattenBackground ? glow : null });
      await sleep(300); await mark('trails', .8, s.mode === 'stack' ? 300 : 120); await mark('background', .88, s.options.flattenBackground ? 260 : 0); await mark('verify', .95, 260);
      const st = g.stats()!;
      const base = { mode: s.mode === 'stack' ? 'stack' : 'single_frame', frames: loaded.length, seconds: (performance.now() - t0) / 1000, rejectFractionPct: rej, trailsRemoved: s.mode === 'stack' ? outl : undefined, notes: ['Preview engine: variance-stabilised non-local means on your GPU, with the same trust-map idea as the AI engine. Connect the AstroVerity backend for the trained model, verified calibration and calibrated uncertainty.'] };
      g.mode = 'compare'; g.split = 0.5; g.fit(); g.draw();
      set({ phase: 'done', progress: 1, busy: false, session: { noise, glow, base }, stages: STAGE_ORDER.map((id) => ({ id, status: skipped.includes(id) ? 'skipped' : 'done' })),
        result: { width: W, height: H, engine: 'demo', live: true, name: s.sources[0].file.name, mode: s.mode, fileCount: s.sources.length, saved: false,
          report: { ...base, pixelsMeasuredPct: st.measured, pixelsDenoisedPct: st.cleaned, pixelsInpaintedPct: st.repaired, pixelsUncertainPct: st.uncertain, medianUncertaintySigma: st.medianUnc } } });
    } catch (e) {
      if (my !== token) { set({ busy: false }); return; }
      set({ phase: 'failed', busy: false, error: e instanceof Error ? e.message : String(e) });
    }
  },

  async save() {
    const r = get().result, g = studio(); if (!r) return; const id = r.id ?? uid();
    const blobs: Record<string, Blob> = {};
    if (r.live) {
      blobs.before = await g.toBlob('A'); blobs.after = await g.toBlob('B'); blobs.provenance = await g.toBlob('prov'); blobs.uncertainty = await g.toBlob('unc');
      blobs.fits = writeFits(g.readPlanes('B'), r.width, r.height, { ENGINE: 'preview', ORIGIN: r.name.slice(0, 40) });
    } else if (r.blobs) Object.assign(blobs, r.blobs); else return r.id;
    const rec: LibraryRecord = { id, createdAt: Date.now(), name: r.name, mode: r.mode, engine: r.engine, fileCount: r.fileCount, thumb: await makeThumb(blobs.after), result: { width: r.width, height: r.height, engine: r.engine, report: r.report, blobs } };
    await saveRecord(rec); set({ result: { ...r, id, saved: true } }); return id;
  },

  async open(id) {
    const rec = await loadRecord(id); const g = studio(); if (!rec || !g.supported) return false;
    const b = rec.result.blobs ?? {}; const get1 = async (blob?: Blob, url?: string) => blob ? createImageBitmap(blob) : url ? createImageBitmap(await (await fetch(url)).blob()) : undefined;
    const [A, B, C, D] = await Promise.all([get1(b.before, rec.result.beforeUrl), get1(b.after, rec.result.afterUrl), get1(b.provenance, rec.result.provenanceUrl), get1(b.uncertainty, rec.result.uncertaintyUrl)]);
    await g.setImages({ ...(A && { A }), ...(B && { B }), ...(C && { C }), ...(D && { D }) }); g.mode = 'compare'; g.split = 0.5; g.fit(); g.draw();
    const fitsUrl = b.fits ? URL.createObjectURL(b.fits) : rec.result.fitsUrl;
    set({ phase: 'done', sources: [], session: undefined, result: { id, width: rec.result.width, height: rec.result.height, engine: rec.result.engine, report: rec.result.report, live: false, name: rec.name, mode: rec.mode, fileCount: rec.fileCount, saved: true, urls: { fits: fitsUrl } } });
    return true;
  },
}));

async function runLive(api: NonNullable<ReturnType<typeof useEngine.getState>['api']>, s: S, my: number, mark: (st: StageId, p: number, pause?: number) => Promise<void>, skipped: StageId[], set: (p: Partial<S>) => void, t0: number) {
  const g = studio(); if (!g.supported) throw new Error(g.reason);
  await mark('upload', .03, 0); const { id } = await api.createJob(s.sources.map((x) => x.file), s.mode, s.options);
  for (;;) {
    await sleep(700); if (my !== token) { await api.cancel(id); throw new Error('cancelled'); }
    const j = await api.getJob(id);
    if (j.status === 'failed') throw new Error(j.error ?? 'The job failed.');
    if (j.status === 'done' && j.result) {
      const r = j.result; const fb = async (u?: string) => (u ? (await fetch(u)).blob() : undefined);
      const [bA, bB, bC, bD, bF] = await Promise.all([fb(r.beforeUrl), fb(r.afterUrl), fb(r.provenanceUrl), fb(r.uncertaintyUrl), fb(r.fitsUrl).catch(() => undefined)]);
      const [A, B, C, D] = await Promise.all([bA, bB, bC, bD].map((b) => (b ? createImageBitmap(b) : Promise.resolve(undefined))));
      const blobs: Record<string, Blob> = {}; if (bA) blobs.before = bA; if (bB) blobs.after = bB; if (bC) blobs.provenance = bC; if (bD) blobs.uncertainty = bD; if (bF) blobs.fits = bF;
      await g.setImages({ ...(A && { A }), ...(B && { B }), ...(C && { C }), ...(D && { D }) }); g.mode = 'compare'; g.split = 0.5; g.fit(); g.draw();
      set({ phase: 'done', progress: 1, busy: false, stages: STAGE_ORDER.map((sid) => ({ id: sid, status: skipped.includes(sid) ? 'skipped' : 'done' })), result: { width: r.width, height: r.height, engine: 'astroverity', report: r.report, live: false, name: s.sources[0].file.name, mode: s.mode, fileCount: s.sources.length, saved: false, urls: { fits: bF ? URL.createObjectURL(bF) : r.fitsUrl }, blobs } });
      return;
    }
    set({ phase: 'running', stage: j.stage, progress: j.progress, stages: j.stages });
  }
  void t0;
}
