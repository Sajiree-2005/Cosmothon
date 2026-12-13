import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router';
import StageViewer from '@/components/StageViewer';
import Report from '@/components/Report';
import Icon, { type IconName } from '@/components/Icon';
import { useThumb } from '@/components/Thumb';
import { useStudio } from '@/app/studio';
import { useEngine } from '@/api/engine';
import { useSettings } from '@/app/settings';
import { getStudio } from '@/gl/studio';
import { STAGE_TEXT } from '@/content/stages';
import { ACCEPT } from '@/engine/imageIO';
import { writeFits } from '@/engine/fitsWriter';
import { useT } from '@/i18n';
import { downloadBlob, fmtBytes } from '@/lib/utils';

type Tab = 'fix' | 'pipeline' | 'report' | 'export';

function Frame({ file, i, onRemove, label }: { file: File; i: number; onRemove: () => void; label: string }) {
  const th = useThumb(file);
  return (
    <li className="frame"><div className="frame__img">{th ? <img src={th} alt="" /> : <div className="skeleton" style={{ height: '100%' }} />}<span className="mono">{String(i + 1).padStart(2, '0')}</span></div>
      <div className="frame__meta"><b title={file.name}>{file.name}</b><small className="mono">{fmtBytes(file.size)}</small></div>
      <button className="frame__x" onClick={onRemove} aria-label={`${label} ${file.name}`}><Icon name="x" size={14} /></button></li>
  );
}

