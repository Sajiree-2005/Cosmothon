import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import Verify from '@/pages/Verify';
import Learn from '@/pages/Learn';
import About from '@/pages/About';
import NotFound from '@/pages/NotFound';
import Settings from '@/pages/Settings';
import Navbar from '@/components/Navbar';
import StageTimeline from '@/components/StageTimeline';
import TrustCards from '@/components/TrustCards';
import BeforeAfter from '@/components/BeforeAfter';
import { freshStages } from '@/api/types';
import { useSettings } from '@/app/settings';

const wrap = (n: ReactNode) => render(<MemoryRouter>{n}</MemoryRouter>);
vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html/>', { status: 200, headers: { 'content-type': 'text/html' } })));

describe('pages render', () => {
  it('Verify shows the empty state and never invents numbers', async () => {
    wrap(<Verify />); expect(await screen.findByText(/No measured results yet/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Waiting for your measured results/i).length).toBeGreaterThan(3);
  });
  it('Verify shows loaded results', async () => {
    const f = new File([JSON.stringify({ noise_reduction_factor: 3.14, psnr_ours_db: 41, psnr_raw_db: 30, null_test_texture_ratio: 0.12 })], 'summary.json', { type: 'application/json' });
    f.text = async () => JSON.stringify({ noise_reduction_factor: 3.14, psnr_ours_db: 41, psnr_raw_db: 30, null_test_texture_ratio: 0.12 });
    wrap(<Verify />);
    const input = screen.getByLabelText('Load result files') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [f] } });
    await waitFor(() => expect(screen.getByText(/Measured results loaded/i)).toBeInTheDocument());
    expect(screen.getByText('3.14')).toBeInTheDocument();
  });
  it('Learn changes explanations with the level', () => {
    wrap(<Learn />); expect(screen.getByText(/Poisson|shot noise/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Young explorer/i })); expect(screen.getByText(/tiny random sparkles/i)).toBeInTheDocument();
  });
  it('About, NotFound and Settings render', () => {
    wrap(<><About /><NotFound /></>); expect(screen.getByText('404')).toBeInTheDocument();
    wrap(<Settings />); expect(screen.getAllByRole('radiogroup').length).toBeGreaterThan(4);
  });
  it('Settings persist to the store', () => {
    wrap(<Settings />); fireEvent.click(screen.getAllByRole('radio', { name: /Large/i })[0]); expect(useSettings.getState().textSize).toBe('large');
  });
  it('Navbar switches language and exposes mobile menu', () => {
    wrap(<Navbar />); fireEvent.click(screen.getByLabelText(/Language/i)); expect(useSettings.getState().lang).toBe('hi');
    fireEvent.click(screen.getByLabelText(/मेनू खोलें/)); expect(screen.getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument();
  });
  it('StageTimeline and TrustCards render report data', () => {
    const st = { id: 'a', status: 'running' as const, stage: 'denoise' as const, progress: 0.5, stages: freshStages().map((s) => ({ ...s, status: s.id === 'denoise' ? 'running' as const : 'pending' as const })) };
    wrap(<StageTimeline status={st} />); expect(screen.getByText('50%')).toBeInTheDocument();
    wrap(<TrustCards r={{ mode: 'stack', frames: 12, pixelsMeasuredPct: 10, pixelsDenoisedPct: 85, pixelsInpaintedPct: 1, pixelsUncertainPct: 4 }} labels={{ measured: 'Measured', denoised: 'Cleaned', inpainted: 'Repaired', uncertain: 'Uncertain' }} />);
    expect(screen.getByText(/85\.00%/)).toBeInTheDocument();
  });
  it('BeforeAfter slider responds to the keyboard', () => {
    wrap(<BeforeAfter before="a" after="b" width={100} height={50} labels={{ before: 'B', after: 'A', zoomIn: '+', zoomOut: '-', reset: 'r', fullscreen: 'f', hold: 'h' }} />);
    const s = screen.getByRole('slider'); expect(s).toHaveAttribute('aria-valuenow', '50'); fireEvent.keyDown(s, { key: 'ArrowRight' }); expect(s).toHaveAttribute('aria-valuenow', '52');
  });
});
