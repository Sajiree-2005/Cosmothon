import { mulberry32, gauss } from '@/lib/utils';
import { writeFits } from './fitsWriter';

export interface Scene { w: number; h: number; clean: Float32Array[] }
const COL = [[1, 0.92, 0.85], [0.8, 0.95, 1], [1, 0.7, 0.8]];
/** Noise-free synthetic night sky: nebula blobs, stars, sky glow. Linear units. */
export function makeScene(w = 1024, h = 640, seed = 11): Scene {
  const rnd = mulberry32(seed), n = w * h, sig = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const blobs = Array.from({ length: 7 }, () => ({ x: rnd() * w, y: rnd() * h, sx: 60 + rnd() * 140, sy: 40 + rnd() * 100, a: 0.03 + rnd() * 0.07, ang: rnd() * 3, c: COL[(rnd() * 3) | 0] }));
  for (const b of blobs) {
    const ca = Math.cos(b.ang), sa = Math.sin(b.ang), R = 4 * Math.max(b.sx, b.sy);
    for (let y = Math.max(0, b.y - R | 0); y < Math.min(h, b.y + R); y++) for (let x = Math.max(0, b.x - R | 0); x < Math.min(w, b.x + R); x++) {
      const dx = x - b.x, dy = y - b.y, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
      const g = Math.exp(-(u * u) / (2 * b.sx * b.sx) - (v * v) / (2 * b.sy * b.sy)) * (0.75 + 0.25 * Math.sin(x * 0.045 + y * 0.03) * Math.cos(y * 0.06));
      for (let c = 0; c < 3; c++) sig[c][y * w + x] += b.a * g * b.c[c];
    }
  }
  const stars = Math.floor(n / 2200);
  for (let s = 0; s < stars; s++) {
    const x = rnd() * w, y = rnd() * h, f = Math.pow(10, -1.2 + rnd() * 2.6) * 0.5, sg = 1.1 + rnd() * 0.7, tint = [1, 0.85 + rnd() * 0.15, 0.7 + rnd() * 0.3], r = Math.ceil(4 * sg);
    for (let yy = Math.max(0, Math.floor(y - r)); yy < Math.min(h, Math.ceil(y + r)); yy++) for (let xx = Math.max(0, Math.floor(x - r)); xx < Math.min(w, Math.ceil(x + r)); xx++) {
      const g = (f * Math.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * sg * sg))) / (2 * Math.PI * sg * sg);
      for (let c = 0; c < 3; c++) sig[c][yy * w + xx] += g * tint[c];
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const glow = 0.03 + 0.04 * (x / w) + 0.07 * Math.exp(-((x - w * 0.15) ** 2 + (y - h * 1.05) ** 2) / (2 * (h * 0.55) ** 2));
    for (let c = 0; c < 3; c++) sig[c][y * w + x] += glow * (0.9 + 0.1 * c);
  }
  return { w, h, clean: sig };
}
export const NOISE_A = 0.0018, NOISE_B = 2.5e-5;
/** One noisy exposure of the scene, optionally drifted by (dx,dy) pixels and crossed by a satellite trail. */
export function renderFrame(scene: Scene, seed: number, dx = 0, dy = 0, trail = false): Float32Array[] {
  const { w, h, clean } = scene, rnd = mulberry32(seed), n = w * h, out = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(w - 1, Math.max(0, x + dx)), sy = Math.min(h - 1, Math.max(0, y + dy)), i = y * w + x, j = sy * w + sx;
    for (let c = 0; c < 3; c++) { const s = clean[c][j]; out[c][i] = s + gauss(rnd) * Math.sqrt(NOISE_A * s + NOISE_B); }
  }
  if (trail) {
    const ang = -0.35, ox = w * 0.08, oy = h * 0.82;
    for (let t = 0; t < w * 1.2; t += 0.5) { const x = ox + t * Math.cos(ang), y = oy + t * Math.sin(ang); for (let k = -2; k <= 2; k++) { const xx = Math.round(x), yy = Math.round(y + k); if (xx >= 0 && xx < w && yy >= 0 && yy < h) for (let c = 0; c < 3; c++) out[c][yy * w + xx] += 0.12 * Math.exp(-(k * k) / 1.6); } }
  }
  for (let k = 0; k < 24; k++) { const i = Math.floor(rnd() * n); for (let c = 0; c < 3; c++) out[c][i] += 0.25 + rnd() * 0.4; }
  return out;
}
const toFile = (planes: Float32Array[], w: number, h: number, name: string, obj: string) => new File([writeFits(planes, w, h, { OBJECT: obj })], name, { type: 'application/fits' });
/** Dimensions of the built-in samples. `?ss=s` (hidden, used by the test-suite) selects a small size. */
export const sampleDims = (): [number, number] => (typeof location !== 'undefined' && new URLSearchParams(location.search).get('ss') === 's' ? [512, 320] : [1024, 640]);
export function sampleSingle(seed = 11): File[] { const [W, H] = sampleDims(); const sc = makeScene(W, H, seed); return [toFile(renderFrame(sc, seed + 1, 0, 0, true), sc.w, sc.h, `sample_sky_${seed}.fits`, 'Synthetic sample sky')]; }
export function sampleStack(n = 8, seed = 11): File[] {
  const [W, H] = sampleDims(); const sc = makeScene(W, H, seed), rnd = mulberry32(seed + 5); let dx = 0, dy = 0;
  return Array.from({ length: n }, (_, i) => { dx += Math.round((rnd() - 0.5) * 6); dy += Math.round((rnd() - 0.5) * 6); return toFile(renderFrame(sc, seed * 100 + i, dx, dy, i === 3), sc.w, sc.h, `sample_stack_${String(i + 1).padStart(2, '0')}.fits`, 'Synthetic sample stack'); });
}
