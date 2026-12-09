/** Pure numeric kernels of the in-browser DEMO engine (edge-preserving denoise, glow removal, stacking, trust maps).
 *  These are lightweight stand-ins so the UI is fully usable before the AI backend is connected. */
export type Planes = Float32Array[];

export function luminance(p: Planes): Float32Array {
  const n = p[0].length, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = (p[0][i] + p[1][i] + p[2][i]) / 3;
  return L;
}
export function median(a: ArrayLike<number>): number {
  const s = Array.from(a).sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : 0;
}
export function sampleStride(a: Float32Array, max = 200000): number[] {
  const step = Math.max(1, Math.floor(a.length / max)), o: number[] = [];
  for (let i = 0; i < a.length; i += step) o.push(a[i]);
  return o;
}
export function percentile(a: Float32Array, q: number): number {
  const s = sampleStride(a).sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))] ?? 0;
}
/** Noise sigma from the high-pass residual (x - mean of 4 neighbours): robust (MAD) and star-insensitive. */
export function estimateNoise(p: Float32Array, w: number, h: number): number {
  const d: number[] = [];
  const step = Math.max(1, Math.floor((w * h) / 120000));
  for (let i = 0; i < w * h; i += step) {
    const x = i % w, y = (i / w) | 0;
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
    d.push(p[i] - 0.25 * (p[i - 1] + p[i + 1] + p[i - w] + p[i + w]));
  }
  if (!d.length) return 0.01;
  const m = median(d);
  const mad = median(d.map((v) => Math.abs(v - m)));
  return Math.max((1.4826 * mad) / Math.sqrt(1.25), 1e-6);
}

const LUT_N = 2048, LUT_MAX = 9;
const EXP_LUT = (() => { const t = new Float32Array(LUT_N + 1); for (let i = 0; i <= LUT_N; i++) t[i] = Math.exp((-i * LUT_MAX) / LUT_N); return t; })();

export interface BilateralResult { planes: Planes; neff: Float32Array }
/** Luminance-guided bilateral filter applied jointly to the 3 planes; also returns the effective sample count per pixel. */
export function bilateral(src: Planes, w: number, h: number, sigma: number, opts: { radius?: number; k?: number; passes?: number } = {}, progress?: (f: number) => void): BilateralResult {
  const r = opts.radius ?? 2, k = opts.k ?? 2.2, passes = opts.passes ?? 2;
  const n = w * h;
  let cur = src.map((p) => Float32Array.from(p));
  let neff = new Float32Array(n);
  const spatial: number[] = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) spatial.push(Math.exp(-(dx * dx + dy * dy) / (2 * (r * 0.75) ** 2)));
  const inv2 = 1 / (2 * (k * sigma) ** 2);
  for (let pass = 0; pass < passes; pass++) {
    const L = luminance(cur);
    const out = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, c = L[i];
        let sw = 0, sw2 = 0, a0 = 0, a1 = 0, a2 = 0, s = 0;
        for (let dy = -r; dy <= r; dy++) {
          const yy = Math.min(h - 1, Math.max(0, y + dy)) * w;
          for (let dx = -r; dx <= r; dx++, s++) {
            const j = yy + Math.min(w - 1, Math.max(0, x + dx));
            const d = L[j] - c;
            const t = Math.min(LUT_N, ((d * d * inv2 * LUT_N) / LUT_MAX) | 0);
            const wt = EXP_LUT[t] * spatial[s];
            sw += wt; sw2 += wt * wt; a0 += wt * cur[0][j]; a1 += wt * cur[1][j]; a2 += wt * cur[2][j];
          }
        }
        out[0][i] = a0 / sw; out[1][i] = a1 / sw; out[2][i] = a2 / sw;
        if (pass === passes - 1) neff[i] = (sw * sw) / sw2;
      }
      if (progress && (y & 31) === 0) progress((pass + y / h) / passes);
    }
    cur = out;
  }
  progress?.(1);
  return { planes: cur, neff };
}

