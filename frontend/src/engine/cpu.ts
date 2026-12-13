/** CPU helpers for the preview engine: statistics, noise model, alignment, sigma-clipped stacking, glow model. */
export type Planes = Float32Array[];

export function percentile(a: Float32Array, q: number, max = 200000): number {
  const step = Math.max(1, Math.floor(a.length / max)), s: number[] = [];
  for (let i = 0; i < a.length; i += step) s.push(a[i]);
  s.sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))] ?? 0;
}
export function median(a: ArrayLike<number>): number { const s = Array.from(a).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; }
export const lum = (p: Planes): Float32Array => { const n = p[0].length, L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = (p[0][i] + p[1][i] + p[2][i]) / 3; return L; };

export interface NoiseModel { a: [number, number, number]; b: [number, number, number]; sky: number }
/** Per-channel Poisson-Gaussian model var = a*x + b from a robust high-pass residual binned by local brightness. */
export function fitNoise(p: Planes, w: number, h: number): NoiseModel {
  const a: number[] = [], b: number[] = [];
  const seen = new Map<Float32Array, [number, number]>();
  for (const pl of p) {
    if (seen.has(pl)) { const v = seen.get(pl)!; a.push(v[0]); b.push(v[1]); continue; }
    const bins = 24, step = Math.max(1, Math.floor((w * h) / 160000));
    const lv: number[] = [], rs: number[] = [];
    for (let i = w + 1; i < w * h - w - 1; i += step) {
      const x = i % w; if (x < 1 || x >= w - 1) continue;
      lv.push((pl[i] + pl[i - 1] + pl[i + 1] + pl[i - w] + pl[i + w]) / 5); rs.push(pl[i] - 0.25 * (pl[i - 1] + pl[i + 1] + pl[i - w] + pl[i + w]));
    }
    const idx = lv.map((_, i) => i).sort((i, j) => lv[i] - lv[j]);
    const L: number[] = [], V: number[] = [], W: number[] = [];
    const per = Math.floor(idx.length * 0.97 / bins);
    for (let k = 0; k < bins; k++) {
      const sel = idx.slice(k * per, (k + 1) * per); if (sel.length < 50) continue;
      const r = sel.map((i) => rs[i]); const m = median(r); const mad = median(r.map((v) => Math.abs(v - m)));
      const s = (1.4826 * mad) / Math.sqrt(1.25); L.push(median(sel.map((i) => lv[i]))); V.push(s * s); W.push(sel.length);
    }
    // weighted LS for V = a*L + b with a,b >= 0
    let sw = 0, sl = 0, sv = 0, sll = 0, slv = 0;
    for (let i = 0; i < L.length; i++) { const wi = W[i]; sw += wi; sl += wi * L[i]; sv += wi * V[i]; sll += wi * L[i] * L[i]; slv += wi * L[i] * V[i]; }
    let A = (sw * slv - sl * sv) / Math.max(sw * sll - sl * sl, 1e-18), B = (sv - A * sl) / sw;
    if (A < 1e-7) { A = 1e-7; B = Math.max(sv / sw - A * (sl / sw), 1e-9); }
    if (B < 1e-9) { B = 1e-9; A = Math.max(slv / Math.max(sll, 1e-18), 1e-7); }
    seen.set(pl, [A, B]); a.push(A); b.push(B);
  }
  return { a: a as [number, number, number], b: b as [number, number, number], sky: median(sampleLum(p)) };
}
function sampleLum(p: Planes): number[] { const L = lum(p), step = Math.max(1, Math.floor(L.length / 50000)), o: number[] = []; for (let i = 0; i < L.length; i += step) o.push(L[i]); return o; }

function solveLS(X: number[][], y: number[]): number[] {
  const n = X[0].length, A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (let r = 0; r < X.length; r++) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += X[r][i] * X[r][j]; A[i][n] += X[r][i] * y[r]; }
  for (let i = 0; i < n; i++) A[i][i] += 1e-9;
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; const d = A[i][i] || 1e-12; for (let j = i; j <= n; j++) A[i][j] /= d; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i]; for (let j = i; j <= n; j++) A[r][j] -= f * A[i][j]; } }
  return A.map((row) => row[n]);
}
/** Smooth sky-glow model: low percentile per tile, robust quadratic surface (cannot follow nebulae), sampled on a small grid.
 *  `mean` is the median modelled level so the flattened sky keeps its typical brightness. */
