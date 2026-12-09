// @vitest-environment node
import { describe, expect, it, beforeAll } from 'vitest';
import { makeSampleFile } from '@/engine/sample';
import { loadImage } from '@/engine/imageIO';
import { parseFits } from '@/engine/fits';

const out: any[] = [];
beforeAll(async () => {
  (globalThis as any).self = { postMessage: (m: any) => out.push(m) };
  (globalThis as any).ImageData = class { data: Uint8ClampedArray; width: number; height: number; constructor(d: Uint8ClampedArray, w: number, h: number) { this.data = d; this.width = w; this.height = h; } };
  (globalThis as any).OffscreenCanvas = class { constructor(public w: number, public h: number) {} getContext() { return { putImageData() {} }; } async convertToBlob() { return new Blob([new Uint8Array(this.w * this.h)], { type: 'image/png' }); } };
  await import('@/engine/demo.worker');
});

describe('demo worker end to end (sample sky -> cleaned result)', () => {
  it('loads the generated sample as linear FITS', async () => {
    const f = makeSampleFile(7); const im = await loadImage(f, 1800);
    expect(f.name.endsWith('.fits')).toBe(true); expect(im.linear).toBe(true); expect([im.w, im.h]).toEqual([1280, 800]);
    const parsed = parseFits(await f.arrayBuffer()); expect(parsed.planes.length).toBe(3);
  }, 30000);
  it('runs single-frame cleaning and reports trust classes', async () => {
    out.length = 0; const im = await loadImage(makeSampleFile(7), 640);
    await (globalThis as any).self.onmessage({ data: { type: 'run', frames: [{ planes: im.planes, w: im.w, h: im.h }], linear: true, options: { removeTrails: true, flattenBackground: true }, name: 'x.fits' } });
    const done = out.find((m) => m.type === 'done'); expect(done, JSON.stringify(out.find((m) => m.type === 'error'))).toBeTruthy();
    expect(['before', 'after', 'provenance', 'uncertainty', 'background', 'fits'].every((k) => done.blobs[k].size > 0)).toBe(true);
    const r = done.report; expect(r.pixels_measured_pct + r.pixels_denoised_pct + r.pixels_inpainted_pct + r.pixels_uncertain_pct).toBeCloseTo(100, 3);
    expect(r.noise_sigma_before).toBeGreaterThan(0); expect(out.filter((m) => m.type === 'stage').map((m) => m.stage)).toEqual(expect.arrayContaining(['denoise', 'background', 'verify']));
    const fits = parseFits(await done.blobs.fits.arrayBuffer()); expect([fits.width, fits.height]).toEqual([im.w, im.h]);
  }, 60000);
  it('stacks frames and rejects size mismatches', async () => {
    out.length = 0; const a = await loadImage(makeSampleFile(7), 320), b = await loadImage(makeSampleFile(8), 320);
    await (globalThis as any).self.onmessage({ data: { type: 'run', frames: [a, b].map((x) => ({ planes: x.planes, w: x.w, h: x.h })), linear: true, options: { removeTrails: false, flattenBackground: false }, name: 's.fits' } });
    expect(out.find((m) => m.type === 'done').report.mode).toBe('stack');
    out.length = 0; const c = await loadImage(makeSampleFile(9), 200);
    await (globalThis as any).self.onmessage({ data: { type: 'run', frames: [{ planes: a.planes, w: a.w, h: a.h }, { planes: c.planes, w: c.w, h: c.h }], linear: true, options: { removeTrails: false, flattenBackground: false }, name: 's.fits' } });
    expect(out.find((m) => m.type === 'error').message).toMatch(/same size/);
  }, 60000);
});
