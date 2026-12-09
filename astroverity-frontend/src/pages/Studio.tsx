import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import PageHead from '@/components/PageHead';
import Dropzone from '@/components/Dropzone';
import StageTimeline from '@/components/StageTimeline';
import Icon from '@/components/Icon';
import Seg from '@/components/Seg';
import { useT, type Key } from '@/i18n';
import { useJobs } from '@/app/jobs';
import { useEngine } from '@/api/engine';
import { DEFAULT_OPTIONS, type JobMode, type JobOptions } from '@/api/types';
import { makeSampleFile } from '@/engine/sample';
import { sceneState } from '@/three/sceneState';

function Toggle({ checked, onChange, label, desc }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc: string }) {
  return (
    <label className="glass-2 flex cursor-pointer items-start gap-3 p-4 transition hover:bg-white/5">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full bg-black/40 transition peer-checked:bg-brand peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-brand after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" />
      <span><span className="block font-semibold">{label}</span><span className="block text-sm text-muted">{desc}</span></span>
    </label>
  );
}

export default function Studio() {
  const t = useT(); const nav = useNavigate(); const [qs] = useSearchParams();
  const { phase, status, error, lastId, start, cancel, reset } = useJobs();
  const kind = useEngine((s) => s.kind);
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<JobMode>('single'); const [touched, setTouched] = useState(false);
  const [opts, setOpts] = useState<JobOptions>(DEFAULT_OPTIONS);
  const [expert, setExpert] = useState(false);
  const [msg, setMsg] = useState<string>();
  useEffect(() => { if (sceneState.mode !== 'processing') { sceneState.mode = 'calm'; } }, []);
  useEffect(() => { if (qs.get('sample') && !files.length) setFiles([makeSampleFile(7)]); }, [qs]); // eslint-disable-line
  useEffect(() => { if (!touched) setMode(files.length > 1 ? 'stack' : 'single'); }, [files.length, touched]);
  useEffect(() => { if (phase === 'done' && lastId) { const id = lastId; reset(); nav(`/results/${id}`); } }, [phase, lastId, nav, reset]);
  const run = () => {
    if (!files.length) return setMsg(t('studio.need'));
    if (mode === 'stack' && files.length < 2) return setMsg(t('studio.stackNeed'));
    setMsg(undefined); void start(files, mode, opts);
  };
  const running = phase === 'running';
  const set = <K extends keyof JobOptions>(k: K, v: JobOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));
  return (
    <>
      <PageHead title={t('studio.title')} sub={t('studio.sub')} />
      <div className="mx-auto w-[min(100%-1.5rem,72rem)] pb-8">
        {kind === 'demo' && <p className="mb-4 flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm"><Icon name="info" size={18} className="mt-0.5 shrink-0 text-warn" />{t('studio.demoNote')}</p>}
        {kind === 'offline' && <p role="alert" className="mb-4 rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm">{t('engine.offline')}. <a className="underline" href="/settings">{t('nav.settings')}</a></p>}
        <AnimatePresence mode="wait">
          {running ? (
            <motion.div key="run" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
              <StageTimeline status={status} />
              <div className="mt-4 text-center"><button className="btn btn-ghost" onClick={() => void cancel()}><Icon name="x" size={18} />{t('studio.cancel')}</button></div>
            </motion.div>
          ) : (
            <motion.div key="setup" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
              <div>
                <Dropzone files={files} setFiles={setFiles} onSample={() => setFiles([makeSampleFile(7)])} />
                {phase === 'failed' && (
                  <div role="alert" className="mt-4 rounded-2xl border border-bad/40 bg-bad/10 p-4"><p className="font-bold">{t('studio.failed')}</p><p className="mt-1 text-sm">{error}</p><button className="btn btn-ghost mt-3" onClick={reset}><Icon name="refresh" size={18} />{t('studio.retry')}</button></div>
                )}
              </div>
              <aside className="space-y-5">
                <div className="glass p-5">
                  <h2 className="mb-3 text-lg font-bold">{t('studio.mode')}</h2>
                  <div className="grid gap-2">
                    {(['single', 'stack'] as JobMode[]).map((m) => (
                      <button key={m} onClick={() => { setMode(m); setTouched(true); }} aria-pressed={mode === m} className={`glass-2 flex items-start gap-3 p-4 text-left transition ${mode === m ? 'outline outline-2 outline-brand' : 'hover:bg-white/5'}`}>
                        <Icon name={m === 'single' ? 'image' : 'layers'} className="mt-0.5 text-brand" />
                        <span><span className="block font-semibold">{t((m === 'single' ? 'studio.mode.single' : 'studio.mode.stack') as Key)}</span><span className="block text-sm text-muted">{t((m === 'single' ? 'studio.mode.single.d' : 'studio.mode.stack.d') as Key)}</span></span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="glass space-y-3 p-5">
                  <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{t('studio.fix')}</h2>
                    <Seg label="Preset" value={expert ? 'expert' : 'beginner'} onChange={(v) => setExpert(v === 'expert')} options={[{ id: 'beginner', label: t('studio.preset.beginner') }, { id: 'expert', label: t('studio.preset.expert') }]} /></div>
                  <Toggle checked={opts.removeTrails} onChange={(v) => set('removeTrails', v)} label={t('studio.opt.trails')} desc={t('studio.opt.trails.d')} />
                  <Toggle checked={opts.flattenBackground} onChange={(v) => set('flattenBackground', v)} label={t('studio.opt.bg')} desc={t('studio.opt.bg.d')} />
                  {expert && <Toggle checked={opts.blindNoise} onChange={(v) => set('blindNoise', v)} label={t('studio.opt.blind')} desc={t('studio.opt.blind.d')} />}
                </div>
                <button className="btn btn-primary w-full text-lg" onClick={run} disabled={!files.length}><Icon name="wand" />{t('studio.run')}</button>
                {msg && <p role="alert" className="text-center text-sm text-warn">{msg}</p>}
              </aside>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
