export type JobMode = 'single' | 'stack';
export type StageId = 'upload' | 'calibrate' | 'align' | 'noise' | 'denoise' | 'trails' | 'background' | 'verify';
export const STAGE_ORDER: StageId[] = ['upload', 'calibrate', 'align', 'noise', 'denoise', 'trails', 'background', 'verify'];
export type StageStatus = 'pending' | 'running' | 'done' | 'skipped';
export interface StageInfo { id: StageId; status: StageStatus; note?: string }

export interface JobOptions { removeTrails: boolean; flattenBackground: boolean; blindNoise: boolean }
export const DEFAULT_OPTIONS: JobOptions = { removeTrails: true, flattenBackground: true, blindNoise: false };

export interface TrustReport {
  mode: string; file?: string; frames?: number; seconds?: number;
  trailPixels?: number; trailsRemoved?: number; rejectFractionPct?: number;
  pixelsMeasuredPct?: number; pixelsDenoisedPct?: number; pixelsInpaintedPct?: number; pixelsUncertainPct?: number;
  medianUncertaintySigma?: number; noiseA?: number[]; noiseB?: number[]; notes?: string[];
}
export interface JobResult {
  width: number; height: number; engine: 'demo' | 'astroverity';
  beforeUrl: string; afterUrl: string; provenanceUrl: string; uncertaintyUrl: string; backgroundUrl?: string; fitsUrl?: string; reportUrl?: string;
  report: TrustReport;
  blobs?: Partial<Record<'before' | 'after' | 'provenance' | 'uncertainty' | 'background' | 'fits', Blob>>;
}
export interface JobStatus {
  id: string; status: 'queued' | 'running' | 'done' | 'failed'; stage: StageId; progress: number; stages: StageInfo[]; error?: string; result?: JobResult;
}
export interface Health { status: string; version?: string; engine: 'demo' | 'astroverity'; modelLoaded?: boolean; device?: string }

export interface Api {
  kind: 'demo' | 'live';
  health(): Promise<Health>;
  createJob(files: File[], mode: JobMode, options: JobOptions): Promise<{ id: string }>;
  getJob(id: string): Promise<JobStatus>;
  cancel(id: string): Promise<void>;
}
export const freshStages = (): StageInfo[] => STAGE_ORDER.map((id) => ({ id, status: 'pending' as StageStatus }));