export function glowGrid(p: Planes, w: number, h: number, gx = 8, gy = 6): { data: Float32Array; gx: number; gy: number; mean: [number, number, number] } {
  gx = Math.max(3, Math.min(gx, Math.floor(w / 24))); gy = Math.max(3, Math.min(gy, Math.floor(h / 24)));
  const OX = 12, OY = 8, data = new Float32Array(OX * OY * 4), mean: number[] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const pl = p[c], U: number[][] = [], V: number[] = [];
    for (let ty = 0; ty < gy; ty++) for (let tx = 0; tx < gx; tx++) {
      const x0 = Math.floor((tx * w) / gx), x1 = Math.floor(((tx + 1) * w) / gx), y0 = Math.floor((ty * h) / gy), y1 = Math.floor(((ty + 1) * h) / gy);
      const sx = Math.max(1, Math.floor((x1 - x0) / 32)), sy = Math.max(1, Math.floor((y1 - y0) / 32)), v: number[] = [];
      for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) v.push(pl[y * w + x]);
      v.sort((u, z) => u - z); const u = (tx + 0.5) / gx, t = (ty + 0.5) / gy; U.push([1, u, t, u * u, u * t, t * t]); V.push(v[Math.floor(v.length * 0.3)] ?? 0);
    }
    let keep = U.map((_, i) => i);
    let co = solveLS(U, V);
    for (let it = 0; it < 3; it++) {
      const res = V.map((v, i) => v - U[i].reduce((a, b, k) => a + b * co[k], 0)), kres = keep.map((i) => res[i]);
      const m = median(kres), sg = 1.4826 * median(kres.map((r) => Math.abs(r - m))) + 1e-9;
      keep = res.map((r, i) => (r < m + 2 * sg ? i : -1)).filter((i) => i >= 0); if (keep.length < 8) break;
      co = solveLS(keep.map((i) => U[i]), keep.map((i) => V[i]));
    }
    const vs: number[] = [];
    for (let j = 0; j < OY; j++) for (let i = 0; i < OX; i++) { const u = (i + 0.5) / OX, t = (j + 0.5) / OY, v = co[0] + co[1] * u + co[2] * t + co[3] * u * u + co[4] * u * t + co[5] * t * t; data[(j * OX + i) * 4 + c] = v; vs.push(v); }
    vs.sort((a, b) => a - b); mean[c] = vs[vs.length >> 1];
  }
  for (let i = 0; i < OX * OY; i++) data[i * 4 + 3] = 1;
  return { data, gx: OX, gy: OY, mean: mean as [number, number, number] };
}

/** Integer translation of `img` relative to `ref` by normalised cross-correlation on a coarse then fine grid. */
export function findShift(ref: Float32Array, img: Float32Array, w: number, h: number, maxShift = 24): [number, number] {
  const f = Math.max(2, Math.round(Math.max(w, h) / 360));
  const cw = Math.floor(w / f), ch = Math.floor(h / f);
  const small = (s: Float32Array) => { const o = new Float32Array(cw * ch); for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let t = 0; for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) t += s[(y * f + j) * w + x * f + i]; o[y * cw + x] = t / (f * f); } return o; };
  const hp = (s: Float32Array) => { const o = new Float32Array(s.length); for (let y = 2; y < ch - 2; y++) for (let x = 2; x < cw - 2; x++) { const i = y * cw + x; o[i] = s[i] - (s[i - 1] + s[i + 1] + s[i - cw] + s[i + cw] + s[i - 2] + s[i + 2] + s[i - 2 * cw] + s[i + 2 * cw]) / 8; } return o; };
  const A = hp(small(ref)), B = hp(small(img));
  const ms = Math.min(Math.ceil(maxShift / f), Math.floor(Math.min(cw, ch) / 4));
  const score = (dx: number, dy: number) => { let s = 0, na = 0, nb = 0; for (let y = 4 + ms; y < ch - 4 - ms; y++) for (let x = 4 + ms; x < cw - 4 - ms; x++) { const a = A[y * cw + x], b = B[(y + dy) * cw + x + dx]; s += a * b; na += a * a; nb += b * b; } return s / Math.sqrt(na * nb + 1e-30); };
  let best = -2, bx = 0, by = 0;
  for (let dy = -ms; dy <= ms; dy++) for (let dx = -ms; dx <= ms; dx++) { const v = score(dx, dy); if (v > best) { best = v; bx = dx; by = dy; } }
  if (f === 1) return [bx, by];
  // refine at full resolution on a central crop
  const cx0 = Math.floor(w * 0.25), cx1 = Math.floor(w * 0.75), cy0 = Math.floor(h * 0.25), cy1 = Math.floor(h * 0.75);
  const full = (dx: number, dy: number) => { let s = 0, na = 0, nb = 0; for (let y = cy0; y < cy1; y += 2) for (let x = cx0; x < cx1; x += 2) { const i = y * w + x, j = (y + dy) * w + x + dx; const a = ref[i] - (ref[i - 1] + ref[i + 1] + ref[i - w] + ref[i + w]) / 4, b = img[j] - (img[j - 1] + img[j + 1] + img[j - w] + img[j + w]) / 4; s += a * b; na += a * a; nb += b * b; } return s / Math.sqrt(na * nb + 1e-30); };
  let fb = -2, fx = bx * f, fy = by * f;
  for (let dy = by * f - f; dy <= by * f + f; dy++) for (let dx = bx * f - f; dx <= bx * f + f; dx++) { const v = full(dx, dy); if (v > fb) { fb = v; fx = dx; fy = dy; } }
  return [fx, fy];
}

