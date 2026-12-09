import type { Api, Health, JobMode, JobOptions, JobStatus, StageId } from './types';
import { STAGE_ORDER, freshStages } from './types';
import { loadImage } from '@/engine/imageIO';
import type { DemoOutMsg } from '@/engine/demoTypes';
import { sleep, uid } from '@/lib/utils';

interface Entry { status: JobStatus; worker?: Worker; cancelled: boolean }

/** In-browser demo engine behind the same interface as the real backend. */
export class MockApi implements Api {
  kind = 'demo' as const;
  private jobs = new Map<string, Entry>();
  async health(): Promise<Health> { return { status: 'demo', engine: 'demo', version: 'in-browser' }; }
  async getJob(id: string) {
    const e = this.jobs.get(id); if (!e) throw new Error('Unknown job');
    return structuredCloneSafe(e.status);
  }
  async cancel(id: string) {
    const e = this.jobs.get(id); if (!e) return;
    e.cancelled = true; e.worker?.terminate();
    e.status = { ...e.status, status: 'failed', error: 'Cancelled' };
  }
  async createJob(files: File[], mode: JobMode, options: JobOptions) {
    const id = uid();
    const entry: Entry = { status: { id, status: 'queued', stage: 'upload', progress: 0, stages: freshStages() }, cancelled: false };
    this.jobs.set(id, entry);
    void this.run(entry, files, mode, options);
    return { id };
  }
  private set(e: Entry, stage: StageId, progress: number, skipped: StageId[] = []) {
    const idx = STAGE_ORDER.indexOf(stage);
    e.status = {
      ...e.status, status: 'running', stage, progress,
      stages: STAGE_ORDER.map((sid, i) => ({
        id: sid,
        status: skipped.includes(sid) ? 'skipped' : i < idx ? 'done' : i === idx ? 'running' : 'pending',
        note: skipped.includes(sid) ? (sid === 'trails' ? 'The demo engine cannot remove trails; the real engine can.' : undefined) : undefined,
      })),
    };
  }
  private async run(e: Entry, files: File[], mode: JobMode, o: JobOptions) {
    try {
      const skipped: StageId[] = [];
      if (mode === 'single') skipped.push('align');
      skipped.push('trails');
      if (!o.flattenBackground) skipped.push('background');
      this.set(e, 'upload', 0.02, skipped);
      const loaded = [];
      for (let i = 0; i < files.length; i++) {
        loaded.push(await loadImage(files[i], 1500));
        this.set(e, 'upload', 0.02 + 0.06 * ((i + 1) / files.length), skipped);
        if (e.cancelled) return;
      }
      const worker = new Worker(new URL('../engine/demo.worker.ts', import.meta.url), { type: 'module' });
      e.worker = worker;
      const queue: DemoOutMsg[] = []; let wake: (() => void) | null = null;
      worker.onmessage = (ev: MessageEvent<DemoOutMsg>) => { queue.push(ev.data); wake?.(); };
      worker.onerror = (ev) => { queue.push({ type: 'error', message: ev.message || 'Worker crashed' }); wake?.(); };
      const frames = loaded.map((l) => ({ planes: l.planes, w: l.w, h: l.h }));
      const seen = new Set<ArrayBufferLike>(), transfer: ArrayBuffer[] = [];
      frames.forEach((f) => f.planes.forEach((p) => { if (!seen.has(p.buffer)) { seen.add(p.buffer); transfer.push(p.buffer as ArrayBuffer); } }));
      worker.postMessage({ type: 'run', frames, linear: loaded[0].linear, options: { removeTrails: o.removeTrails, flattenBackground: o.flattenBackground }, name: files[0].name }, transfer);
      let cur: StageId | '' = '';
      for (;;) {
        while (!queue.length) await new Promise<void>((r) => { wake = r; });
        const m = queue.shift()!;
        if (e.cancelled) return;
        if (m.type === 'stage') {
          const st = m.stage as StageId;
          if (st !== cur) { if (cur) await sleep(380); cur = st; }
          this.set(e, st, m.progress, skipped);
        } else if (m.type === 'error') {
          throw new Error(m.message);
        } else {
          await sleep(380);
          const u = (b: Blob) => URL.createObjectURL(b);
          const r = m.report as Record<string, any>;
          e.status = {
            ...e.status, status: 'done', progress: 1, stage: 'verify',
            stages: STAGE_ORDER.map((id) => ({ id, status: skipped.includes(id) ? 'skipped' : 'done', note: id === 'trails' ? 'The demo engine cannot remove trails; the real engine can.' : undefined })),
            result: {
              width: m.width, height: m.height, engine: 'demo',
              beforeUrl: u(m.blobs.before), afterUrl: u(m.blobs.after), provenanceUrl: u(m.blobs.provenance), uncertaintyUrl: u(m.blobs.uncertainty), backgroundUrl: u(m.blobs.background), fitsUrl: u(m.blobs.fits),
              blobs: m.blobs,
              report: {
                mode: r.mode, frames: r.frames, seconds: r.seconds, rejectFractionPct: r.reject_fraction_pct, trailPixels: 0,
                pixelsMeasuredPct: r.pixels_measured_pct, pixelsDenoisedPct: r.pixels_denoised_pct, pixelsInpaintedPct: r.pixels_inpainted_pct, pixelsUncertainPct: r.pixels_uncertain_pct,
                medianUncertaintySigma: r.median_uncertainty_sigma,
                notes: ['Preview produced by the in-browser demo engine (edge-preserving filter). Connect the AstroVerity backend for AI denoising, trail removal and verified calibration.'],
              },
            },
          };
          worker.terminate();
          return;
        }
      }
    } catch (err) {
      if (!e.cancelled) e.status = { ...e.status, status: 'failed', error: err instanceof Error ? err.message : String(err) };
      e.worker?.terminate();
    }
  }
}
function structuredCloneSafe<T>(o: T): T {
  // blobs inside result must stay as references; clone shallowly
  return { ...(o as object), stages: (o as unknown as JobStatus).stages.map((s) => ({ ...s })) } as T;
}
