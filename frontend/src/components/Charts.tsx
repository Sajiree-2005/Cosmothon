export interface Series { name: string; color: string; dashed?: boolean; points: { x: number; y: number }[] }
export function LineChart({ series, xLog = false, yMin = 0, yMax = 1, xLabel, yLabel, ariaLabel, refLine }: { series: Series[]; xLog?: boolean; yMin?: number; yMax?: number; xLabel: string; yLabel: string; ariaLabel: string; refLine?: number }) {
  const W = 520, H = 270, L = 50, R = 12, T = 12, B = 42;
  const xs = series.flatMap((s) => s.points.map((p) => p.x)), x0 = Math.min(...xs), x1 = Math.max(...xs);
  const fx = (x: number) => L + (xLog ? Math.log(x / x0) / Math.log(x1 / x0 || 2) : (x - x0) / (x1 - x0 || 1)) * (W - L - R), fy = (y: number) => T + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - T - B);
  const yt = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
        {yt.map((t) => (<g key={t}><line x1={L} x2={W - R} y1={fy(t)} y2={fy(t)} stroke="var(--line)" /><text x={L - 8} y={fy(t) + 4} textAnchor="end" fontSize="10.5" fill="var(--muted)" fontFamily="var(--font-mono)">{t.toFixed(yMax - yMin > 5 ? 0 : 2)}</text></g>))}
        {series[0].points.map((p) => <text key={p.x} x={fx(p.x)} y={H - B + 17} textAnchor="middle" fontSize="10.5" fill="var(--muted)" fontFamily="var(--font-mono)">{p.x}</text>)}
        {refLine !== undefined && <line x1={L} x2={W - R} y1={fy(refLine)} y2={fy(refLine)} stroke="var(--accent)" strokeDasharray="4 5" opacity=".7" />}
        <text x={(L + W - R) / 2} y={H - 5} textAnchor="middle" fontSize="11" fill="var(--muted)">{xLabel}</text>
        <text transform={`rotate(-90 12 ${(T + H - B) / 2})`} x={12} y={(T + H - B) / 2} textAnchor="middle" fontSize="11" fill="var(--muted)">{yLabel}</text>
        {series.map((s) => (<g key={s.name}><path className="chart__line" pathLength={1} d={s.points.map((p, i) => `${i ? 'L' : 'M'}${fx(p.x).toFixed(1)},${fy(p.y).toFixed(1)}`).join(' ')} fill="none" stroke={s.color} strokeWidth="2.4" strokeLinecap="round" strokeDasharray={s.dashed ? '0.02 0.02' : undefined} />{s.points.map((p) => <circle key={p.x} cx={fx(p.x)} cy={fy(p.y)} r="3" fill={s.color} />)}</g>))}
      </svg>
      <figcaption className="row mono">{series.map((s) => <span key={s.name} className="row" style={{ gap: '.4rem' }}><i style={{ width: '1.4rem', height: 2, background: s.color, display: 'inline-block' }} />{s.name}</span>)}</figcaption>
    </figure>
  );
}
export function Bars({ items, unit = '', ariaLabel }: { items: { label: string; value: number; color?: string }[]; unit?: string; ariaLabel: string }) {
  const m = Math.max(...items.map((i) => i.value), 1e-9);
  return (<div className="bars" role="img" aria-label={ariaLabel}>{items.map((i) => (<div key={i.label}><span>{i.label}</span><span className="bar"><i style={{ width: `${Math.max(2, (i.value / m) * 100)}%`, background: i.color }} /></span><b className="mono">{i.value.toFixed(1)}{unit}</b></div>))}</div>);
}
