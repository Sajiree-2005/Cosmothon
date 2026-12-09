import { mulberry32, gauss } from '@/lib/utils';
import { writeFits } from './fitsWriter';

/** Procedural, noisy, linear night-sky frame (stars, nebula, glow gradient, a satellite trail, hot pixels, Poisson-Gaussian noise). */
export function makeSamplePlanes(w = 1280, h = 800, seed = 11) {
  const rnd = mulberry32(seed), n = w * h;
  const sig = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const col = [[1, 0.92, 0.85], [0.8, 0.95, 1], [1, 0.7, 0.8]];
  // nebula: sum of anisotropic blobs with fbm-like modulation
  const blobs = Array.from({ length: 7 }, () => ({ x: rnd() * w, y: rnd() * h, sx: 70 + rnd() * 160, sy: 50 + rnd() * 110, a: 0.03 + rnd() * 0.07, ang: rnd() * 3, c: col[(rnd() * 3) | 0] }));
  for (const b of blobs) {
    const ca = Math.cos(b.ang), sa = Math.sin(b.ang);
    const x0 = Math.max(0, Math.floor(b.x - 4 * b.sx)), x1 = Math.min(w, Math.ceil(b.x + 4 * b.sx)), y0 = Math.max(0, Math.floor(b.y - 4 * b.sx)), y1 = Math.min(h, Math.ceil(b.y + 4 * b.sx));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const dx = x - b.x, dy = y - b.y, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
      const g = Math.exp(-(u * u) / (2 * b.sx * b.sx) - (v * v) / (2 * b.sy * b.sy)) * (0.75 + 0.25 * Math.sin(x * 0.045 + y * 0.03) * Math.cos(y * 0.06));
      for (let c = 0; c < 3; c++) sig[c][y * w + x] += b.a * g * b.c[c];
    }
  }
  // stars
  const stars = Math.floor(n / 2600);
  for (let s = 0; s < stars; s++) {
    const x = rnd() * w, y = rnd() * h, f = Math.pow(10, -1.2 + rnd() * 2.6) * 0.5, sg = 1.1 + rnd() * 0.7, tint = [1, 0.85 + rnd() * 0.15, 0.7 + rnd() * 0.3];
    const r = Math.ceil(4 * sg);
    for (let yy = Math.max(0, Math.floor(y - r)); yy < Math.min(h, Math.ceil(y + r)); yy++) for (let xx = Math.max(0, Math.floor(x - r)); xx < Math.min(w, Math.ceil(x + r)); xx++) {
      const g = (f * Math.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * sg * sg))) / (2 * Math.PI * sg * sg);
      for (let c = 0; c < 3; c++) sig[c][yy * w + xx] += g * tint[c];
    }
  }
  // satellite trail
  const ang = -0.35, ox = w * 0.1, oy = h * 0.8;
  for (let t = 0; t < w * 1.2; t += 0.5) {
    const x = ox + t * Math.cos(ang), y = oy + t * Math.sin(ang);
    for (let k = -2; k <= 2; k++) { const xx = Math.round(x), yy = Math.round(y + k); if (xx >= 0 && xx < w && yy >= 0 && yy < h) for (let c = 0; c < 3; c++) sig[c][yy * w + xx] += 0.05 * Math.exp(-(k * k) / 1.6); }
  }
  // glow gradient + noise (variance = a*signal + b)
  const a = 0.0018, b = 2.5e-5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, glow = 0.06 + 0.1 * (x / w) * 0.8 + 0.12 * Math.exp(-((x - w * 0.15) ** 2 + (y - h * 1.05) ** 2) / (2 * (h * 0.55) ** 2));
    for (let c = 0; c < 3; c++) { const s = sig[c][i] + glow * (0.9 + 0.1 * c); sig[c][i] = s + gauss(rnd) * Math.sqrt(a * s + b); }
  }
  for (let k = 0; k < 40; k++) { const i = Math.floor(rnd() * n); for (let c = 0; c < 3; c++) sig[c][i] += 0.3 + rnd() * 0.5; }
  return { planes: sig, w, h };
}
export function makeSampleFile(seed = 11): File {
  const { planes, w, h } = makeSamplePlanes(1280, 800, seed);
  return new File([writeFits(planes, w, h, { OBJECT: 'Synthetic sample sky' })], `sample_sky_${seed}.fits`, { type: 'application/fits' });
}
