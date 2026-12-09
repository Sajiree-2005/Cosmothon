import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import PageHead from '@/components/PageHead';
import Icon from '@/components/Icon';
import { listRecords, deleteRecord, clearLibrary, storageUsage, type LibraryRecord } from '@/api/library';
import { useT } from '@/i18n';
import { fmtBytes, fmtDate } from '@/lib/utils';
import { useSettings } from '@/app/settings';

function Thumb({ blob, alt }: { blob?: Blob; alt: string }) {
  const [u, setU] = useState<string>();
  useEffect(() => { if (!blob) return; const x = URL.createObjectURL(blob); setU(x); return () => URL.revokeObjectURL(x); }, [blob]);
  return u ? <img src={u} alt={alt} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" /> : <div className="grid h-full w-full place-items-center text-muted"><Icon name="image" size={34} /></div>;
}
export default function Library() {
  const t = useT(); const lang = useSettings((s) => s.lang);
  const [recs, setRecs] = useState<LibraryRecord[] | null>(null); const [usage, setUsage] = useState<number | null>(null);
  const refresh = useCallback(async () => { setRecs(await listRecords()); setUsage((await storageUsage())?.usage ?? null); }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return (
    <>
      <PageHead title={t('lib.title')} sub={t('lib.sub')} />
      <div className="mx-auto w-[min(100%-1.5rem,72rem)] pb-8">
        {recs === null ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-64" />)}</div>
          : recs.length === 0 ? (
            <div className="glass grid place-items-center gap-4 p-14 text-center"><Icon name="star" size={42} className="text-accent" /><p className="text-xl font-bold">{t('lib.empty')}</p><Link to="/studio" className="btn btn-primary">{t('hero.cta')}</Link></div>
          ) : (
            <>
              <motion.ul layout className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                <AnimatePresence>
                  {recs.map((r) => (
                    <motion.li key={r.id} layout initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9 }} className="glass group overflow-hidden">
                      <Link to={`/results/${r.id}`} className="block"><div className="aspect-[16/10] overflow-hidden bg-black/40"><Thumb blob={r.thumb} alt={r.name} /></div></Link>
                      <div className="p-4">
                        <p className="truncate font-bold">{r.name}</p>
                        <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted"><span>{fmtDate(r.createdAt, lang)}</span><span>{r.mode === 'stack' ? `${r.fileCount} ×` : '1 ×'}</span><span>{r.engine === 'demo' ? t('engine.demo') : t('engine.live')}</span></p>
                        <div className="mt-3 flex gap-2"><Link to={`/results/${r.id}`} className="btn btn-primary !min-h-10 flex-1 !py-2 text-sm">{t('lib.open')}</Link>
                          <button className="btn btn-ghost !min-h-10 !px-3" aria-label={`${t('lib.delete')} ${r.name}`} onClick={async () => { await deleteRecord(r.id); await refresh(); }}><Icon name="trash" size={18} /></button></div>
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </motion.ul>
              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
                <span>{t('lib.storage')}: {usage !== null ? fmtBytes(usage) : '—'}</span>
                <button className="btn btn-ghost" onClick={async () => { if (confirm(`${t('lib.deleteAll')}?`)) { await clearLibrary(); await refresh(); } }}><Icon name="trash" size={18} />{t('lib.deleteAll')}</button>
              </div>
            </>
          )}
      </div>
    </>
  );
}
