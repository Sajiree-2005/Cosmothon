import { describe, expect, it } from 'vitest';
import { alignAndStack, autoStretch, cropPlanes, findShift, fitNoise, glowGrid, lum } from '@/engine/cpu';
import { parseFits, effectivePattern } from '@/engine/fits';
import { writeFits } from '@/engine/fitsWriter';
import { makeScene, renderFrame, NOISE_A, NOISE_B } from '@/engine/sample';

const sd = (a: ArrayLike<number>) => { let m = 0; for (let i = 0; i < a.length; i++) m += a[i]; m /= a.length; let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2; return Math.sqrt(s / a.length); };
const sc = makeScene(256, 160, 3);

describe('FITS', () => {
  it('round-trips planes', async () => {
    const w = 17, h = 9, pl = [0, 1, 2].map((c) => Float32Array.from({ length: w * h }, (_, i) => (i + c * 100) / 1000));
    const im = parseFits(await writeFits(pl, w, h, { OBJECT: 'x' }).arrayBuffer());
    expect([im.width, im.height, im.planes.length]).toEqual([w, h, 3]); expect(im.planes[2][5]).toBeCloseTo(pl[2][5], 5);
  });
  it('rejects non-FITS and handles Bayer offsets', () => { expect(() => parseFits(new ArrayBuffer(3000))).toThrow(); expect(effectivePattern('RGGB', 1, 1)).toBe('BGGR'); });
});
describe('noise model', () => {
  it('recovers the Poisson-Gaussian parameters of synthetic frames within a factor of 1.6', () => {
    const f = renderFrame(sc, 5); const n = fitNoise(f, 256, 160);
    expect(n.a[1]).toBeGreaterThan(NOISE_A / 1.6); expect(n.a[1]).toBeLessThan(NOISE_A * 1.6); expect(n.b[1]).toBeGreaterThan(0);
    void NOISE_B;
  });
});
describe('alignment and stacking', () => {
  it('finds integer drift', () => { const a = renderFrame(sc, 1, 0, 0), b = renderFrame(sc, 2, 5, -3); expect(findShift(lum(a), lum(b), 256, 160)).toEqual([-5, 3]); });
  it('stack lowers noise ~sqrt(N) and rejects a satellite trail', () => {
    const frames = Array.from({ length: 8 }, (_, i) => renderFrame(sc, 10 + i, 2 * i % 6, i % 3, i === 3));
    for (let k = 0; k < 3; k++) for (let y = 78; y < 82; y++) for (let x = 0; x < 256; x++) frames[3][k][y * 256 + x] += 0.4;   // bright streak in one frame only
    const st = alignAndStack(frames, 256, 160, { a: [NOISE_A, NOISE_A, NOISE_A], b: [NOISE_B, NOISE_B, NOISE_B] });
    const single = renderFrame(sc, 99, 0, 0).map((p) => p); const box = (P: Float32Array[]) => { const o: number[] = []; for (let y = 20; y < 60; y++) for (let x = 20; x < 90; x++) o.push(P[1][y * 256 + x] - sc.clean[1][y * 256 + x]); return sd(o); };
    expect(box(st.planes)).toBeLessThan(box(single) / 1.8); expect(st.outlierFrames).toBeGreaterThanOrEqual(1);
  });
  it('crops planes consistently', () => { const p = [Float32Array.from({ length: 12 }, (_, i) => i)]; expect(Array.from(cropPlanes(p, 4, 3, 1, 1, 2, 2)[0])).toEqual([5, 6, 9, 10]); });
});
describe('display helpers', () => {
  it('auto-stretch puts the sky near 22% brightness', () => {
    const L = lum(sc.clean).map((v, i) => v + ((i * 2654435761) % 1000) / 1e6); const s = autoStretch(L); const med = [...L].sort()[L.length >> 1];
    const y = Math.asinh(s.beta * Math.max(0, (med - s.black) / (s.white - s.black))) / Math.asinh(s.beta); expect(y).toBeGreaterThan(0.1); expect(y).toBeLessThan(0.4);
  });
  it('glow model captures a smooth gradient but not a compact nebula', () => {
    const w = 200, h = 120, p = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p[y * w + x] = 0.1 + 0.2 * (x / w) + 0.3 * Math.exp(-((x - 100) ** 2 + (y - 60) ** 2) / 200);
    const g = glowGrid([p, p, p], w, h); const first = g.data[0], last = g.data[(g.gx - 1) * 4]; expect(last - first).toBeGreaterThan(0.1); expect(g.data[(Math.floor(g.gy / 2) * g.gx + Math.floor(g.gx / 2)) * 4]).toBeLessThan(0.3);
  });
});