export default function Studio() {
  const t = useT(); const { id } = useParams(); const [qs] = useSearchParams(); const s = useStudio(); const kind = useEngine((e) => e.kind); const guide = useSettings((x) => x.guide);
  const [tab, setTab] = useState<Tab>('fix'); const pick = useRef<HTMLInputElement>(null); const [over, setOver] = useState(false); const g = getStudio();
  const [vals, setVals] = useState({ black: 0, white: 1, beta: 40 });
  useEffect(() => { if (id) void s.open(id); /* eslint-disable-next-line */ }, [id]);
  useEffect(() => { const k = qs.get('sample'); if (k === 'single' || k === 'stack') void s.loadSample(k); /* eslint-disable-next-line */ }, []);
  useEffect(() => { if (s.phase === 'running') setTab('pipeline'); else if (s.phase === 'done') setTab('report'); else if (s.phase === 'ready' || s.phase === 'empty') setTab('fix'); }, [s.phase]);
  useEffect(() => { setVals({ black: g.stretch.black, white: g.stretch.white, beta: g.stretch.beta }); }, [s.phase, s.sources.length, g]);
  const drop = (e: React.DragEvent) => { e.preventDefault(); setOver(false); const fs = [...e.dataTransfer.files]; if (fs.length) void s.addFiles(fs); };
  useEffect(() => { const p = (e: ClipboardEvent) => { const fs = [...(e.clipboardData?.files ?? [])]; if (fs.length) void s.addFiles(fs); }; document.addEventListener('paste', p); return () => document.removeEventListener('paste', p); }, [s]);
  const r = s.result; const running = s.phase === 'running'; const linear = !!g.slots.A?.stretch;
  const stem = (r?.name ?? 'plate').replace(/\.[^.]+$/, '');
  const exportFits = async () => { if (r?.live) downloadBlob(writeFits(g.readPlanes('B'), r.width, r.height, { ENGINE: 'preview' }), `${stem}_cleaned.fits`); else if (r?.urls?.fits) { const a = document.createElement('a'); a.href = r.urls.fits; a.download = `${stem}_cleaned.fits`; a.click(); } };

  return (
    <div className="studio" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <title>Studio · AstroVerity</title>
      <aside className="rail" aria-label={t('studio.frames')}>
        <div className="rail__h"><span className="mono">{t('studio.frames')} · {s.sources.length}</span><button className="btn btn--sm" onClick={() => pick.current?.click()}><Icon name="plus" size={14} />{t('studio.add')}</button></div>
        <ul role="list" className="rail__list">{s.sources.map((x, i) => <Frame key={x.id} file={x.file} i={i} label={t('studio.remove')} onRemove={() => void s.removeAt(i)} />)}</ul>
        {s.sources.length === 0 && !r && <p className="rail__none mono">—</p>}
        {r && !s.sources.length && <div className="rail__plate mono"><b>{r.name}</b><span>{r.width}×{r.height}</span></div>}
        {s.sources.length > 0 && <button className="rail__clear mono" onClick={s.clear}>{t('studio.clear')}</button>}
        <input ref={pick} type="file" multiple hidden accept={ACCEPT} aria-label={t('studio.pick')} onChange={(e) => { if (e.target.files) void s.addFiles([...e.target.files]); e.target.value = ''; }} />
      </aside>

      <section className={`stage ${over ? 'stage--over' : ''}`}>
        <StageViewer>
          {s.phase === 'empty' && !id && (
            <div className="vempty">
              <div className="vempty__in marks">
                <p className="mono">{t('studio.title')}</p><h1 className="serif">{t('studio.empty.t')}</h1><p>{t('studio.empty.d')}</p>
                <button className="btn btn--primary" onClick={() => pick.current?.click()}><Icon name="upload" size={17} />{t('studio.pick')}</button>
                <p className="mono vempty__or">{t('studio.samples')}</p>
                <div className="row" style={{ justifyContent: 'center' }}><button className="btn btn--sm" onClick={() => void s.loadSample('single')}><Icon name="star" size={15} />{t('s.single')}</button><button className="btn btn--sm" onClick={() => void s.loadSample('stack')}><Icon name="layers" size={15} />{t('s.stack')}</button></div>
                <p className="mono">{t('s.paste')}</p>
              </div>
            </div>
          )}
          {s.phase === 'failed' && <div className="vfail" role="alert"><b className="serif">Something went wrong</b><p>{s.error}</p><button className="btn btn--sm" onClick={s.reset}><Icon name="refresh" size={15} />Try again</button></div>}
        </StageViewer>
      </section>

      <aside className="insp">
        <div className="tabs" role="tablist" aria-label="Inspector">{(['fix', 'pipeline', 'report', 'export'] as Tab[]).map((k) => (<button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(`tab.${k}` as 'tab.fix')}</button>))}</div>
        <div className="insp__body" role="tabpanel">
          {tab === 'fix' && (<>
            <div className="field-h mono">{t('fix.mode')}</div>
            <div className="seg" role="radiogroup" aria-label={t('fix.mode')}><button role="radio" aria-checked={s.mode === 'single'} onClick={() => s.setMode('single')}>{t('fix.single')}</button><button role="radio" aria-checked={s.mode === 'stack'} onClick={() => s.setMode('stack')}>{t('fix.stack')}</button></div>
            <div className="field-h mono">{t('fix.strength')} <b>{s.strength.toFixed(2)}</b></div>
            <input type="range" min={0.2} max={2} step={0.05} value={s.strength} onChange={(e) => s.setStrength(Number(e.target.value))} aria-label={t('fix.strength')} disabled={kind === 'live'} />
            {(kind === 'live') && <p className="hint">Strength is a preview-engine control.</p>}
            <label className="switch"><input type="checkbox" checked={s.options.removeTrails} onChange={(e) => s.setOption('removeTrails', e.target.checked)} /><span className="track" /><span><b>{t('fix.trails')}</b><small>{t('fix.trails.d')}</small></span></label>
            <label className="switch"><input type="checkbox" checked={s.options.flattenBackground} onChange={(e) => { s.setOption('flattenBackground', e.target.checked); if (s.phase === 'done' && s.session && s.result?.live) { g.process({ noise: s.session.noise, strength: s.strength, glow: e.target.checked ? s.session.glow : null }); } }} /><span className="track" /><span><b>{t('fix.bg')}</b><small>{t('fix.bg.d')}</small></span></label>
            <label className="switch"><input type="checkbox" checked={s.options.blindNoise} onChange={(e) => s.setOption('blindNoise', e.target.checked)} /><span className="track" /><span><b>{t('fix.blind')}</b><small>{t('fix.blind.d')}</small></span></label>
            {linear && (<><div className="field-h mono">Display</div>
              <label className="rng"><span className="mono">{t('view.black')}</span><input type="range" min={0} max={Math.max(vals.white, 0.01)} step={0.0005} value={vals.black} onChange={(e) => { const v = Number(e.target.value); setVals({ ...vals, black: v }); g.setStretch({ black: v }); }} aria-label={t('view.black')} /></label>
              <label className="rng"><span className="mono">{t('view.white')}</span><input type="range" min={vals.black + 0.001} max={Math.max(vals.white * 2.5, 0.05)} step={0.0005} value={vals.white} onChange={(e) => { const v = Number(e.target.value); setVals({ ...vals, white: v }); g.setStretch({ white: v }); }} aria-label={t('view.white')} /></label>
              <label className="rng"><span className="mono">{t('view.stretch')}</span><input type="range" min={1} max={600} step={1} value={vals.beta} onChange={(e) => { const v = Number(e.target.value); setVals({ ...vals, beta: v }); g.setStretch({ beta: v }); }} aria-label={t('view.stretch')} /></label></>)}
          </>)}
          {tab === 'pipeline' && (
            <ol role="list" className="pipe">{s.stages.map((st) => { const x = STAGE_TEXT[st.id]; return (
              <li key={st.id} data-s={st.status}><span className="pipe__ic"><Icon name={(st.status === 'done' ? 'check' : x.icon) as IconName} size={15} /></span><div><b>{x.title}{st.status === 'skipped' && <em className="mono"> skipped</em>}</b>{(st.status === 'running' || st.status === 'skipped') && <p>{st.status === 'skipped' && st.note ? st.note : x[guide]}</p>}</div></li>); })}</ol>
          )}
          {tab === 'report' && (r ? <Report r={r.report} /> : <p className="hint">{t('plates.empty')}</p>)}
          {tab === 'export' && (r ? (
            <div className="exp">
              <button className="btn btn--primary" onClick={() => void s.save()} disabled={r.saved}><Icon name={r.saved ? 'check' : 'download'} size={16} />{r.saved ? t('exp.saved') : t('exp.save')}</button>
              <button className="exp__i" onClick={() => void exportFits()}><Icon name="download" size={16} /><span><b>{t('exp.fits')}</b><small>{t('exp.fits.d')}</small></span></button>
              <button className="exp__i" onClick={async () => downloadBlob(await g.toBlob('B'), `${stem}_cleaned.png`)}><Icon name="image" size={16} /><span><b>{t('exp.png')}</b><small>{t('exp.png.d')}</small></span></button>
              <button className="exp__i" onClick={async () => downloadBlob(await g.toBlob('A'), `${stem}_original.png`)}><Icon name="image" size={16} /><span><b>{t('exp.orig')}</b><small>PNG</small></span></button>
              <button className="exp__i" onClick={() => downloadBlob(new Blob([JSON.stringify({ file: r.name, width: r.width, height: r.height, engine: r.engine, report: r.report }, null, 2)], { type: 'application/json' }), `${stem}_trust_report.json`)}><Icon name="file" size={16} /><span><b>{t('exp.json')}</b><small>{t('exp.json.d')}</small></span></button>
              {r.saved && <Link className="btn btn--sm" to="/plates">{t('nav.plates')}<Icon name="arrow" size={15} className="arrow" /></Link>}
            </div>) : <p className="hint">{t('plates.empty')}</p>)}
        </div>
        <div className="insp__foot">
          {running ? <button className="btn" onClick={s.cancel}><Icon name="x" size={16} />{t('fix.cancel')}</button>
            : s.phase === 'done' ? <button className="btn btn--primary" onClick={() => { s.reset(); }}><Icon name="refresh" size={16} />{t('fix.again')}</button>
            : <button className="btn btn--primary" onClick={() => void s.run()} disabled={!s.sources.length}>{t('fix.run')}<Icon name="arrow" size={17} className="arrow" /></button>}
          <p className="mono insp__eng"><span className={`dot ${kind === 'live' ? 'dot--ok' : 'dot--warn'}`} />{kind === 'live' ? t('engine.live') : t('engine.demo')}</p>
        </div>
      </aside>
    </div>
  );
}
