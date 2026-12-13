import { describe, expect, it, vi, afterEach } from 'vitest';
import { absUrl, mapJob, mapReport, LiveApi } from '@/api/live';
import { classify, injectionCurve, meanEquiv, merge } from '@/lib/verification';
import { translate } from '@/i18n';

afterEach(() => vi.restoreAllMocks());
describe('live API mapping', () => {
  it('resolves relative result URLs against an absolute base', () => {
    expect(absUrl('http://h:8000/api/v1', '/files/a.png')).toBe('http://h:8000/files/a.png');
    expect(absUrl('/api/v1', '/files/a.png')).toBe('/files/a.png');
    expect(absUrl('/api/v1', 'blob:xyz')).toBe('blob:xyz');
  });
  it('maps snake_case job payloads', () => {
    const j = mapJob('/api/v1', { job_id: 'j1', status: 'done', stage: 'verify', progress: 1, result: { width: 10, height: 5, before_url: '/b.png', after_url: '/a.png', provenance_url: '/p.png', uncertainty_url: '/u.png', report: { mode: 'stack', frames: 12, pixels_inpainted_pct: 0.4, frames_with_trails_removed: 2, a: [1, 2, 3, 4] } } });
    expect(j.id).toBe('j1'); expect(j.result?.engine).toBe('astroverity'); expect(j.result?.report.pixelsInpaintedPct).toBe(0.4); expect(j.result?.report.trailsRemoved).toBe(2); expect(j.stages.length).toBe(8);
  });
  it('maps reports defensively', () => { expect(mapReport({}).mode).toBe('single_frame'); });
  it('posts multipart jobs and reads job_id', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ job_id: 'abc' }), { status: 202, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', f);
    const r = await new LiveApi('/api/v1').createJob([new File(['x'], 'a.fits')], 'single', { removeTrails: true, flattenBackground: false, blindNoise: false });
    expect(r.id).toBe('abc'); const [url, init] = f.mock.calls[0]; expect(url).toBe('/api/v1/jobs'); expect((init.body as FormData).get('mode')).toBe('single');
    expect(JSON.parse((init.body as FormData).get('options') as string).remove_trails).toBe(true);
  });
  it('surfaces server error details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: 'bad file' }), { status: 400 })));
    await expect(new LiveApi('/api/v1').getJob('x')).rejects.toThrow('bad file');
  });
});
describe('verification data', () => {
  const summary = { noise_reduction_factor: 3.1, psnr_ours_db: 40 };
  const metrics = { M13: [{ psnr_ssim: {}, injection_recovery: { curve: [{ snr: 1, completeness_raw: 0, completeness_ours: 0.1, flux_ratio_raw: 1, flux_ratio_ours: 1 }] } }] };
  it('recognises each file type', () => {
    expect(classify(summary)).toBe('summary'); expect(classify(metrics)).toBe('metrics'); expect(classify([{ equivalent_frames: 4 }])).toBe('equiv'); expect(classify({ audit: {} })).toBe('calibration'); expect(classify({ a: 1 })).toBeNull();
  });
  it('merges and extracts curves', () => {
    const d = merge(merge({}, summary), metrics); expect(d.summary).toBeDefined(); expect(injectionCurve(d.metrics)?.length).toBe(1);
    expect(meanEquiv([{ equivalent_frames: 4 }, { equivalent_frames: 8, capped: true }])).toEqual({ value: 6, capped: true });
  });
});
describe('i18n', () => { it('falls back to English', async () => { const { translate } = await import('@/i18n'); expect(translate('hi', 'nav.studio')).toBe('स्टूडियो'); expect(translate('hi', 'tab.fix')).toBe('ठीक करें'); expect(translate('hi', 'exp.fits')).toBe('Cleaned FITS'); }); });
