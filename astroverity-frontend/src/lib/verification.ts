export interface VerificationData {
  summary?: Record<string, number>;
  metrics?: Record<string, any[]>;
  equiv?: { equivalent_frames: number; capped?: boolean }[];
  calibration?: { audit?: Record<string, any>; pattern?: string; defects?: number; light_header?: Record<string, any> };
}
export type Slot = keyof VerificationData;

export function classify(j: any): Slot | null {
  if (!j || typeof j !== 'object') return null;
  if (Array.isArray(j)) return j.length && typeof j[0] === 'object' && 'equivalent_frames' in j[0] ? 'equiv' : null;
  if ('noise_reduction_factor' in j || 'psnr_ours_db' in j) return 'summary';
  if ('audit' in j) return 'calibration';
  const first = Object.values(j)[0];
  if (Array.isArray(first) && first.length && typeof first[0] === 'object' && ('psnr_ssim' in first[0] || 'noise_reduction_factor' in first[0])) return 'metrics';
  return null;
}
export function merge(base: VerificationData, j: unknown): VerificationData {
  const slot = classify(j);
  return slot ? { ...base, [slot]: j } : base;
}
export async function loadStatic(): Promise<VerificationData> {
  let d: VerificationData = {};
  for (const f of ['summary', 'metrics', 'equivalent_frames', 'calibration_report']) {
    try {
      const r = await fetch(`/data/${f}.json`, { cache: 'no-cache' });
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) continue;
      d = merge(d, await r.json());
    } catch { /* optional file */ }
  }
  return d;
}
export function injectionCurve(m?: VerificationData['metrics']) {
  if (!m) return null;
  for (const rows of Object.values(m)) for (const r of rows) {
    const c = r?.injection_recovery?.curve;
    if (Array.isArray(c) && c.length) return c as { snr: number; completeness_raw: number; completeness_ours: number; flux_ratio_raw: number; flux_ratio_ours: number }[];
  }
  return null;
}
export function meanEquiv(e?: VerificationData['equiv']) {
  if (!e?.length) return null;
  const v = e.map((x) => x.equivalent_frames).filter(Number.isFinite);
  return v.length ? { value: v.reduce((a, b) => a + b, 0) / v.length, capped: e.some((x) => x.capped) } : null;
}
const KEY = 'astroverity-verification';
export const saveLocal = (d: VerificationData) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* quota */ } };
export const loadLocal = (): VerificationData => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
