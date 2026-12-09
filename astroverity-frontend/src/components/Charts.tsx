import { motion } from 'motion/react';

export function BarChart({ items, unit = '', max, decimals = 1, ariaLabel }: { items: { label: string; value: number; color?: string }[]; unit?: string; max?: number; decimals?: number; ariaLabel: string }) {
  const m = max ?? Math.max(...items.map((i) => i.value), 1e-9);
  return (
    <div role="img" aria-label={ariaLabel} className="space-y-3">
      {items.map((it) => (
        <div key={it.label}>
          <div className="mb-1 flex justify-between text-sm"><span className="text-muted">{it.label}</span><span className="font-semibold tabular-nums">{it.value.toFixed(decimals)}{unit}</span></div>
          <div className="h-3 overflow-hidden rounded-full bg-black/25">
            <motion.div className="h-full rounded-full" style={{ background: it.color ?? 'linear-gradient(90deg,var(--brand),var(--brand2))' }} initial={{ width: 0 }} whileInView={{ width: `${Math.max(2, (it.value / m) * 100)}%` }} viewport={{ once: true }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface Series { name: string; color: string; dashed?: boolean; points: { x: number; y: number }[] }
export function LineChart({ series, xLog = false, yMin = 0, yMax = 1, xLabel, yLabel, ariaLabel, refLine }: { series: Series[]; xLog?: boolean; yMin?: number; yMax?: number; xLabel: string; yLabel: string; ariaLabel: string; refLine?: number }) {
  const W = 520, H = 280, L = 52, R = 14, T = 14, B = 44;
  const xs = series.flatMap((s) => s.points.map((p) => p.x));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const fx = (x: number) => L + ((xLog ? Math.log(x / x0) / Math.log(x1 / x0) : (x - x0) / (x1 - x0 || 1)) * (W - L - R));
  const fy = (y: number) => T + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - T - B);
  const yt = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="w-full">
        {yt.map((t) => (<g key={t}><line x1={L} x2={W - R} y1={fy(t)} y2={fy(t)} stroke="var(--line)" /><text x={L - 8} y={fy(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{t.toFixed(yMax - yMin > 5 ? 0 : 2)}</text></g>))}
        {series[0].points.map((p) => (<text key={p.x} x={fx(p.x)} y={H - B + 18} textAnchor="middle" fontSize="11" fill="var(--muted)">{p.x}</text>))}
        {refLine !== undefined && <line x1={L} x2={W - R} y1={fy(refLine)} y2={fy(refLine)} stroke="var(--accent)" strokeDasharray="5 5" />}
        <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" fontSize="12" fill="var(--muted)">{xLabel}</text>
        <text transform={`rotate(-90 14 ${(T + H - B) / 2})`} x={14} y={(T + H - B) / 2} textAnchor="middle" fontSize="12" fill="var(--muted)">{yLabel}</text>
        {series.map((s) => {
          const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${fx(p.x).toFixed(1)},${fy(p.y).toFixed(1)}`).join(' ');
          return (
            <g key={s.name}>
              <motion.path d={d} fill="none" stroke={s.color} strokeWidth={2.6} strokeLinecap="round" strokeDasharray={s.dashed ? '6 6' : undefined} initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 1.3 }} />
              {s.points.map((p) => <circle key={p.x} cx={fx(p.x)} cy={fy(p.y)} r={3.4} fill={s.color} />)}
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 text-sm">{series.map((s) => (<span key={s.name} className="inline-flex items-center gap-2"><span className="inline-block h-1.5 w-6 rounded" style={{ background: s.color }} />{s.name}</span>))}</div>
    </div>
  );
}
