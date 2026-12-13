import { useEffect, useRef, useState } from 'react';
import Seg from '@/components/Seg';
import Icon, { type IconName } from '@/components/Icon';
import { CONCEPTS, GLOSSARY, FAQ } from '@/content/stages';
import { useSettings, type Guide } from '@/app/settings';
import { useT } from '@/i18n';
import { drawStack, drawStabilise } from '@/lib/noiseSim';

function StackDemo() {
  const ref = useRef<HTMLCanvasElement>(null); const [k, setK] = useState(1);
  useEffect(() => { if (ref.current) drawStack(ref.current, k); }, [k]);
  return (<div className="panel marks demo" style={{ padding: '1.4rem' }}>
    <p className="mono">Try it · 01</p><h2 className="serif" style={{ fontSize: '2.4rem', margin: '.4rem 0' }}>Stack frames, watch noise melt</h2>
    <p style={{ color: 'var(--ink-2)', marginBottom: '1rem' }}>Each extra exposure of the same sky shrinks the grain by √N.</p>
    <canvas ref={ref} role="img" aria-label={`Simulated sky averaged over ${k} frames`} />
    <label className="row" style={{ marginTop: '1rem', flexWrap: 'nowrap' }}><span className="mono" style={{ whiteSpace: 'nowrap' }}>Frames {k}</span><input type="range" min={1} max={64} value={k} onChange={(e) => setK(Number(e.target.value))} aria-valuetext={`${k} frames, noise ${(100 / Math.sqrt(k)).toFixed(0)} percent`} /></label>
    <p className="mono">Noise: {(100 / Math.sqrt(k)).toFixed(0)}% of a single frame</p></div>);
}
function StabDemo() {
  const ref = useRef<HTMLCanvasElement>(null); const [on, setOn] = useState(false);
  useEffect(() => { if (ref.current) drawStabilise(ref.current, on); }, [on]);
  return (<div className="panel marks demo" style={{ padding: '1.4rem' }}>
    <p className="mono">Try it · 02</p><h2 className="serif" style={{ fontSize: '2.4rem', margin: '.4rem 0' }}>Why we flatten the noise first</h2>
    <p style={{ color: 'var(--ink-2)', marginBottom: '1rem' }}>Bright pixels are noisier than faint ones. A variance-stabilising transform makes the grain equal everywhere so one network can clean every brightness without bending it.</p>
    <canvas ref={ref} role="img" aria-label={on ? 'Noise equalised across brightness' : 'Noise grows with brightness'} style={{ aspectRatio: '320 / 120' }} />
    <div className="row" style={{ marginTop: '1rem' }}><Seg label="Transform" value={on ? 'on' : 'off'} onChange={(v) => setOn(v === 'on')} options={[{ id: 'off', label: 'Raw' }, { id: 'on', label: 'Stabilised' }]} /><span className="mono">dark → bright</span></div></div>);
}
const TIPS = ['Use a tripod and self-timer so stars stay sharp.', 'Switch off beauty filters and “night mode” sharpening; they invent detail.', 'Take 10–40 photos of the same sky and use Stack mode.', 'Shoot RAW/DNG or FITS when you can. JPG already has noise reduction baked in.', 'Cover the lens and take a few dark frames at the same settings for better calibration.'];

export default function Learn() {
  const t = useT(); const guide = useSettings((s) => s.guide); const set = useSettings((s) => s.set);
  return (<div className="page wrap"><title>Learn · AstroVerity</title><div className="page-bg" />
    <header className="page__head"><p className="mono">Field guide</p><h1 className="serif">{t('learn.title')}</h1><p>{t('learn.sub')}</p>
      <div style={{ marginTop: '1.4rem' }}><Seg<Guide> label={t('set.guide')} value={guide} onChange={(v) => set('guide', v)} options={[{ id: 'kid', label: t('set.g1') }, { id: 'explorer', label: t('set.g2') }, { id: 'expert', label: t('set.g3') }]} /></div></header>
    <div className="grid grid--2 reveal"><StackDemo /><StabDemo /></div>
    <section className="sect grid grid--2" aria-label="Concepts">{CONCEPTS.map((c) => (
      <article key={c.id} className="panel concept reveal"><Icon name={c.icon as IconName} size={22} /><h3 className="serif">{c.title}</h3><p key={guide}>{c[guide]}</p></article>))}</section>
    <section className="sect"><h2 className="serif">Words you will meet</h2>{GLOSSARY.map((g) => <details className="qa" key={g.q}><summary>{g.q}</summary><p>{g.a}</p></details>)}</section>
    <section className="sect panel card"><h2 className="serif" style={{ fontSize: '2.2rem' }}>Tips for phone and DSLR photos</h2><ul role="list" style={{ display: 'grid', gap: '.6rem', marginTop: '1rem', color: 'var(--ink-2)' }}>{TIPS.map((x) => <li key={x} className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}><Icon name="check" size={18} /><span>{x}</span></li>)}</ul></section>
    <section className="sect"><h2 className="serif">Questions</h2>{FAQ.map((g) => <details className="qa" key={g.q}><summary>{g.q}</summary><p>{g.a}</p></details>)}</section>
  </div>);
}