export interface StackResult { planes: Planes; rejectedPct: number; outlierFrames: number; shifts: [number, number][] }
/** Align (translation) then sigma-clipped mean. Pixels outside a frame after shifting are ignored for that frame. */
export function alignAndStack(frames: Planes[], w: number, h: number, noise: { a: ArrayLike<number>; b: ArrayLike<number> }, align = true): StackResult {
  const F = frames.length, n = w * h, L0 = lum(frames[0]);
  const shifts: [number, number][] = frames.map((fr, i) => (i === 0 || !align ? [0, 0] : findShift(L0, lum(fr), w, h)));
  const out: Planes = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const rejFrame = new Float64Array(F), cntFrame = new Float64Array(F);
  let rej = 0, tot = 0;
  const vals = new Float32Array(F), who = new Int32Array(F);
  for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let k = 0;
    for (let f = 0; f < F; f++) { const sx = x + shifts[f][0], sy = y + shifts[f][1]; if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue; vals[k] = frames[f][c][sy * w + sx]; who[k++] = f; }
    if (k === 0) { out[c][y * w + x] = 0; continue; }
    // median-based robust centre, then clip
    const tmp = Array.from(vals.subarray(0, k)).sort((u, v) => u - v); const med = tmp[k >> 1];
    const lim = 3.4 * Math.sqrt(noise.a[c] * Math.max(med, 0) + noise.b[c]) + 0.012 * Math.abs(med);
    let s = 0, m = 0;
    for (let i = 0; i < k; i++) { const bad = Math.abs(vals[i] - med) > lim; cntFrame[who[i]]++; if (bad) { rej++; rejFrame[who[i]]++; } else { s += vals[i]; m++; } tot++; }
    out[c][y * w + x] = m ? s / m : med;
  }
  const fr = Array.from(rejFrame, (r, i) => r / Math.max(cntFrame[i], 1)), mf = median(fr);
  return { planes: out, rejectedPct: (100 * rej) / Math.max(tot, 1), outlierFrames: fr.filter((v) => v > Math.max(3 * mf, 0.004)).length, shifts };
}

export function downscale(p: Planes, w: number, h: number, maxSide: number) {
  const f = Math.max(w, h) / maxSide; if (f <= 1) return { planes: p, w, h };
  const nw = Math.floor(w / f), nh = Math.floor(h / f); const cache = new Map<Float32Array, Float32Array>();
  const out = p.map((pl) => {
    if (cache.has(pl)) return cache.get(pl)!;
    const o = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) { const y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.floor((y + 1) * f)); for (let x = 0; x < nw; x++) { const x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.floor((x + 1) * f)); let s = 0, k = 0; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { s += pl[j * w + i]; k++; } o[y * nw + x] = s / k; } }
    cache.set(pl, o); return o;
  });
  return { planes: out, w: nw, h: nh };
}

/** Auto stretch: black just below the sky, white at the star-light percentile, beta chosen so the sky lands at ~22% brightness. */
export function autoStretch(L: Float32Array): { black: number; white: number; beta: number } {
  const med = percentile(L, 0.5), step = Math.max(1, Math.floor(L.length / 100000)), d: number[] = [];
  for (let i = 0; i < L.length; i += step) d.push(Math.abs(L[i] - med));
  const mad = 1.4826 * median(d);
  const white = Math.max(percentile(L, 0.9985), med + 10 * mad, med + 1e-5);
  const black = Math.max(percentile(L, 0.001), med - Math.min(3 * mad, 0.14 * (white - med)));
  const vm = Math.min(0.2, Math.max((med - black) / (white - black), 1e-4)); let lo = 1, hi = 600;
  for (let i = 0; i < 40; i++) { const b = Math.sqrt(lo * hi); if (Math.asinh(b * vm) / Math.asinh(b) > 0.22) hi = b; else lo = b; }
  return { black, white, beta: Math.min(600, Math.max(2, Math.sqrt(lo * hi))) };
}

export function cropPlanes(p: Planes, w: number, h: number, x0: number, y0: number, nw: number, nh: number): Planes {
  const cache = new Map<Float32Array, Float32Array>();
  return p.map((pl) => { if (cache.has(pl)) return cache.get(pl)!; const o = new Float32Array(nw * nh); for (let y = 0; y < nh; y++) o.set(pl.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + nw), y * nw); cache.set(pl, o); return o; });
}
