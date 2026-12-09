import { motion } from 'motion/react';
import type { TrustReport } from '@/api/types';
import { useSettings } from '@/app/settings';

const f = (v?: number, d = 1) => (v === undefined || Number.isNaN(v) ? '—' : v.toFixed(d));
const GUIDE: Record<string, Record<string, string>> = {
  measured: { kid: 'Dots of light kept exactly as the camera saw them.', explorer: 'Pixels kept almost unchanged: bright, data-dominated.', expert: 'Output within ~1σ of input at high S/N.' },
  denoised: { kid: 'Speckles tidied away using the smart helper.', explorer: 'Pixels where noise was reduced using neighbours and learned structure.', expert: 'Model-smoothed pixels with calibrated uncertainty.' },
  inpainted: { kid: 'Places the helper had to fill in, like a satellite line.', explorer: 'Pixels repaired where the data was ruined (e.g. a trail). They are inferred, not measured.', expert: 'Mask-aware inpainting; flagged inferred.' },
  uncertain: { kid: 'Places where the helper is not very sure.', explorer: 'Pixels where the model reports low confidence. Treat with care.', expert: 'Predicted σ above threshold.' },
};
export default function TrustCards({ r, labels }: { r: TrustReport; labels: Record<'measured' | 'denoised' | 'inpainted' | 'uncertain', string> }) {
  const guide = useSettings((s) => s.guide);
  const parts = [
    { k: 'measured' as const, v: r.pixelsMeasuredPct, c: '#34d378' }, { k: 'denoised' as const, v: r.pixelsDenoisedPct, c: '#5a82e6' },
    { k: 'inpainted' as const, v: r.pixelsInpaintedPct, c: '#eb4650' }, { k: 'uncertain' as const, v: r.pixelsUncertainPct, c: '#fabe28' },
  ];
  const known = parts.filter((p) => p.v !== undefined);
  const total = known.reduce((a, p) => a + (p.v ?? 0), 0) || 1;
  const facts: [string, string][] = [
    [r.frames ? String(r.frames) : '1', 'photos used'], [r.seconds !== undefined ? `${f(r.seconds, 1)} s` : '—', 'processing time'],
    [r.trailsRemoved !== undefined ? String(r.trailsRemoved) : r.trailPixels !== undefined ? `${r.trailPixels}` : '—', r.trailsRemoved !== undefined ? 'frames with trails fixed' : 'trail pixels removed'],
    [r.rejectFractionPct !== undefined ? `${f(r.rejectFractionPct)}%` : '—', 'data rejected as outliers'], [r.medianUncertaintySigma !== undefined ? `${f(r.medianUncertaintySigma, 2)}σ` : '—', 'median uncertainty'],
  ];
  return (
    <div className="space-y-4">
      {known.length > 0 && (
        <div className="glass p-5">
          <div className="flex h-5 overflow-hidden rounded-full bg-black/30" role="img" aria-label="Share of pixels by origin">
            {known.map((p) => <motion.div key={p.k} style={{ background: p.c }} initial={{ width: 0 }} animate={{ width: `${((p.v ?? 0) / total) * 100}%` }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }} />)}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {known.map((p) => (
              <div key={p.k} className="flex gap-3"><span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: p.c }} /><div><p className="font-semibold">{labels[p.k]} <span className="tabular-nums text-muted">· {f(p.v, 2)}%</span></p><p className="text-sm text-muted">{GUIDE[p.k][guide]}</p></div></div>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {facts.map(([v, l]) => (<div key={l} className="glass-2 p-4 text-center"><p className="h-display text-2xl font-bold grad-text">{v}</p><p className="text-xs text-muted">{l}</p></div>))}
      </div>
      {r.notes?.map((n, i) => <p key={i} className="rounded-xl border border-line bg-surface p-3 text-sm text-muted">{n}</p>)}
    </div>
  );
}
