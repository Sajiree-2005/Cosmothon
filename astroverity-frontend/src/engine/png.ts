import type { Planes } from './demoCore';
import { percentile, luminance } from './demoCore';

export interface Stretch { lo: number; hi: number; beta: number; enabled: boolean }

export function computeStretch(p: Planes, linear: boolean): Stretch {
  if (!linear) return { lo: 0, hi: 1, beta: 1, enabled: false };
  const L = luminance(p);
  return { lo: percentile(L, 0.01), hi: Math.max(percentile(L, 0.997), percentile(L, 0.5) + 1e-6), beta: 40, enabled: true };
}
export function planesToImageData(p: Planes, w: number, h: number, s: Stretch): ImageData {
  const out = new Uint8ClampedArray(w * h * 4);
  const span = Math.max(s.hi - s.lo, 1e-9), norm = Math.asinh(s.beta);
  // neutral background: subtract per-channel median offsets for linear data
  let off = [0, 0, 0];
  if (s.enabled) {
    const m = p.map((pl) => percentile(pl, 0.5)); const mm = (m[0] + m[1] + m[2]) / 3;
    off = m.map((v) => v - mm);
  }
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) {
      let v = p[c][i];
      if (s.enabled) { v = Math.max(0, (v - off[c] - s.lo) / span); v = Math.asinh(s.beta * v) / norm; }
      out[i * 4 + c] = Math.max(0, Math.min(255, v * 255));
    }
    out[i * 4 + 3] = 255;
  }
  return new ImageData(out, w, h);
}
const PAL: [number, number, number][] = [[52, 211, 120], [90, 130, 230], [235, 70, 80], [250, 190, 40]];
export function provenanceToImageData(prov: Uint8Array, w: number, h: number): ImageData {
  const o = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const c = PAL[prov[i]] ?? PAL[1]; o[i * 4] = c[0]; o[i * 4 + 1] = c[1]; o[i * 4 + 2] = c[2]; o[i * 4 + 3] = 255; }
  return new ImageData(o, w, h);
}
const MAGMA: [number, number, number][] = [[0, 0, 4], [40, 17, 89], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
export function uncertaintyToImageData(u: Float32Array, w: number, h: number): ImageData {
  const o = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const t = Math.min(1, Math.max(0, u[i])) * (MAGMA.length - 1), k = Math.min(MAGMA.length - 2, Math.floor(t)), f = t - k;
    for (let c = 0; c < 3; c++) o[i * 4 + c] = MAGMA[k][c] * (1 - f) + MAGMA[k + 1][c] * f;
    o[i * 4 + 3] = 255;
  }
  return new ImageData(o, w, h);
}
export async function imageDataToBlob(img: ImageData, type = 'image/png'): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext('2d')!.putImageData(img, 0, 0);
    return c.convertToBlob({ type });
  }
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG encoding failed'))), type));
}
