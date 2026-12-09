import { useState } from 'react';
import PageHead from '@/components/PageHead';
import Seg from '@/components/Seg';
import Icon from '@/components/Icon';
import { useSettings, type Guide } from '@/app/settings';
import { useEngine } from '@/api/engine';
import { LiveApi } from '@/api/live';
import { clearLibrary } from '@/api/library';
import { useT, LANGS } from '@/i18n';

function Row({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return <div className="glass p-5"><h2 className="mb-3 text-lg font-bold">{title}</h2>{children}{hint && <p className="mt-2 text-sm text-muted">{hint}</p>}</div>;
}
export default function Settings() {
  const t = useT(); const s = useSettings(); const init = useEngine((e) => e.init); const kind = useEngine((e) => e.kind);
  const [test, setTest] = useState<string>();
  const apply = async () => { setTest('…'); try { const h = await new LiveApi(s.apiBase).health(); setTest(`OK · ${h.status}${h.version ? ' · v' + h.version : ''}${h.device ? ' · ' + h.device : ''}`); } catch (e) { setTest(`✗ ${e instanceof Error ? e.message : 'unreachable'}`); } await init(); };
  return (
    <>
      <PageHead title={t('set.title')} sub={t('set.sub')} />
      <div className="mx-auto grid w-[min(100%-1.5rem,72rem)] gap-5 pb-8 md:grid-cols-2">
        <Row title={t('set.theme')}><Seg label={t('set.theme')} value={s.theme} onChange={(v) => s.set('theme', v)} options={[{ id: 'dark', label: t('set.theme.dark') }, { id: 'light', label: t('set.theme.light') }, { id: 'system', label: t('set.theme.system') }]} /></Row>
        <Row title={t('set.text')}><Seg label={t('set.text')} value={s.textSize} onChange={(v) => s.set('textSize', v)} options={[{ id: 'normal', label: t('set.text.normal') }, { id: 'large', label: t('set.text.large') }, { id: 'xlarge', label: t('set.text.xlarge') }]} /></Row>
        <Row title={t('set.motion')}><Seg label={t('set.motion')} value={s.motion} onChange={(v) => s.set('motion', v)} options={[{ id: 'auto', label: t('set.motion.auto') }, { id: 'full', label: t('set.motion.full') }, { id: 'reduced', label: t('set.motion.reduced') }]} /></Row>
        <Row title={t('set.q3d')}><Seg label={t('set.q3d')} value={s.quality3d} onChange={(v) => s.set('quality3d', v)} options={[{ id: 'auto', label: t('set.q3d.auto') }, { id: 'low', label: t('set.q3d.low') }, { id: 'medium', label: t('set.q3d.medium') }, { id: 'high', label: t('set.q3d.high') }, { id: 'off', label: t('set.q3d.off') }]} /></Row>
        <Row title={t('set.lang')}><Seg label={t('set.lang')} value={s.lang} onChange={(v) => s.set('lang', v)} options={LANGS.map((l) => ({ id: l.id, label: l.label }))} /></Row>
        <Row title={t('set.guide')}><Seg<Guide> label={t('set.guide')} value={s.guide} onChange={(v) => s.set('guide', v)} options={[{ id: 'kid', label: t('set.guide.kid') }, { id: 'explorer', label: t('set.guide.explorer') }, { id: 'expert', label: t('set.guide.expert') }]} /></Row>
        <div className="md:col-span-2"><Row title={t('set.engine')}>
          <div className="grid gap-4 md:grid-cols-[auto_1fr_auto] md:items-end">
            <div><label className="mb-1 block text-sm text-muted">{t('set.engine.mode')}</label><Seg label={t('set.engine.mode')} value={s.engineMode} onChange={(v) => s.set('engineMode', v)} options={[{ id: 'auto', label: t('set.engine.auto') }, { id: 'demo', label: t('set.engine.demo') }, { id: 'live', label: t('set.engine.live') }]} /></div>
            <div><label htmlFor="api" className="mb-1 block text-sm text-muted">{t('set.engine.base')}</label><input id="api" className="field" value={s.apiBase} onChange={(e) => s.set('apiBase', e.target.value)} placeholder="/api/v1 or https://host/api/v1" inputMode="url" autoComplete="off" spellCheck={false} /></div>
            <button className="btn btn-primary" onClick={apply}><Icon name="refresh" size={18} />{t('set.engine.test')}</button>
          </div>
          <p className="mt-3 text-sm" role="status">Engine: <b>{kind}</b>{test ? ` — ${test}` : ''}</p>
        </Row></div>
        <div className="md:col-span-2"><Row title={t('set.data')}><button className="btn btn-ghost text-bad" onClick={async () => { if (confirm(`${t('set.clear')}?`)) { await clearLibrary(); s.reset(); localStorage.clear(); location.reload(); } }}><Icon name="trash" size={18} />{t('set.clear')}</button></Row></div>
      </div>
    </>
  );
}
