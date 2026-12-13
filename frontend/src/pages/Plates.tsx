import { startTransition, useCallback, useEffect, useOptimistic, useState } from 'react';
import { Link } from 'react-router';
import Icon from '@/components/Icon';
import { listRecords, deleteRecord, clearLibrary, storageUsage, type LibraryRecord } from '@/api/library';
import { useT } from '@/i18n';
import { fmtBytes, fmtDate } from '@/lib/utils';
import { useSettings } from '@/app/settings';
import { useGo } from '@/app/nav';

function Thumb({ blob, name, id }: { blob?: Blob; name: string; id: string }) {
  const [u, setU] = useState<string>();
  useEffect(() => { if (!blob) return; const x = URL.createObjectURL(blob); setU(x); return () => URL.revokeObjectURL(x); }, [blob]);
  return u ? <img src={u} alt={name} style={{ viewTransitionName: `plate-${id.slice(0, 8)}` }} loading="lazy" /> : <div className="skeleton" style={{ height: '100%' }} />;
}
export default function Plates() {
  const t = useT(); const lang = useSettings((s) => s.lang); const go = useGo();
  const [recs, setRecs] = useState<LibraryRecord[] | null>(null); const [usage, setUsage] = useState<number | null>(null);
  const [shown, drop] = useOptimistic(recs ?? [], (cur, id: string) => cur.filter((r) => r.id !== id));
  const refresh = useCallback(async () => { setRecs(await listRecords()); setUsage((await storageUsage())?.usage ?? null); }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return (<div className="page wrap"><title>Plates · AstroVerity</title><div className="page-bg" />
    <header className="page__head"><p className="mono">Archive</p><h1 className="serif">{t('plates.title')}</h1><p>{t('plates.sub')}</p></header>
    {recs === null ? <div className="plates">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: '16rem' }} />)}</div>
      : shown.length === 0 ? <div className="empty panel"><Icon name="star" size={34} /><p className="serif" style={{ fontSize: '2.2rem' }}>{t('plates.empty')}</p><Link to="/studio" className="btn btn--primary">{t('hero.cta')}</Link></div>
      : (<><ul role="list" className="plates">{shown.map((r) => (
        <li key={r.id} className="plate panel marks reveal"><a className="plate__img" href={`/studio/${r.id}`} onClick={(e) => { e.preventDefault(); go(`/studio/${r.id}`); }}><Thumb blob={r.thumb} name={r.name} id={r.id} /></a>
          <div className="plate__b"><h3 className="serif">{r.name}</h3><p className="mono">{fmtDate(r.createdAt, lang)} · {r.mode === 'stack' ? `${r.fileCount} frames` : '1 frame'} · {r.engine === 'demo' ? t('engine.demo') : t('engine.live')}</p>
            <div className="row" style={{ marginTop: '.9rem' }}><a className="btn btn--sm" href={`/studio/${r.id}`} onClick={(e) => { e.preventDefault(); go(`/studio/${r.id}`); }}>{t('plates.open')}</a>
              <button className="btn btn--sm" aria-label={`${t('plates.del')} ${r.name}`} onClick={() => startTransition(async () => { drop(r.id); await deleteRecord(r.id); await refresh(); })}><Icon name="trash" size={15} />{t('plates.del')}</button></div></div></li>))}</ul>
        <div className="row" style={{ justifyContent: 'space-between', marginTop: '2rem' }}><span className="mono">Used on this device: {usage !== null ? fmtBytes(usage) : '—'}</span>
          <button className="btn btn--sm" onClick={async () => { if (confirm(`${t('plates.clear')}?`)) { await clearLibrary(); await refresh(); } }}><Icon name="trash" size={15} />{t('plates.clear')}</button></div></>)}
  </div>);
}
