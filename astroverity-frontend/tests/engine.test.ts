import { describe, expect, it } from 'vitest';
import { parseFits, effectivePattern, normalizeLinear } from '@/engine/fits';
import { writeFits } from '@/engine/fitsWriter';
import { bilateral, estimateBackground, estimateNoise, flatten, stackFrames, luminance, classify } from '@/engine/demoCore';
import { gauss, mulberry32 } from '@/lib/utils';

const std = (a: Float32Array) => { let m = 0; for (const v of a) m += v; m /= a.length; let s = 0; for (const v of a) s += (v - m) ** 2; return Math.sqrt(s / a.length); };
const noisy = (w: number, h: number, sigma: number, seed: number, f: (x: number, y: number) => number = () => 0.3) => { const r = mulberry32(seed); const p = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p[y * w + x] = f(x, y) + gauss(r) * sigma; return p; };

describe('FITS', () => {
  it('round-trips a 3-plane float image', async () => {
    const w = 17, h = 9, planes = [0, 1, 2].map((c) => Float32Array.from({ length: w * h }, (_, i) => (i + c * 100) / 1000));
    const blob = writeFits(planes, w, h, { OBJECT: 'test' });
    const img = parseFits(await blob.arrayBuffer());
    expect([img.width, img.height, img.planes.length]).toEqual([w, h, 3]);
    for (let c = 0; c < 3; c++) for (let i = 0; i < w * h; i++) expect(img.planes[c][i]).toBeCloseTo(planes[c][i], 5);
    expect(img.header.OBJECT).toBe('test');
  });
  it('rejects non-FITS data', () => { expect(() => parseFits(new ArrayBuffer(3000))).toThrow(); });
  it('handles Bayer offsets', () => { expect(effectivePattern('RGGB', 1, 0)).toBe('GRBG'); expect(effectivePattern('RGGB', 0, 1)).toBe('GBRG'); expect(effectivePattern('RGGB', 1, 1)).toBe('BGGR'); });
  it('parses a 16-bit Bayer mosaic into half-size RGB planes', () => {
    const w = 8, h = 8, cards = ['SIMPLE  =                    T', 'BITPIX  =                   16', 'NAXIS   =                    2', 'NAXIS1  =                    8', 'NAXIS2  =                    8', "BAYERPAT= 'RGGB    '", "ROWORDER= 'TOP-DOWN'", 'BZERO   =                32768', 'END'].map((c) => c.padEnd(80)).join('');
    const buf = new ArrayBuffer(2880 * 2); const u8 = new Uint8Array(buf); u8.fill(32, 0, 2880); for (let i = 0; i < cards.length; i++) u8[i] = cards.charCodeAt(i);
    const dv = new DataView(buf, 2880);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = (y % 2 === 0 && x % 2 === 0) ? 1000 : (y % 2 === 1 && x % 2 === 1) ? 3000 : 2000; dv.setInt16((y * w + x) * 2, v - 32768, false); }
    const img = parseFits(buf);
    expect([img.width, img.height]).toEqual([4, 4]);
    expect(img.planes[0][0]).toBe(1000); expect(img.planes[1][0]).toBe(2000); expect(img.planes[2][0]).toBe(3000);
    const n = normalizeLinear(img.planes); expect(Math.max(...n[0])).toBeLessThanOrEqual(1.0001);
  });
});

describe('demo engine kernels', () => {
  it('estimates noise sigma', () => { expect(estimateNoise(noisy(160, 120, 0.02, 1), 160, 120)).toBeGreaterThan(0.017); expect(estimateNoise(noisy(160, 120, 0.02, 1), 160, 120)).toBeLessThan(0.023); });
  it('bilateral filter lowers noise but keeps a hard edge', () => {
    const w = 96, h = 64, f = (x: number) => (x < 48 ? 0.2 : 0.8);
    const p = noisy(w, h, 0.05, 2, f); const r = bilateral([p, p, p], w, h, 0.05);
    const flat = (a: Float32Array) => { const s: number[] = []; for (let y = 10; y < 54; y++) for (let x = 6; x < 38; x++) s.push(a[y * w + x]); return std(Float32Array.from(s)); };
    expect(flat(r.planes[0])).toBeLessThan(flat(p) * 0.6);
    const edge = r.planes[0][30 * w + 52] - r.planes[0][30 * w + 43]; expect(edge).toBeGreaterThan(0.5);
  });
  it('stacking k frames shrinks noise ~ sqrt(k)', () => {
    const w = 64, h = 64, fr = Array.from({ length: 16 }, (_, i) => { const p = noisy(w, h, 0.05, 10 + i); return [p, p, p]; });
    const s = stackFrames(fr, w, h, 0.05); expect(std(s.planes[0])).toBeLessThan(0.05 / 3);
  });
  it('removes a smooth gradient without erasing the mean level', () => {
    const w = 120, h = 90, p = noisy(w, h, 0.01, 3, (x, y) => 0.2 + 0.3 * (x / w));
    const bg = estimateBackground(p, w, h, 6); const out = flatten(p, bg);
    const col = (a: Float32Array, x: number) => { let s = 0; for (let y = 0; y < h; y++) s += a[y * w + x]; return s / h; };
    expect(Math.abs(col(out, 10) - col(out, 110))).toBeLessThan(0.05); expect(Math.abs(col(p, 10) - col(p, 110))).toBeGreaterThan(0.2);
  });
  it('classifies pixels into trust classes that sum to 100%', () => {
    const w = 40, h = 40, p = noisy(w, h, 0.02, 4); const r = bilateral([p, p, p], w, h, 0.02);
    const t = classify([p, p, p], r.planes, r.neff, 0.02, 0.3); const s = t.pct.measured + t.pct.denoised + t.pct.inpainted + t.pct.uncertain;
    expect(s).toBeCloseTo(100, 4); expect(luminance(r.planes).length).toBe(w * h);
  });
});