/** Smooth additive sky model: low percentile per tile (objects excluded), bilinear upsample. */
export function estimateBackground(p: Float32Array, w: number, h: number, grid = 8): Float32Array {
  const gx = Math.max(2, Math.min(grid, Math.floor(w / 24))), gy = Math.max(2, Math.min(grid, Math.floor(h / 24)));
  const med = median(sampleStride(p, 50000));
  const coarse = new Float32Array(gx * gy);
  for (let ty = 0; ty < gy; ty++) for (let tx = 0; tx < gx; tx++) {
    const x0 = Math.floor((tx * w) / gx), x1 = Math.floor(((tx + 1) * w) / gx), y0 = Math.floor((ty * h) / gy), y1 = Math.floor(((ty + 1) * h) / gy);
    const v: number[] = [];
    const sx = Math.max(1, Math.floor((x1 - x0) / 40)), sy = Math.max(1, Math.floor((y1 - y0) / 40));
    for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) v.push(p[y * w + x]);
    v.sort((a, b) => a - b);
    coarse[ty * gx + tx] = v.length ? v[Math.floor(v.length * 0.3)] : med;
  }
  const bg = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gy - 1.001, Math.max(0, ((y + 0.5) / h) * gy - 0.5)), iy = Math.floor(fy), ty = fy - iy;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gx - 1.001, Math.max(0, ((x + 0.5) / w) * gx - 0.5)), ix = Math.floor(fx), tx = fx - ix;
      const a = coarse[iy * gx + ix], b = coarse[iy * gx + ix + 1], c = coarse[(iy + 1) * gx + ix], d = coarse[(iy + 1) * gx + ix + 1];
      bg[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return bg;
}
export function flatten(p: Float32Array, bg: Float32Array): Float32Array {
  let m = 0; for (let i = 0; i < bg.length; i += 7) m += bg[i];
  m /= Math.ceil(bg.length / 7);
  const o = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) o[i] = p[i] - bg[i] + m;
  return o;
}

export interface TrustMaps { prov: Uint8Array; unc: Float32Array; pct: { measured: number; denoised: number; inpainted: number; uncertain: number }; medianUnc: number }
/** Demo heuristics: measured = bright & barely changed, uncertain = large change with little support, else denoised. */
export function classify(before: Planes, after: Planes, neff: Float32Array, sigma: number, bgLevel: number): TrustMaps {
  const n = neff.length, Lb = luminance(before), La = luminance(after);
  const prov = new Uint8Array(n), unc = new Float32Array(n);
  const c = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const change = Math.abs(La[i] - Lb[i]) / sigma;
    unc[i] = Math.min(1, 1 / Math.sqrt(Math.max(neff[i], 1)));
    let k = 1;
    if (change < 0.8 && La[i] > bgLevel + 5 * sigma) k = 0;
    else if (neff[i] < 6 && change > 1.6) k = 3;
    prov[i] = k; c[k]++;
  }
  const pct = (v: number) => (100 * v) / n;
  return { prov, unc, pct: { measured: pct(c[0]), denoised: pct(c[1]), inpainted: pct(c[2]), uncertain: pct(c[3]) }, medianUnc: median(sampleStride(unc, 40000)) };
}

/** Mean stack with per-pixel 3-sigma clipping (frames must already be aligned and the same size). */
export function stackFrames(frames: Planes[], w: number, h: number, sigma: number): { planes: Planes; rejectedPct: number } {
  const n = w * h, F = frames.length;
  if (F === 1) return { planes: frames[0], rejectedPct: 0 };
  const out = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  let rej = 0;
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) {
    let s = 0; for (let f = 0; f < F; f++) s += frames[f][c][i];
    const m = s / F;
    let s2 = 0, cnt = 0;
    const lim = 3 * Math.max(sigma, 1e-6) * 1.2 + 0.02 * Math.abs(m);
    for (let f = 0; f < F; f++) { const v = frames[f][c][i]; if (Math.abs(v - m) <= lim) { s2 += v; cnt++; } else rej++; }
    out[c][i] = cnt ? s2 / cnt : m;
  }
  return { planes: out, rejectedPct: (100 * rej) / (n * 3 * F) };
}

export function downscale(p: Planes, w: number, h: number, maxSide: number): { planes: Planes; w: number; h: number } {
  const f = Math.max(w, h) / maxSide;
  if (f <= 1) return { planes: p, w, h };
  const nw = Math.floor(w / f), nh = Math.floor(h / f);
  const out: Float32Array[] = p.map(() => new Float32Array(nw * nh));
  const cache = new Map<Float32Array, Float32Array>();
  p.forEach((pl, c) => {
    if (cache.has(pl)) { out[c] = cache.get(pl)!; return; }
    for (let y = 0; y < nh; y++) {
      const y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.floor((y + 1) * f));
      for (let x = 0; x < nw; x++) {
        const x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.floor((x + 1) * f));
        let s = 0, k = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s += pl[yy * w + xx]; k++; }
        out[c][y * nw + x] = s / k;
      }
    }
    cache.set(pl, out[c]);
  });
  return { planes: out, w: nw, h: nh };
}
