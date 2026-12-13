import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import Settings from '@/pages/Settings';
import NotFound from '@/pages/NotFound';
import Report from '@/components/Report';
import Seg from '@/components/Seg';
import { useSettings } from '@/app/settings';

const wrap = (n: ReactNode) => render(<MemoryRouter>{n}</MemoryRouter>);
vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
describe('components', () => {
  it('Settings write to the persisted store', () => { wrap(<Settings />); fireEvent.click(screen.getByRole('radio', { name: 'Large' })); expect(useSettings.getState().textSize).toBe('large'); fireEvent.click(screen.getByRole('radio', { name: 'Paper' })); expect(useSettings.getState().theme).toBe('light'); });
  it('404 page offers a way back', () => { wrap(<NotFound />); expect(screen.getByText('404')).toBeInTheDocument(); expect(screen.getByRole('link', { name: /Back to Earth/ })).toHaveAttribute('href', '/'); });
  it('Report renders only the classes it was given', () => { wrap(<Report r={{ mode: 'stack', frames: 8, pixelsMeasuredPct: 1.5, pixelsDenoisedPct: 97, pixelsUncertainPct: 1.5 }} />); expect(screen.getByText('97.00%')).toBeInTheDocument(); expect(screen.queryByText(/Repaired/)).toBeNull(); });
  it('Seg is a keyboard-accessible radio group', () => { const f = vi.fn(); render(<Seg label="x" value="a" onChange={f} options={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]} />); fireEvent.click(screen.getByRole('radio', { name: 'B' })); expect(f).toHaveBeenCalledWith('b'); });
});
