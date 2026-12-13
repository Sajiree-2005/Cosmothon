import type { TrustReport } from '@/api/types';
import { useT } from '@/i18n';

const f = (v: number | undefined, d = 1) => (v === undefined || Number.isNaN(v) ? '—' : v.toFixed(d));
export default function Report({ r }: { r: TrustReport }) {
  const t = useT();
  const parts = [{ k: 'measured', v: r.pixelsMeasuredPct, c: 'var(--ok)', l: t('leg.measured') }, { k: 'cleaned', v: r.pixelsDenoisedPct, c: 'var(--info)', l: t('leg.cleaned') }, { k: 'repaired', v: r.pixelsInpaintedPct, c: 'var(--bad)', l: t('leg.repaired') }, { k: 'uncertain', v: r.pixelsUncertainPct, c: 'var(--warn)', l: t('leg.uncertain') }].filter((p) => p.v !== undefined);
  const total = parts.reduce((a, p) => a + (p.v ?? 0), 0) || 1;
  const facts: [string, string][] = [[String(r.frames ?? 1), t('rep.frames')], [f(r.seconds), t('rep.time')], [r.trailsRemoved !== undefined ? String(r.trailsRemoved) : '—', t('rep.trails')], [r.rejectFractionPct !== undefined ? `${f(r.rejectFractionPct)}%` : '—', t('rep.reject')], [r.medianUncertaintySigma !== undefined ? f(r.medianUncertaintySigma, 2) : '—', t('rep.unc')]];
  return (
    <div className="report">
      {parts.length > 0 && (<>
        <div className="report__bar" role="img" aria-label="Share of pixels by origin">{parts.map((p) => <i key={p.k} style={{ width: `${((p.v ?? 0) / total) * 100}%`, background: p.c }} />)}</div>
        <ul role="list" className="report__legend">{parts.map((p) => <li key={p.k}><i style={{ background: p.c }} /><span>{p.l}</span><b className="mono">{f(p.v, 2)}%</b></li>)}</ul>
      </>)}
      <dl className="report__facts">{facts.map(([v, l]) => <div key={l}><dt className="num">{v}</dt><dd className="mono">{l}</dd></div>)}</dl>
      {r.notes?.map((n, i) => <p key={i} className="report__note">{n}</p>)}
    </div>
  );
}
