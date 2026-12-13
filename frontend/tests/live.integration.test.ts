// @vitest-environment node
// Contract check of the real LiveApi client against a running backend. Skipped unless AV_LIVE_URL is set:
//   AV_LIVE_URL=http://127.0.0.1:8000 npx vitest run tests/live.integration.test.ts
// The backend may be the real service or its development engine; frames must be raw RGGB FITS the backend accepts.
import { describe, expect, it } from 'vitest';
import { LiveApi } from '@/api/live';
import { DEFAULT_OPTIONS } from '@/api/types';
import type { JobStatus } from '@/api/types';

const URL_ = process.env.AV_LIVE_URL;
const SIZE = Number(process.env.AV_LIVE_FRAME ?? 64);

function fitsFrame(seed: number, name: string): File {
  const cards = ['SIMPLE  =                    T', 'BITPIX  =                   16', 'NAXIS   =                    2', `NAXIS1  = ${String(SIZE).padStart(20)}`,
    `NAXIS2  = ${String(SIZE).padStart(20)}`, 'BZERO   =                32768', 'BSCALE  =                    1', "BAYERPAT= 'RGGB    '", 'END'];
  const head = cards.map((c) => c.padEnd(80)).join('').padEnd(Math.ceil((cards.length * 80) / 2880) * 2880);
  const data = new Uint8Array(SIZE * SIZE * 2); const dv = new DataView(data.buffer); let s = seed + 1;
  for (let i = 0; i < SIZE * SIZE; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; dv.setInt16(i * 2, (s % 2000) - 20000, false); }
  const pad = new Uint8Array((2880 - (data.length % 2880)) % 2880);
  return new File([new TextEncoder().encode(head), data, pad], name, { type: 'application/octet-stream' });
}
const pngSize = async (u: string) => { const b = new DataView(await (await fetch(u)).arrayBuffer()); return [b.getUint32(16), b.getUint32(20)]; };
async function finish(api: LiveApi, id: string): Promise<JobStatus> {
  for (let i = 0; i < 300; i++) { const j = await api.getJob(id); if (j.status === 'done' || j.status === 'failed') return j; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('timeout');
}

describe.skipIf(!URL_)('LiveApi against a running backend', () => {
  const api = new LiveApi(`${URL_}/api/v1`);

  it('health', async () => { const h = await api.health(); expect(h.modelLoaded).toBe(true); expect(h.status).toBe('ok'); });

  it('single frame: result maps, four PNGs share the reported size, FITS is valid', async () => {
    const { id } = await api.createJob([fitsFrame(1, 'a.fits')], 'single', DEFAULT_OPTIONS);
    const j = await finish(api, id); expect(j.status).toBe('done'); const r = j.result!;
    expect(j.stages.map((s) => s.id)).toEqual(['upload', 'calibrate', 'align', 'noise', 'denoise', 'trails', 'background', 'verify']);
    expect(j.stages.find((s) => s.id === 'align')!.status).toBe('skipped');
    for (const u of [r.beforeUrl, r.afterUrl, r.provenanceUrl, r.uncertaintyUrl]) expect(await pngSize(u)).toEqual([r.width, r.height]);
    expect(new TextDecoder().decode(new Uint8Array(await (await fetch(r.fitsUrl!)).arrayBuffer()).slice(0, 9))).toBe('SIMPLE  =');
    expect(r.report.mode).toBe('single_frame'); expect(r.report.pixelsMeasuredPct).toBe(0);
  });

  it('stack of 10 reports frames = 10', async () => {
    const files = Array.from({ length: 10 }, (_, i) => fitsFrame(i, `s${i}.fits`));
    const j = await finish(api, (await api.createJob(files, 'stack', DEFAULT_OPTIONS)).id);
    expect(j.status).toBe('done'); expect(j.result!.report.frames).toBe(10); expect(j.result!.report.mode).toBe('stack');
  });

  it('a PNG upload surfaces a readable error', async () => {
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0])], 'sky.png');
    await expect(api.createJob([png], 'single', DEFAULT_OPTIONS)).rejects.toThrow(/FITS/);
  });

  it('cancel removes the job', async () => {
    const { id } = await api.createJob([fitsFrame(5, 'c.fits')], 'single', DEFAULT_OPTIONS);
    await api.cancel(id); await expect(api.getJob(id)).rejects.toThrow();
  });
});
