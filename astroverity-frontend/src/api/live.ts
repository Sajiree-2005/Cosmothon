import type { Api, Health, JobMode, JobOptions, JobResult, JobStatus, StageInfo, TrustReport } from './types';
import { freshStages } from './types';

type Raw = Record<string, any>;

export function absUrl(base: string, u?: string | null): string | undefined {
  if (!u) return undefined;
  if (/^(https?:|blob:|data:)/.test(u)) return u;
  if (u.startsWith('/') && /^https?:/.test(base)) return new URL(base).origin + u;
  if (!u.startsWith('/') && /^https?:/.test(base)) return base.replace(/\/$/, '') + '/' + u;
  return u;
}
export function mapReport(r: Raw = {}): TrustReport {
  return {
    mode: r.mode ?? 'single_frame', file: r.file, frames: r.frames, seconds: r.seconds,
    trailPixels: r.trail_pixels, trailsRemoved: r.frames_with_trails_removed, rejectFractionPct: r.reject_fraction_pct,
    pixelsMeasuredPct: r.pixels_measured_pct, pixelsDenoisedPct: r.pixels_denoised_pct, pixelsInpaintedPct: r.pixels_inpainted_pct, pixelsUncertainPct: r.pixels_uncertain_pct,
    medianUncertaintySigma: r.median_uncertainty_sigma, noiseA: r.a, noiseB: r.b, notes: r.notes,
  };
}
export function mapJob(base: string, r: Raw): JobStatus {
  const stages: StageInfo[] = Array.isArray(r.stages) && r.stages.length ? r.stages : freshStages();
  let result: JobResult | undefined;
  if (r.result) {
    const x = r.result;
    result = {
      width: x.width, height: x.height, engine: 'astroverity',
      beforeUrl: absUrl(base, x.before_url)!, afterUrl: absUrl(base, x.after_url)!, provenanceUrl: absUrl(base, x.provenance_url)!, uncertaintyUrl: absUrl(base, x.uncertainty_url)!,
      backgroundUrl: absUrl(base, x.background_url), fitsUrl: absUrl(base, x.fits_url), reportUrl: absUrl(base, x.report_url), report: mapReport(x.report),
    };
  }
  return { id: r.job_id ?? r.id, status: r.status, stage: r.stage ?? 'upload', progress: r.progress ?? 0, stages, error: r.error, result };
}

export class LiveApi implements Api {
  kind = 'live' as const;
  constructor(private base: string) {}
  private url(p: string) { return this.base.replace(/\/$/, '') + p; }
  private async json(res: Response) {
    if (!res.ok) {
      let msg = `${res.status} ${res.statusText}`;
      try { const j = await res.json(); msg = j.detail ?? j.error ?? msg; } catch { /* ignore */ }
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
    return res.json();
  }
  async health(): Promise<Health> {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 2500);
    try {
      const j = await this.json(await fetch(this.url('/health'), { signal: ctrl.signal }));
      return { status: j.status ?? 'ok', version: j.version, engine: 'astroverity', modelLoaded: j.model_loaded, device: j.device };
    } finally { clearTimeout(t); }
  }
  async createJob(files: File[], mode: JobMode, o: JobOptions) {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f, f.name));
    fd.append('mode', mode);
    fd.append('options', JSON.stringify({ remove_trails: o.removeTrails, flatten_background: o.flattenBackground, blind_noise: o.blindNoise }));
    const j = await this.json(await fetch(this.url('/jobs'), { method: 'POST', body: fd }));
    return { id: j.job_id as string };
  }
  async getJob(id: string) { return mapJob(this.base, await this.json(await fetch(this.url(`/jobs/${id}`)))); }
  async cancel(id: string) { await fetch(this.url(`/jobs/${id}`), { method: 'DELETE' }).catch(() => undefined); }
}
