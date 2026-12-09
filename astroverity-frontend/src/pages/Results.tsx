import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import PageHead from '@/components/PageHead';
import BeforeAfter from '@/components/BeforeAfter';
import TrustCards from '@/components/TrustCards';
import Icon from '@/components/Icon';
import Seg from '@/components/Seg';
import { loadRecord, hydrate } from '@/api/library';
import type { JobResult } from '@/api/types';
import { useT } from '@/i18n';
import { download, downloadBlob, fmtDate } from '@/lib/utils';
import { sceneState } from '@/three/sceneState';

type View = 'compare' | 'trust' | 'uncertainty' | 'bg';
export default function Results() {
  const { id } = useParams(); const t = useT();
  const [state, setState] = useState<{ result: JobResult; name: string; at: number } | 'missing' | null>(null);
  const [view, setView] = useState<View>('compare');
  useEffect(() => {
    let revoke: () => void = () => undefined; let dead = false;
    sceneState.mode = 'done'; sceneState.cleanTarget = 1;
    loadRecord(id ?? '').then((rec) => {
      if (dead) return; if (!rec) return setState('missing');
      const h = hydrate(rec); revoke = h.revoke; setState({ result: h.result, name: rec.name, at: rec.createdAt });
    }).catch(() => setState('missing'));
    return () => { dead = true; revoke(); sceneState.mode = 'calm'; };
  }, [id]);
  const labels = useMemo(() => ({ before: t('res.before'), after: t('res.after'), zoomIn: t('res.zoomIn'), zoomOut: t('res.zoomOut'), reset: t('res.reset'), fullscreen: t('res.fullscreen'), hold: t('res.hold') }), [t]);
  if (state === null) return <div className="mx-auto w-[min(100%-1.5rem,72rem)] py-20"><div className="skeleton aspect-[16/9]" aria-busy /></div>;
  if (state === 'missing') return <div className="mx-auto w-[min(100%-1.5rem,40rem)] py-24 text-center"><p className="text-xl font-bold">{t('lib.empty')}</p><Link to="/studio" className="btn btn-primary mt-6">{t('res.another')}</Link></div>;
  const { result: r, name, at } = state;
  const pair = view === 'compare' ? [r.beforeUrl, r.afterUrl, t('res.before'), t('res.after')]
    : view === 'trust' ? [r.afterUrl, r.provenanceUrl, t('res.after'), t('res.trust')]
    : view === 'uncertainty' ? [r.afterUrl, r.uncertaintyUrl, t('res.after'), t('res.uncertainty')]
    : [r.beforeUrl, r.backgroundUrl ?? r.afterUrl, t('res.before'), t('res.bg')];
  const stem = name.replace(/\.[^.]+$/, '');
  return (
    <>
      <PageHead title={t('res.title')}>
        <div className="mt-3 flex flex-wrap gap-2"><span className="chip"><Icon name="file" size={14} />{name}</span><span className="chip">{r.width}×{r.height}</span><span className="chip">{r.engine === 'demo' ? t('engine.demo') : t('engine.live')}</span><span className="chip"><Icon name="clock" size={14} />{fmtDate(at)}</span><span className="chip text-good"><Icon name="check" size={14} />{t('res.saved')}</span></div>
      </PageHead>
      <div className="mx-auto w-[min(100%-1.5rem,72rem)] space-y-6 pb-8">
        <Seg label={t('res.compare')} value={view} onChange={setView} options={[{ id: 'compare', label: t('res.compare') }, { id: 'trust', label: t('res.trust') }, { id: 'uncertainty', label: t('res.uncertainty') }, ...(r.backgroundUrl ? [{ id: 'bg' as View, label: t('res.bg') }] : [])]} />
        <BeforeAfter key={view} before={pair[0]!} after={pair[1]!} width={r.width} height={r.height} labels={{ ...labels, before: pair[2]!, after: pair[3]! }} />
        {view === 'trust' && (
          <div className="flex flex-wrap gap-4 text-sm">{([['#34d378', 'measured'], ['#5a82e6', 'denoised'], ['#eb4650', 'inpainted'], ['#fabe28', 'uncertain']] as const).map(([c, k]) => <span key={k} className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: c }} />{t(`res.legend.${k}` as const)}</span>)}</div>
        )}
        <section aria-labelledby="rep"><h2 id="rep" className="mb-3 text-2xl font-bold">{t('res.report')}</h2>
          <TrustCards r={r.report} labels={{ measured: t('res.legend.measured'), denoised: t('res.legend.denoised'), inpainted: t('res.legend.inpainted'), uncertain: t('res.legend.uncertain') }} /></section>
        <section aria-labelledby="dl" className="glass p-5"><h2 id="dl" className="mb-3 text-xl font-bold">{t('res.dl')}</h2>
          <div className="flex flex-wrap gap-3">
            {r.fitsUrl && <button className="btn btn-primary" onClick={() => download(r.fitsUrl!, `${stem}_cleaned.fits`)}><Icon name="download" size={18} />{t('res.dl.fits')}</button>}
            <button className="btn btn-ghost" onClick={() => download(r.afterUrl, `${stem}_cleaned.png`)}><Icon name="image" size={18} />{t('res.dl.png')}</button>
            <button className="btn btn-ghost" onClick={() => download(r.beforeUrl, `${stem}_original.png`)}><Icon name="image" size={18} />{t('res.dl.before')}</button>
            <button className="btn btn-ghost" onClick={() => downloadBlob(new Blob([JSON.stringify({ file: name, width: r.width, height: r.height, engine: r.engine, report: r.report }, null, 2)], { type: 'application/json' }), `${stem}_trust_report.json`)}><Icon name="file" size={18} />{t('res.dl.report')}</button>
          </div>
        </section>
        <div className="text-center"><Link to="/studio" className="btn btn-primary"><Icon name="plus" size={18} />{t('res.another')}</Link></div>
      </div>
    </>
  );
}
